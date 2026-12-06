/**
 * Phones connected through the relay: E2E handshake → auth (resume a paired device, or pair with a
 * one-time token + confirmation on the Mac) → encrypted RPC and terminal streams.
 *
 * Phone → host, after the handshake:
 *   {id, m, p}   a call, answered by {id, ok, r | e}
 *   {m, p}       a notification, no answer (term.input, term.ack: these are hot paths; term.coast:
 *                the coast after a flick, see shared/coast.js; term.more {s, have}: older history,
 *                DESIGN.md「往回翻历史」)
 * Host → phone:
 *   {ev, ...}    terminals (list changed), out (terminal bytes), closed (stream over), size (the
 *                terminal's new grid, in order with out: the repaint at that size follows)
 *
 * Only the methods below reach herdr-core. Nothing here forwards a raw RPC: herdr-core's socket
 * has no password, so `machine.exec`, `file.*`, `terminal.run`, `server.*` stay unreachable.
 */
import { appendFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { coastSteps } from '../shared/coast.js';
import { desktopAccept } from '../shared/e2e.js';
import { CREDIT, DATA, RESIZE, size, u32 } from './hc.js';
import { wheelSteps } from '../shared/wheel.js';
import { scrollWatch } from './scroll-watch.js';
import { createFiles } from './files.js';
import { createUploads } from './uploads.js';
import { MAX_BYTES as MAX_VOICE_BYTES } from './voice.js';

const MAX_STREAMS = 4; // per phone
const HISTORY_LINES = 150; // scrollback sent with the first paint (keeps relay opens snappy)
// Older history on request (term.more, DESIGN.md「往回翻历史」): each ask doubles what the phone has,
// at least this much (a direct link takes 2000 rows, about 130 KB, at once; the relay ~7 KB/s at
// worst gets a smaller first step), at most HISTORY_MAX (herdr-core kept ~2760 rows, 2026-11-27).
const HISTORY_STEP = { direct: 2000, relay: 600 };
const HISTORY_MAX = 5000;
const OUT_MERGE_MS = 4; // terminal output merged this long into one message
// A program printing its whole history again (reprint()): up to this, sent as it is; beyond, the
// view attaches again for a fresh paint once the program has been quiet this long (at most MAX).
const REPRINT_SMALL = 64 * 1024;
const REPRINT_QUIET_MS = 100;
const REPRINT_MAX_MS = 1000;
const REPRINT_NOTE = 16 * 1024; // recorded from this size (a shell's `clear` is not)
const CLEAR_SCROLLBACK = Buffer.from('\x1b[3J');
const CLEAR_SCREEN = Buffer.from('\x1b[2J');
const SCREEN_CLEARS = [CLEAR_SCREEN, Buffer.from('\x1b[H'), Buffer.from('\x1b[?2026h')];
const RESIZE_CLEAR_WINDOW_MS = 2000;
const PAINT_BYTES = Buffer.from('\x18\x1b[!p\x1b[?2026l');
const EMPTY = Buffer.alloc(0);
// Wheel steps wait while more than this is on its way to the phone (sent, not yet drawn there), then
// go to the program together: one redraw for many steps, so redraws never queue up on a slow
// network (DESIGN.md「滑动延迟」).
const WHEEL_BEHIND = 12 * 1024;
const WHEEL_HELD_MAX = 4096; // characters of held steps (about 400): beyond, the oldest go
const WHEEL_ANSWER_MS = 100; // a step the program has not answered yet holds the next ones this long at most
// One wheel step, as xterm reports it to a program: SGR, or the old X10 form.
const WHEEL_RE = /^(?:\x1b\[<6[45];\d{1,4};\d{1,4}M|\x1b\[M[`a][\x20-\xff]{2})$/;
const PRESS_MS = 3000;
export const KEY_RE = /^(?:(?:ctrl|alt|shift|cmd|super|meta)\+)*(?:[a-z0-9]|enter|esc|escape|tab|backspace|space|delete|del|insert|home|end|pageup|pgup|pagedown|pgdn|up|down|left|right|f(?:[1-9]|1[0-2])|[-=[\]\\;',./`])$/i;

/** Strict filename sanitizer for `file.put`: strips path segments, dotfiles, and unsafe chars. */
export function sanitizeUploadName(raw) {
  const leaf = String(raw ?? '').replace(/\0/g, '').split(/[\\/]/).pop()?.replace(/^\.+/, '') ?? '';
  const m = /^(.+?)\.([A-Za-z0-9]{1,12})$/.exec(leaf);
  const rawStem = m ? m[1] : leaf;
  const ext = m ? m[2].toLowerCase() : '';
  const stem = rawStem.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file';
  return ext ? `${stem}.${ext}` : stem;
}

function logPhoneReady(log, peer, device, paired) {
  const devName = device?.name || device?.id || 'phone';
  log(`wayne-herdr-mods: [phone:${devName}] session.ready cid=${peer.cid} mode=${paired ? 'pair' : 'resume'}`);
}

function logPhoneClose(log, peer, streams) {
  if (!peer.readyAt) return;
  const devName = peer.device?.name || peer.device?.id || 'phone';
  const kick = peer.kickCode ? ` kick=${peer.kickCode}` : '';
  log(`wayne-herdr-mods: [phone:${devName}] session.close cid=${peer.cid} upMs=${Date.now() - peer.readyAt} streams=${streams}${kick}`);
}

const fitStr = (f) => (f ? `${f[0]}x${f[1]}` : 'null');

function logStream(log, peer, ev, fields) {
  const devName = peer.device?.name || peer.device?.id || 'phone';
  const kv = Object.entries(fields)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  log(`wayne-herdr-mods: [phone:${devName}] ${ev} ${kv}`);
}

export function createPhones({ state, pairing, push, terminals, voice, files, metrics, usage, link: getLink, rtc, lan, log = () => {}, onChange = () => {} }) {
  const fileBrowser = files ?? (state?.dir ? createFiles({ dir: state.dir, terminals, log }) : null);
  const peers = new Map(); // cid → peer
  let nextStream = 1;
  // Uploads per phone, not per connection: the phone can move between relay and direct (or
  // reconnect) between an upload's pieces and its `voice.done` / `image.put`.
  const uploadsByDevice = new Map(); // device id → uploads
  const uploadsOf = (device) => {
    if (!uploadsByDevice.has(device.id)) uploadsByDevice.set(device.id, createUploads());
    return uploadsByDevice.get(device.id);
  };

  const online = (deviceId) => [...peers.values()].some((peer) => peer.device?.id === deviceId && peer.stage === 'ready');

  // ------------------------------------------------------------------ transport --
  const sendRaw = (peer, text) => getLink()?.send(peer.cid, text);
  const send = (peer, value) => { if (peer.cipher) sendRaw(peer, peer.cipher.seal(value)); };
  const event = (peer, ev, payload) => { if (peer.stage === 'ready') send(peer, { ev, ...payload }); };
  const broadcast = (ev, payload) => { for (const peer of peers.values()) event(peer, ev, payload); };

  function open(cid) {
    const peer = { cid, stage: 'hello', cipher: null, device: null, streams: new Map(), uploads: null, recognizing: false, readyAt: 0, kickCode: null };
    peers.set(cid, peer);
  }

  function close(cid) {
    const peer = peers.get(cid);
    if (!peer) return;
    peers.delete(cid);
    const streams = peer.streams.size;
    for (const stream of [...peer.streams.values()]) stream.stop('dropped');
    logPhoneClose(log, peer, streams);
    pairing.dropped(cid);
    if (peer.device) onChange();
  }

  function kick(peer, code, message) {
    peer.kickCode = code;
    if (peer.cipher) send(peer, { type: 'error', code, message });
    else sendRaw(peer, JSON.stringify({ type: 'error', code, error: message }));
    setTimeout(() => getLink()?.close(peer.cid, code), 50);
  }

  async function data(cid, text) {
    const peer = peers.get(cid);
    if (!peer) return;
    if (typeof text === 'string' && text.startsWith('{"type":"hello"') && peer.stage !== 'hello') {
      if (peer.stage === 'pairing') pairing.dropped(cid); // ends the pending ask: 'denied', dialog clears
      logPhoneClose(log, peer, peer.streams.size);
      for (const stream of [...peer.streams.values()]) stream.stop('rehandshake');
      peer.streams.clear();
      Object.assign(peer, { stage: 'hello', cipher: null, early: null, readyAt: 0, kickCode: null });
    }
    if (peer.stage === 'hello') {
      if (typeof text === 'string' && text[0] === 'E') return;
      try {
        const accepted = desktopAccept(state.boxKeys, text);
        Object.assign(peer, { cipher: accepted.cipher, sas: accepted.sas, pub: accepted.phonePublicKey, stage: 'auth' });
        sendRaw(peer, accepted.welcome);
        // A paired phone: its `ready` goes with the welcome, one round trip earlier (DESIGN.md
        // 「体验记录」). Safe: sealed with a key only the holder of the phone's secret can derive.
        // The phone still sends `auth` next, and only that proves it: until then it is not online
        // and nothing it sends is served (a replayed hello gets a `ready` nobody can read).
        const known = state.deviceByKey(peer.pub);
        if (known) { peer.early = known; await sendReady(peer, known); }
      } catch (error) {
        kick(peer, 'bad-hello', error.message);
      }
      return;
    }
    let message;
    try { message = peer.cipher.open(text); } catch { kick(peer, 'bad-frame', 'decryption failed'); return; }
    if (peer.stage === 'auth') return auth(peer, message);
    if (peer.stage !== 'ready' || !message) return;
    if (message.id === undefined) return notify(peer, message);
    return rpc(peer, message);
  }

  async function auth(peer, message) {
    if (message?.type !== 'auth') return kick(peer, 'bad-auth', 'expected auth');
    // `ready` already sent with the welcome: this is the proof. (Pairing a phone that is paired
    // already is the same: it is let in as itself.)
    if (peer.early && (message.mode === 'resume' || message.mode === 'pair')) return ready(peer, peer.early, false, false);
    if (message.mode === 'resume') {
      const device = state.deviceByKey(peer.pub);
      if (!device) return kick(peer, 'unknown-device', '这台设备已被移除或尚未配对，请重新扫码配对');
      return ready(peer, device);
    }
    if (message.mode === 'pair') {
      peer.stage = 'pairing';
      send(peer, { type: 'confirm', sas: peer.sas, desktopName: state.desktopName });
      // A re-hello on this cid while we wait swaps cipher/pub: trust only what we asked about.
      const { cipher, pub } = peer;
      const verdict = await pairing.ask({ cid: peer.cid, token: message.token, name: message.name, sas: peer.sas, pub });
      if (peers.get(peer.cid) !== peer || peer.cipher !== cipher) return;
      if (verdict === 'invalid') return kick(peer, 'expired', '配对二维码已失效，请在 Mac 的 Herdr.app 里点手机图标，重新配对');
      if (verdict === 'busy') return kick(peer, 'busy', '电脑正在确认另一台设备，请稍后再试');
      if (verdict !== 'allowed') return kick(peer, 'denied', '电脑上拒绝了这次配对');
      const device = await state.addDevice({ name: message.name, pub });
      return ready(peer, device, true);
    }
    return kick(peer, 'bad-auth', 'unknown auth mode');
  }

  async function ready(peer, device, paired = false, tell = true) {
    peer.device = device;
    peer.uploads = uploadsOf(device);
    peer.stage = 'ready';
    peer.readyAt = Date.now();
    logPhoneReady(log, peer, device, paired);
    await state.updateDevice(device.id, { lastSeen: Date.now() });
    if (!peers.has(peer.cid)) return;
    if (tell) await sendReady(peer, device, paired);
    onChange();
  }

  async function sendReady(peer, device, paired = false) {
    const voiceOn = Boolean(await voice?.available());
    if (!peers.has(peer.cid)) return;
    send(peer, {
      type: 'ready', paired, deviceId: device.id, deviceName: device.name, desktopName: state.desktopName,
      vapidPublicKey: push.publicKey, hasPush: Boolean(device.push), voice: voiceOn,
      keys: true, // term.press: keys by name (DESIGN.md「每个 agent 的快捷键」)
      ...(lan ? { lan: lan.endpoints() } : {}),
    });
  }

  // ------------------------------------------------------------------ streams ----
  /**
   * One phone viewer of one terminal, made of two herdr-core viewers:
   *  - the view: `observe` with `resize_notifications`. What the phone shows. herdr-core sends RESIZE
   *    on this channel before the repaint at the new size, so the phone changes its grid in step
   *    with the bytes (forwarded as `size`). It never sets the size.
   *  - the typer: a typing viewer. Its own bytes are dropped (credited at once). Two ways:
   *    - with `fit` (the phone's own grid; DESIGN.md「手机布局」): attached at once at that size, not
   *      resumed, so it leads: the program redraws for the phone. Each burst re-states the size, so
   *      the device used last leads (typing on the Mac takes the Mac's size back; herdr-core
   *      viewers.rs `touch`). `term.fit` with no size (the phone left the page or locked) detaches
   *      it, and the Mac windows lead again at once.
   *    - without (an older phone page): opened at the first input with `resumed: true` at the size
   *      the view last saw, so herdr-core never lets it lead; each burst re-states that size, and
   *      typing on the phone never changes the Mac windows.
   * Output is merged for OUT_MERGE_MS: a repaint comes in 16 KB frames, and reaches the phone whole.
   */
  async function openStream(peer, address, fit = null, lead = true) {
    if (peer.streams.size >= MAX_STREAMS) {
      const oldest = peer.streams.values().next().value;
      oldest.stop('replaced');
    }
    const core = terminals.core();
    if (!core) throw new Error('herdr-core 未运行');
    const t = terminals.get(address);
    if (!t || t.state !== 'live') throw new Error(`没有正在运行的终端 ${address}`);
    const id = nextStream++;
    // Scrolling, as the Mac sees it (scroll-watch.js), to the same records as the phone's.
    const via = /^(?:rtc|lan):/.test(String(peer.cid)) ? 'direct' : 'relay';
    const stream = { id, address, core, via, device: peer.device?.id, channel: null, typer: null, fit, sized: false, cols: t.cols, rows: t.rows, hist: HISTORY_LINES, resizedAt: fit && lead ? Date.now() : null, out: [], outW: null, outTimer: null, awaitingPaint: 'open', lastLargeLogAt: 0, stopped: false };
    stream.record = (e) => metrics?.put(peer.device, { ctx: { src: 'mac' }, events: [{ t: Date.now(), via, ...e }] }).catch(() => {});
    stream.watch = scrollWatch({ record: stream.record });
    stream.flush = () => {
      clearTimeout(stream.outTimer);
      stream.outTimer = null;
      if (!stream.out.length || stream.stopped) { stream.out = []; return; }
      const bytes = stream.out.length === 1 ? stream.out[0] : Buffer.concat(stream.out);
      stream.out = [];
      const fresh = Boolean(stream.fresh);
      const now = Date.now();
      const logLarge = !fresh && !stream.awaitingPaint && bytes.length >= 32 * 1024 && now - stream.lastLargeLogAt >= 1000;
      if (fresh || stream.awaitingPaint || logLarge) {
        if (logLarge) stream.lastLargeLogAt = now;
        logStream(log, peer, 'stream.out', {
          s: id, addr: address, bytes: bytes.length, fresh,
          hasPaint: bytes.includes(PAINT_BYTES),
          after: stream.awaitingPaint || (fresh ? 'reprint' : 'large'),
        });
        stream.awaitingPaint = '';
      }
      // w: the phone's wheel steps the program had when these bytes began (the phone's lag, DESIGN.md「滑动延迟」).
      // fresh: a new view's first paint (reprint(), more()); the phone drops its history before it.
      // hist: the history rows that paint brings; older: it is the same screen with more history
      // (more()), so the phone keeps the reader where they were.
      const extra = fresh ? { fresh: true, hist: stream.hist, ...(stream.older ? { older: true } : {}) } : {};
      event(peer, 'out', { s: id, d: bytes.toString('base64'), w: stream.outW, ...extra });
      stream.outW = null;
      stream.fresh = false;
      stream.older = false;
      stream.watch.sent(bytes.length);
    };
    stream.stop = (reason = 'closed') => {
      if (stream.stopped) return;
      stream.stopped = true;
      stopCoast(stream);
      stream.watch.stop();
      clearTimeout(stream.outTimer);
      clearTimeout(stream.reprint?.timer);
      peer.streams.delete(id);
      if (stream.channel !== null) core.release(stream.channel);
      dropTyper(stream, reason === 'moved' || reason === 'dropped');
      logStream(log, peer, 'stream.close', { s: id, addr: address, reason });
      event(peer, 'closed', { s: id, reason });
    };
    // The same terminal opened again on this connection (the page reopened it): the new stream
    // replaces the old, and takes over its typer (no second resize).
    const same = [...peer.streams.values()].filter((x) => x.address === address);
    for (const old of same) old.stop('moved');
    await Promise.all(same.map((old) => old.parking));
    peer.streams.set(id, stream);
    // With `fit`, the typer leads before the view attaches: the first paint is at the phone's size.
    // `lead: false` (opened again after a reconnect, while a Mac window led): at the first input.
    if (fit && lead) await typer(stream);
    let reply;
    try {
      reply = await core.call('terminal.attach', { terminal: address, cols: t.cols, rows: t.rows, history: HISTORY_LINES, observe: true, resize_notifications: true });
    } catch (error) {
      stream.stopped = true;
      peer.streams.delete(id);
      dropTyper(stream, false);
      throw error;
    }
    if (stream.stopped) { core.release(reply.channel); return { s: id }; }
    stream.channel = reply.channel;
    stream.sized = reply.resize_notifications === true;
    listen(peer, stream, reply.channel);
    const now = reply.terminal ?? t;
    if (t.status?.state === 'done' && (t.turn ?? 0) > Number(t.labels?.['herdr.seen'] ?? -1)) {
      core.call('terminal.label', { terminal: address, labels: { 'herdr.seen': String(t.turn ?? 0) } }).catch(() => {});
    }
    if (!stream.sized) { stream.cols = now.cols; stream.rows = now.rows; }
    if (fit && !stream.sized) refit(peer, stream, null, true); // an older core cannot tell the view its size in step
    logStream(log, peer, 'stream.open', { s: id, addr: address, grid: `${now.cols}x${now.rows}`, fit: fitStr(fit), lead, sized: stream.sized });
    return { s: id, cols: now.cols, rows: now.rows, sized: stream.sized, hist: HISTORY_LINES };
  }

  /** The view's channel: its bytes and grid to the phone. A channel the stream left (reprint()) is ignored. */
  function listen(peer, stream, channel) {
    const { core, id } = stream;
    core.on(channel, {
      onData: (bytes) => {
        if (stream.channel !== channel) return;
        stream.watch.output(bytes.length);
        if (reprint(peer, stream, bytes)) return;
        stream.outW ??= stream.watch.w;
        stream.out.push(bytes);
        stream.outTimer ??= setTimeout(stream.flush, OUT_MERGE_MS);
      },
      onResize: (cols, rows) => {
        if (stream.channel !== channel) return;
        if (stream.reattaching) return; // a new view is coming: its paint and its own RESIZE are in step
        if (cols === stream.cols && rows === stream.rows) {
          logStream(log, peer, 'stream.resize_noop', { s: id, addr: stream.address, grid: `${cols}x${rows}` });
          return;
        }
        const from = `${stream.cols}x${stream.rows}`;
        const rp = stream.reprint ? (stream.reprint.dropping ? 'drop' : 'hold') : 'no';
        if (stream.reprint && !stream.reprint.dropping) endReprint(peer, stream); // held bytes were for the old grid
        stream.flush(); // the bytes before it were drawn for the old size
        stream.cols = cols;
        stream.rows = rows;
        stream.resizedAt = Date.now();
        stream.awaitingPaint = 'resize';
        logStream(log, peer, 'stream.resize', { s: id, addr: stream.address, from, to: `${cols}x${rows}`, reprint: rp });
        event(peer, 'size', { s: id, cols, rows });
      },
      onClose: (reason) => {
        if (stream.stopped || stream.channel !== channel) return;
        stream.flush();
        stream.stopped = true;
        stream.watch.stop();
        clearTimeout(stream.outTimer);
        clearTimeout(stream.reprint?.timer);
        peer.streams.delete(id);
        dropTyper(stream, false);
        logStream(log, peer, 'stream.close', { s: id, addr: stream.address, reason: reason?.reason ?? 'closed' });
        event(peer, 'closed', { s: id, reason: reason?.reason ?? 'closed', exitCode: reason?.exit_code ?? null });
      },
    });
  }

  /**
   * A program that prints its whole history again (DESIGN.md「重印整段对话」): a main-screen agent
   * (Antigravity, Codex, …) clears the scrollback (ESC[3J) after a resize and reprints the whole
   * conversation from the top, MBs for a long one. Sent as it comes, the phone would draw it from
   * the top for seconds (xterm waits for a synchronized update 1 s at most) before the input box.
   *
   * So from the clear, the bytes are held. Once the program is quiet: up to REPRINT_SMALL they go
   * to the phone as they are; a longer one is dropped, and the view attaches again. herdr-core's
   * fresh paint is what the reprint ends with: the screen and HISTORY_LINES lines, in one frame.
   * herdr-core's own paints never clear the scrollback. Returns true when it took the bytes.
   */
  function reprint(peer, stream, bytes) {
    const tail = stream.tail ?? EMPTY;
    stream.tail = bytes.subarray(Math.max(0, bytes.length - CLEAR_SCROLLBACK.length + 1));
    let r = stream.reprint;
    if (!r) {
      if (!stream.sized) return false; // an older core: no fresh paint to rely on
      const buf = tail.length ? Buffer.concat([tail, bytes]) : bytes;
      let found = buf.indexOf(CLEAR_SCROLLBACK);
      // Right after a resize, some agents clear the screen (ESC[2J) in a separate chunk before
      // ESC[3J + full reprint; hold that clear once (never catching herdr-core's own PAINT).
      if (found < 0 && stream.resizedAt !== null && Date.now() - stream.resizedAt <= RESIZE_CLEAR_WINDOW_MS && !buf.includes(PAINT_BYTES)) {
        found = buf.indexOf(CLEAR_SCREEN);
      }
      if (found < 0) return false;
      stream.resizedAt = null;
      // From the clear of the screen before it (ESC[?2026h ESC[H ESC[2J ESC[3J): the old screen stays until the end.
      let at = Math.max(0, found - tail.length);
      for (const p of SCREEN_CLEARS) if (at >= p.length && bytes.subarray(at - p.length, at).equals(p)) at -= p.length;
      if (at > 0) { stream.outW ??= stream.watch.w; stream.out.push(bytes.subarray(0, at)); }
      stream.flush();
      r = stream.reprint = { held: [], n: 0, t0: Date.now(), timer: null, dropping: false, w: stream.watch.w };
      bytes = bytes.subarray(at);
      logStream(log, peer, 'stream.reprint.start', { s: stream.id, addr: stream.address, grid: `${stream.cols}x${stream.rows}`, at, bytes: bytes.length });
    }
    r.n += bytes.length;
    if (r.dropping) stream.core.credit(stream.channel, bytes.length);
    else if (r.n > REPRINT_SMALL) {
      r.dropping = true;
      r.held = [];
      stream.core.credit(stream.channel, r.n); // never sent: the phone will not credit them
      logStream(log, peer, 'stream.reprint.drop', { s: stream.id, addr: stream.address, bytes: r.n, ms: Date.now() - r.t0 });
    } else r.held.push(bytes);
    if (!stream.reattaching) {
      clearTimeout(r.timer);
      r.timer = setTimeout(() => endReprint(peer, stream), Math.max(0, Math.min(REPRINT_QUIET_MS, r.t0 + REPRINT_MAX_MS - Date.now())));
    }
    return true;
  }

  async function endReprint(peer, stream) {
    const r = stream.reprint;
    if (!r || stream.reattaching || stream.stopped) return;
    clearTimeout(r.timer);
    // To the experience records (DESIGN.md「体验记录」): reprints longer than a screen or so.
    const note = (fresh) => { if (r.n >= REPRINT_NOTE) stream.record({ ev: 'reprint', kb: Math.round(r.n / 1024), fresh, ms: Date.now() - r.t0 }); };
    if (!r.dropping) {
      stream.reprint = null;
      note(false);
      logStream(log, peer, 'stream.reprint.end', { s: stream.id, addr: stream.address, fresh: false, bytes: r.n, ms: Date.now() - r.t0 });
      if (r.held.length) { stream.outW ??= r.w; stream.out.push(...r.held); stream.flush(); }
      return;
    }
    // While the new view attaches, the old one's bytes are still dropped (reprint() keeps taking
    // them): nothing of a dropped reprint reaches the phone, and its credit is given here.
    const ok = await reattach(peer, stream, HISTORY_LINES, 'reprint');
    if (!ok) return;
    logStream(log, peer, 'stream.reprint.end', { s: stream.id, addr: stream.address, fresh: true, bytes: r.n, ms: Date.now() - r.t0, grid: `${stream.cols}x${stream.rows}` });
    note(true);
  }

  /**
   * The view attaches again with `history` rows: its paint is the screen as it is now plus that
   * history, sent as one `fresh` frame (the phone drops what it had before it). The old view keeps
   * sending until the new one is there; then it goes. Returns false when the stream is over.
   */
  async function reattach(peer, stream, history, why) {
    stream.reattaching = true;
    const old = stream.channel;
    let reply = null;
    try {
      reply = await stream.core.call('terminal.attach', { terminal: stream.address, cols: stream.cols, rows: stream.rows, history, observe: true, resize_notifications: true });
    } catch {}
    stream.reattaching = false;
    if (stream.stopped) { if (reply) stream.core.release(reply.channel); return false; }
    stream.reprint = null;
    stream.resizedAt = null;
    if (!reply) { stream.stop('closed'); return false; } // the terminal is gone: the phone opens it again or says so
    // The old view's bytes stop here, before the new paint: a resize on it while we attached must
    // not reach the phone ahead of the new view's paint (it was drawn at the old grid), and nothing
    // of the old screen is flushed in front of the paint that replaces it.
    stream.channel = reply.channel;
    clearTimeout(stream.outTimer);
    stream.outTimer = null;
    stream.out = [];
    stream.outW = null;
    stream.sized = reply.resize_notifications === true;
    stream.tail = null;
    stream.fresh = true;
    stream.hist = history;
    stream.older = why === 'more';
    stream.awaitingPaint = why;
    stream.core.release(old);
    listen(peer, stream, reply.channel);
    return true;
  }

  /**
   * Older history (term.more, DESIGN.md「往回翻历史」): herdr-core gives the last N rows only, so the
   * view attaches again with twice what the phone `have`s (at least HISTORY_STEP for this link, at
   * most HISTORY_MAX). The screen and the rows the phone already has come again; the phone keeps
   * its place. Ignored while a reprint or another re-attach is under way: the phone asks again.
   */
  async function more(peer, stream, have) {
    if (!stream.sized || stream.reprint || stream.reattaching || stream.channel === null) return; // the page asks again
    const had = Math.max(0, Math.trunc(Number(have) || 0));
    const want = Math.min(HISTORY_MAX, Math.max(HISTORY_STEP[stream.via] ?? HISTORY_STEP.relay, 2 * had));
    if (want <= had) return; // it has as much as we give
    const t0 = Date.now();
    if (await reattach(peer, stream, want, 'more')) {
      logStream(log, peer, 'stream.more', { s: stream.id, addr: stream.address, have: had, want, ms: Date.now() - t0 });
    }
  }

  function streamOf(peer, s) {
    const stream = peer.streams.get(Number(s));
    if (!stream || stream.stopped) throw new Error('终端已关闭，请重新打开');
    return stream;
  }

  /** The terminal's size now: what the view's RESIZE said (in step with its bytes), else the events'. */
  function sizeOf(stream) {
    if (stream.sized) return [stream.cols, stream.rows];
    const t = terminals.get(stream.address);
    return t ? [t.cols, t.rows] : [stream.cols, stream.rows];
  }

  /**
   * A phone's typer outlives its stream for a moment when the connection moved (relay ↔ direct) or
   * dropped: the stream opened again on the new connection takes it over. Released at once, the Mac
   * windows would lead until the new one attached, and the program would redraw twice (flicker).
   */
  const PARK_MS = 4000;
  const parked = new Map(); // `${device}|${address}` → { channel, core, timer }
  function dropTyper(stream, keep) {
    const pending = stream.typer;
    stream.typer = null;
    stream.parking = pending?.then((ch) => {
      if (ch === null) return;
      const key = `${stream.device}|${stream.address}`;
      if (!keep || !stream.fit || !stream.device || parked.has(key)) { stream.core.release(ch); return; }
      parked.set(key, { channel: ch, core: stream.core, timer: setTimeout(() => { parked.delete(key); stream.core.release(ch); }, PARK_MS) });
    });
  }
  function unpark(stream) {
    const key = `${stream.device}|${stream.address}`, p = parked.get(key);
    if (!p) return null;
    parked.delete(key);
    clearTimeout(p.timer);
    if (p.core !== stream.core) { p.core.release(p.channel); return null; }
    return p.channel;
  }
  /** Handlers of a typer channel: its own output is not wanted (credited at once). */
  function ownTyper(stream, channel) {
    stream.core.on(channel, {
      onData: (bytes) => stream.core.send(channel, CREDIT, u32(bytes.length)),
      onClose: () => { if (!stream.stopped && stream.typer) stream.typer = null; },
    });
  }

  /** The size the typer states: the phone's own, or the one the Mac windows set. */
  const typerSize = (stream) => stream.fit ?? sizeOf(stream);

  /** The typing viewer's channel, attached when first needed; null if it could not be. */
  function typer(stream) {
    if (!stream.typer) {
      const [cols, rows] = typerSize(stream);
      const kept = stream.fit ? unpark(stream) : null;
      if (kept !== null) {
        ownTyper(stream, kept);
        stream.core.send(kept, RESIZE, size(cols, rows)); // leads again (the phone may have turned)
        stream.typer = Promise.resolve(kept);
        return stream.typer;
      }
      stream.typer = stream.core.call('terminal.attach', { terminal: stream.address, cols, rows, history: 0, resumed: !stream.fit }).then((r) => {
        if (stream.stopped) { stream.core.release(r.channel); return null; }
        ownTyper(stream, r.channel);
        return r.channel;
      }, () => { stream.typer = null; return null; });
    }
    return stream.typer;
  }

  function input(stream, text, coasting = false) {
    if (typeof text !== 'string' || !text || text.length > 64 * 1024) return;
    const steps = wheelSteps(text);
    const phone = coasting ? 0 : steps, coast = coasting ? steps : 0;
    if (steps && (stream.held || !wheelMay(stream))) {
      // Held, never dropped: the phone counts its own steps (`w`), so the count stays whole even
      // when the oldest characters must go.
      const h = stream.held ??= { text: '', phone: 0, coast: 0 };
      h.text += text; h.phone += phone; h.coast += coast;
      if (h.text.length > WHEEL_HELD_MAX) h.text = h.text.slice(h.text.length - WHEEL_HELD_MAX).replace(/^[^\x1b]*/, '');
      retry(stream);
      return;
    }
    if (stream.held) release(stream); // anything else goes after the steps before it
    write(stream, text, phone, coast);
  }
  /**
   * Keys by name (ctrl+enter, alt+m), after what was typed before them: herdr-core's terminal.keys
   * sends each as the program asked for it (legacy, modifyOtherKeys or kitty; probe/keys.mjs).
   * DESIGN.md「每个 agent 的快捷键」
   */
  function press(stream, keys) {
    if (!Array.isArray(keys) || !keys.length || keys.length > 8 || !keys.every((k) => typeof k === 'string' && KEY_RE.test(k))) return;
    if (stream.held) release(stream);
    stream.inputs = (stream.inputs ?? Promise.resolve()).then(async () => {
      const channel = await typer(stream);
      if (channel === null || stream.stopped) return;
      const [cols, rows] = typerSize(stream); // the device used last leads, as typing does
      stream.core.send(channel, RESIZE, size(cols, rows));
      // At most PRESS_MS: a core that never answers must not hold up the typing behind it.
      let timer;
      const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('超时')), PRESS_MS); });
      await Promise.race([stream.core.call('terminal.keys', { terminal: stream.address, keys }), late])
        .catch((error) => log(`wayne-herdr-mods: 按键 ${keys.join(' ')} 没发出：${error.message}`))
        .finally(() => clearTimeout(timer));
    });
  }
  /** May a wheel step go to the program now: little on its way to the phone, and the last step answered. */
  const wheelMay = (stream) => stream.watch.behind() <= WHEEL_BEHIND && stream.watch.waiting() > WHEEL_ANSWER_MS;
  function retry(stream) {
    stream.heldTimer ??= setTimeout(() => {
      stream.heldTimer = null;
      if (!stream.held || stream.stopped) return;
      if (wheelMay(stream)) release(stream); else retry(stream);
    }, 15);
  }
  /** The held wheel steps, to the program at once. */
  function release(stream) {
    const h = stream.held;
    stream.held = null;
    clearTimeout(stream.heldTimer); stream.heldTimer = null;
    if (h?.text) write(stream, h.text, h.phone, h.coast);
  }
  function write(stream, text, phone = 0, coast = 0) {
    const bytes = Buffer.from(text, 'utf8');
    // In order, also while the typer is still attaching.
    stream.inputs = (stream.inputs ?? Promise.resolve()).then(async () => {
      const channel = await typer(stream);
      if (channel === null || stream.stopped) return;
      const [cols, rows] = typerSize(stream); // the device used last leads
      stream.core.send(channel, RESIZE, size(cols, rows));
      stream.core.send(channel, DATA, bytes);
      stream.watch.steps(phone, false);
      stream.watch.steps(coast, true);
    });
  }

  /**
   * The coast after a flick, sent from here so the steps reach the program evenly. `d` is one wheel
   * step; `v` the finger's speed (px/ms) and `cell` a row's height on the phone; `stop` ends it.
   * Anything typed (or a new drag) ends it too.
   */
  function coast(stream, { d, v, cell, stop }) {
    stopCoast(stream);
    if (stop || typeof d !== 'string' || !WHEEL_RE.test(d)) return;
    const times = coastSteps(Math.min(20, Number(v) || 0), Math.max(4, Math.min(100, Number(cell) || 0)));
    const t0 = performance.now();
    let i = 0;
    const tick = () => {
      stream.coast = null;
      if (stream.stopped) return;
      const now = performance.now() - t0;
      let n = 0;
      while (i < times.length && times[i] <= now) { i++; n++; }
      if (n) input(stream, d.repeat(n), true);
      if (i < times.length) stream.coast = setTimeout(tick, Math.max(1, times[i] - (performance.now() - t0)));
    };
    if (times.length) stream.coast = setTimeout(tick, Math.max(1, times[0]));
  }
  function stopCoast(stream) {
    clearTimeout(stream.coast); stream.coast = null;
    if (stream.held && !stream.held.phone) stream.held = null; // a stopped coast's held steps are void too
  }

  /**
   * The phone's grid changed (it turned), or the phone left (`fit` null: back, locked, in the
   * background). In order with the input, so a burst never goes out at a stale size.
   */
  function refit(peer, stream, fit, force = false) {
    if (!stream.sized && !force) return;
    const next = fitOf(fit);
    stream.inputs = (stream.inputs ?? Promise.resolve()).then(async () => {
      if (stream.stopped) return;
      logStream(log, peer, 'stream.fit', { s: stream.id, addr: stream.address, from: fitStr(stream.fit), to: fitStr(next), force });
      stream.fit = next;
      if (!next) {
        const ch = stream.typer && await stream.typer;
        stream.typer = null;
        if (ch !== null && ch !== undefined) stream.core.release(ch); // the Mac windows lead again
        return;
      }
      const had = stream.typer;
      const channel = await typer(stream);
      if (had && channel !== null && !stream.stopped) stream.core.send(channel, RESIZE, size(...next));
    });
  }

  function recordClientLog(peer, p = {}) {
    const level = String(p.level ?? 'info').toLowerCase();
    const ev = String(p.event ?? 'client').slice(0, 80);
    const detailStr = typeof p.detail === 'string'
      ? p.detail.slice(0, 1200)
      : JSON.stringify(p.detail ?? {}).slice(0, 1200);
    const devName = peer.device?.name || peer.device?.id || 'phone';
    log(`wayne-herdr-mods: [phone:${devName}] [${level}] ${ev} ${detailStr}`);
    if (state?.dir) {
      const line = JSON.stringify({
        ts: new Date(Number(p.ts) || Date.now()).toISOString(),
        device: devName,
        level,
        event: ev,
        detail: p.detail ?? {},
      }) + '\n';
      appendFile(join(state.dir, 'ios-client.log'), line).catch(() => {});
    }
    return { ok: true };
  }

  function notify(peer, { m, p = {} }) {
    try {
      if (m === 'term.input') { const stream = streamOf(peer, p.s); stopCoast(stream); input(stream, p.d); }
      else if (m === 'term.press') { const stream = streamOf(peer, p.s); stopCoast(stream); press(stream, p.keys); }
      else if (m === 'term.coast') coast(streamOf(peer, p.s), p);
      else if (m === 'term.fit') refit(peer, streamOf(peer, p.s), p.fit);
      else if (m === 'term.more') more(peer, streamOf(peer, p.s), p.have).catch(() => {});
      else if (m === 'term.ack') {
        const stream = streamOf(peer, p.s);
        const n = Math.max(0, Math.min(Number(p.n) || 0, 16 << 20));
        stream.watch.acked(n);
        stream.core.send(stream.channel, CREDIT, u32(n));
        if (stream.held && wheelMay(stream)) release(stream);
      }
      else if (m === 'client.log') recordClientLog(peer, p);
    } catch {}
  }

  // ------------------------------------------------------------------ RPC --------
  const call = async (method, params) => {
    const core = terminals.core();
    if (!core) throw new Error('herdr-core 未运行');
    return core.call(method, params);
  };
  /** The phone's grid, [cols, rows], or null. */
  const fitOf = (f) => {
    const cols = Math.trunc(Number(f?.cols)), rows = Math.trunc(Number(f?.rows));
    return cols >= 20 && cols <= 500 && rows >= 5 && rows <= 300 ? [cols, rows] : null;
  };
  const addressOf = (p) => {
    const address = String(p.address ?? '');
    if (!/^[A-Za-z0-9_./-]{1,80}$/.test(address)) throw new Error('无效的终端地址');
    return address;
  };

  const methods = {
    'terminals.list': () => ({ core: terminals.state(), terminals: terminals.list(), layout: terminals.layout(), icons: terminals.icons?.() ?? {} }),
    'term.open': (peer, p) => openStream(peer, addressOf(p), fitOf(p.fit), p.lead !== false),
    'term.close': (peer, p) => { peer.streams.get(Number(p.s))?.stop(); return {}; },
    // Direct link (rtc-link.js): the phone's WebRTC offer → our answer. The channel then gets its
    // own handshake and auth like any connection; this only introduces the two sides.
    'rtc.offer': (peer, p) => { if (!rtc) throw new Error('不支持直连'); return rtc.answer(p.sdp); },
    // The phone moved to its other connection: this one stays as the spare, with nothing open.
    'link.idle': (peer) => {
      for (const stream of [...peer.streams.values()]) stream.stop('moved');
      return {};
    },
    'term.send': async (peer, p) => {
      const text = String(p.text ?? '').trim();
      if (!text) throw new Error('消息不能为空');
      if (text.length > 32 * 1024) throw new Error('消息太长');
      try {
        return await call('terminal.send', { terminal: addressOf(p), text, force: Boolean(p.force) });
      } catch (error) {
        if (error.kind === 'blocked') throw new Error('程序正在等你确认（blocked）。先用快捷键回答。');
        throw error;
      }
    },
    'term.keys': (peer, p) => {
      const keys = Array.isArray(p.keys) ? p.keys.map(String) : [];
      if (!keys.length || keys.length > 32 || !keys.every((k) => KEY_RE.test(k))) throw new Error('无效的按键');
      return call('terminal.keys', { terminal: addressOf(p), keys });
    },
    'term.interrupt': (peer, p) => call('terminal.interrupt', { terminal: addressOf(p), timeout: 5 }),
    'term.read': async (peer, p) => {
      const r = await call('terminal.read', { terminal: addressOf(p), lines: Math.min(Number(p.lines) || 0, 2000) });
      return { text: r.text, complete: r.complete };
    },
    // A new tab, as on the Mac: a login shell in a space's current folder. herdr-core starts it with
    // the herdr.space label and Herdr.app adopts it as a new tab without moving the Mac's focus
    // (probe/create.mjs). The phone never picks the program.
    'term.new': async (peer, p) => {
      const space = terminals.layout().find((s) => s.id === String(p.space ?? ''));
      if (!space) throw new Error('没有这个工作区');
      const first = space.tabs.flatMap((t) => t.terminals).map((a) => terminals.get(a)).find(Boolean);
      const cwd = first?.foreground?.cwd ?? first?.cwd ?? space.folder ?? homedir();
      const shell = userInfo().shell || process.env.SHELL || '/bin/zsh';
      const r = await call('terminal.run', {
        argv: [shell, '-l'], cwd, keep: true, no_parent: true,
        labels: { 'herdr.space': space.id },
        env: { TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'ghostty' },
      });
      // The phone opens it next: wait until the event stream has it, so term.open finds it.
      for (let i = 0; i < 40 && !terminals.get(r.address); i++) await new Promise((res) => setTimeout(res, 50));
      return { address: r.address };
    },
    // Voice: chunks in, then one recognition on the Mac. The text goes back to the phone's message
    // box; nothing is typed into the terminal until the user presses send.
    'upload.put': (peer, p) => peer.uploads.put(p),
    'upload.drop': (peer, p) => { peer.uploads.drop(p.id); return {}; },
    'voice.done': async (peer, p) => {
      if (!voice) throw new Error('这台 Mac 没开语音识别');
      if (peer.recognizing) throw new Error('上一段还在识别，请稍等');
      const upload = peer.uploads.take(p.id);
      if (upload.total > MAX_VOICE_BYTES) throw new Error('录音太长');
      peer.recognizing = true;
      try {
        const t = p.address ? terminals.get(String(p.address)) : null;
        return await voice.transcribe(upload.bytes, { terminal: t });
      } finally { peer.recognizing = false; }
    },
    // Images: herdr-core's terminal.put drops the file in a folder beside the terminal and returns
    // its path. The phone pastes the path into the program's line (term.input), as a paste of its
    // own: Claude Code / Codex then show [Image #N].
    'image.put': async (peer, p) => {
      const upload = peer.uploads.take(p.id);
      if (!/^image\//.test(upload.mime)) throw new Error('只能发图片');
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic' }[upload.mime] ?? 'jpg';
      const stem = String(p.name ?? '').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';
      const r = await call('terminal.put', { terminal: addressOf(p), name: `${stem}.${ext}`, data: upload.bytes.toString('base64') });
      return { path: r.path, bytes: r.bytes };
    },
    // General files (up to MAX_UPLOAD_BYTES = 8 MB): same herdr-core `terminal.put` sandbox beside
    // the terminal, strict basename/extension sanitization (DESIGN.md「发图片与文件」).
    'file.put': async (peer, p) => {
      const upload = peer.uploads.take(p.id);
      const name = sanitizeUploadName(p.name);
      const r = await call('terminal.put', { terminal: addressOf(p), name, data: upload.bytes.toString('base64') });
      return { path: r.path, bytes: r.bytes };
    },
    'push.subscribe': async (peer, p) => {
      const sub = p.subscription;
      if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('无效的推送订阅');
      await state.updateDevice(peer.device.id, { push: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } } });
      onChange();
      return { ok: true };
    },
    'push.unsubscribe': async (peer) => { await state.updateDevice(peer.device.id, { push: null }); onChange(); return { ok: true }; },
    'push.test': (peer) => push.sendTo(state.deviceById(peer.device.id), { title: 'herdr 推送测试', body: `来自「${state.desktopName}」的测试通知`, tag: 'test' }),
    // The phone's experience records (metrics.js): times and kinds only.
    'metrics.put': (peer, p) => { if (!metrics) throw new Error('不记录'); return metrics.put(peer.device, p); },
    'client.log': (peer, p) => recordClientLog(peer, p),
    // Coding-plan usage (DESIGN.md「手机上的用量（2026-12-06）」): read-only figures, never a login or a key.
    // `cached` answers at once; `read` asks the providers that are due first (agy takes ~7 s).
    'usage.cached': () => { if (!usage) throw new Error('用量不可用'); return usage.cached(); },
    'usage.read': () => { if (!usage) throw new Error('用量不可用'); return usage.read(); },
    // Sandboxed workspace file browser & low-bandwidth media preview (files.js).
    'files.roots': () => { if (!fileBrowser) throw new Error('文件预览不可用'); return fileBrowser.roots(); },
    'files.list': (peer, p) => { if (!fileBrowser) throw new Error('文件预览不可用'); return fileBrowser.list(p); },
    'files.open': (peer, p) => { if (!fileBrowser) throw new Error('文件预览不可用'); return fileBrowser.open(p); },
    'files.slice': (peer, p) => { if (!fileBrowser) throw new Error('文件预览不可用'); return fileBrowser.slice(p); },
    'device.forget': async (peer) => { await state.removeDevice(peer.device.id); setTimeout(() => getLink()?.close(peer.cid, 'forgotten'), 50); onChange(); return { ok: true }; },
  };

  async function rpc(peer, { id, m, p }) {
    const fn = methods[m];
    if (!fn) return send(peer, { id, ok: false, e: `未知方法 ${m}` });
    try {
      const r = await fn(peer, p ?? {});
      send(peer, { id, ok: true, r: r ?? {} });
    } catch (error) {
      send(peer, { id, ok: false, e: error?.message ?? String(error), k: error?.kind });
    }
  }

  /** herdr-core went away or came back: every stream on the old connection is over. */
  function coreChanged() {
    for (const peer of peers.values()) {
      for (const stream of [...peer.streams.values()]) if (stream.core !== terminals.core()) stream.stop('core_lost');
    }
    broadcast('terminals', {});
  }

  /** A device was removed on the Mac: drop its live connections. */
  function revoke(deviceId) {
    for (const peer of peers.values()) {
      if (peer.device?.id === deviceId) kick(peer, 'revoked', '这台设备已在电脑上移除');
    }
  }

  return {
    open, close, data, broadcast, online, coreChanged, revoke,
    isReady: (cid) => peers.get(cid)?.stage === 'ready',
    connected: () => [...peers.values()].filter((peer) => peer.stage === 'ready').map((peer) => ({ deviceId: peer.device.id, streams: [...peer.streams.values()].map((s) => s.address) })),
  };
}


