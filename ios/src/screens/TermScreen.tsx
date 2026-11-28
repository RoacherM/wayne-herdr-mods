import { cleanup, Clipboard, computed, effect, host, Keyboard, keyboardFrame, lifecycle, Picker, safeArea, Scroll, signal, Text, token, View, WebView } from "nsh";
import type { InputRef, ViewRef, WebViewRef } from "nsh/types";
import { Button, Input, NavPage, Popover } from "nsh/base";
import {
  activeTermAddress, clearStreamListener, clientLog, info, linkEpoch, list, notify,
  paired, recordOp, rpc, sendFile, sendImage, sendImageBytes, setStreamListener, status,
  termDrawn, termOpening, termOutputArrived, termRpcOpened, termTyped, termWebReady,
  transcribeAudio,
} from "../conn";
import { TERM_HTML } from "../term-html";
import { imageInput, LiveLine, PASTE_LF, pasteText } from "../../../app/src/live-line.js";
import { agentKeys } from "../../../app/src/agent-keys.js";
import { safeHttpUrl } from "../../../app/src/term-select.js";
import { enqueue, termSession } from "../../../app/src/term-session.js";
import {
  base, GlassCapsule, GlassCircle, glassFallbackClass, glassStyle, Icon, spaceName, tapHaptic,
} from "../ui/controls";
import { FilesSheet } from "./FilesSheet";
import { fromBase64, hostCan, type PasteData } from "../ui/native";
import { Spinner } from "@/components/ui/spinner";
import checkIcon from "../../assets/check.svg";
import chevronDownIcon from "../../assets/chevron-down.svg";
import chevronIcon from "../../assets/chevron.svg";
import downIcon from "../../assets/down.svg";
import folderOutlineIcon from "../../assets/folder-outline.svg";
import kbdIcon from "../../assets/kbd.svg";
import micIcon from "../../assets/mic.svg";
import pasteIcon from "../../assets/paste.svg";
import photoIcon from "../../assets/photo.svg";
import plusIcon from "../../assets/plus.svg";
import xIcon from "../../assets/x.svg";

/**
 * The edit menu's Paste (no "Allow Paste?" prompt), where the Swift host has it; `PASTE_KEY`: the key strip's
 * paste key opens it at the key, as a text field's caret does. Not the system's paste button (UIPasteControl):
 * inside the glass key strip the iPhone drew it as an empty blue square (2026-11-28), though the simulator drew
 * it right. Without them, the ⌘V key reads the clipboard itself, and iOS asks.
 */
const MENU_PASTE = hostCan("selection.paste");
const PASTE_KEY = MENU_PASTE && hostCan("selection.paste-key");
const LOUPE = hostCan("selection.loupe");

const KEYBAR_FRONT: [string, string][] = [
  ...(PASTE_KEY ? [] : [["⌘V", "paste"] as [string, string]]), ["Esc", "\x1b"], ["⏎", "\r"], ["↑", "up"], ["↓", "down"], ["^C", "\x03"], ["⇧Tab", "\x1b[Z"],
];
const KEYBAR_BACK: [string, string][] = [
  ["\\n", PASTE_LF], ["Tab", "\t"], ["←", "left"], ["→", "right"],
];
const ARROWS: Record<string, string> = { up: "A", down: "B", right: "C", left: "D" };
const REPEAT = new Set(["up", "down", "left", "right"]);
const MAX_VOICE_MS = 60_000;
const WAVE_BARS = 44;
const WAVE_POLL_MS = 60;
const PAGE_READY_FALLBACK_MS = 1500;
const WEB_PING_MS = 600;
const MAX_WEB_RECOVERS = 3;
const RECOVER_COOLDOWN_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const emptyWave = () => Array.from({ length: WAVE_BARS }, () => 0);

function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

export function TermScreen(props: {
  address: string;
  onBack: () => void;
  onOpenPreview: (rootId: string, path: string, title: string) => void;
}) {
  const address = props.address;
  const term = computed(() => list().terminals.find((t) => t.address === address));
  const appCursor = signal(false);
  const atLatest = signal(true);
  const notice = signal("");
  const burst = signal("");
  const focused = signal(false);
  const uploading = signal("");
  const voiceState = signal<"" | "starting" | "rec" | "busy">("");
  const voiceSec = signal(0);
  const waveBars = signal<number[]>(emptyWave());
  const attachOpen = signal(false);
  const litKey = signal("");
  const filesOpen = signal(false);
  const webReady = signal(false);
  const webEpoch = signal(0);

  let litTimer: any = 0;
  let noticeTimer: any = 0;
  let repeatDelay: any = 0;
  let repeatEvery: any = 0;
  let didRepeat = false;
  let voiceTickTimer: any = 0;
  let voiceMeterTimer: any = 0;
  let voiceLimitTimer: any = 0;
  let voiceGen = 0;
  let recStartedAt = 0;
  let disposed = false;
  let bootTimer: any = 0;
  let pingTimer: any = 0;
  let pingSeq = 0;
  let webDeadInBg = false;
  let recoverCount = 0;
  let lastRecoverAt = 0;

  let mountedAt = Date.now();
  termOpening(address, false);
  function armBootTimer(gen: number) {
    clearTimeout(bootTimer);
    bootTimer = setTimeout(() => {
      if (gen !== webEpoch() || pageReady) return;
      clientLog("warn", "term.ready_timeout", { address, ms: PAGE_READY_FALLBACK_MS, gen });
      webReady.set(true);
    }, PAGE_READY_FALLBACK_MS);
  }
  armBootTimer(0);

  let field!: InputRef;
  let web: WebViewRef | undefined;
  let pageReady = false;
  const toPage: string[] = [];
  const post = (v: object) => {
    const m = JSON.stringify(v);
    if (pageReady && web) web.postMessage(m);
    else toPage.push(m);
  };
  // The system selection menu (Swift SelectionMenu) acts on the page's selection.
  // Paste comes from the system's edit menu with what was pasted: typed here, and the page drops its selection.
  const offSelAction = host.available()
    ? host.on("selection.action", (d: any) => {
      if (d?.action === "paste") insertPasted(d);
      post({ t: "selAction", action: d?.action });
    })
    : null;
  function clearPing() {
    clearTimeout(pingTimer);
    pingTimer = 0;
  }
  function recoverWebView(reason: string) {
    clearTimeout(bootTimer);
    clearPing();
    toPage.length = 0;
    pageReady = false;
    webReady.set(false);
    session.send({ type: "viewLost" });
    if (lifecycle() === "background") {
      webDeadInBg = true;
      clientLog("warn", "term.web_lost_bg", { address, reason });
      return;
    }
    const now = Date.now();
    if (recoverCount >= MAX_WEB_RECOVERS && now - lastRecoverAt < 30_000) {
      clientLog("error", "term.web_recover_limit", { address, reason, count: recoverCount });
      return;
    }
    if (now - lastRecoverAt < RECOVER_COOLDOWN_MS && reason !== "bg_resume") return;
    lastRecoverAt = now;
    recoverCount++;
    webDeadInBg = false;
    mountedAt = now;
    const next = webEpoch() + 1;
    clientLog("warn", "term.web_remount", { address, reason, gen: next, count: recoverCount });
    web = undefined;
    webEpoch.set(next);
    armBootTimer(next);
  }
  function probeWebView(why: string) {
    if (!pageReady || lifecycle() !== "active" || pingTimer) return;
    const id = ++pingSeq;
    const gen = webEpoch();
    post({ t: "ping", id });
    pingTimer = setTimeout(() => {
      pingTimer = 0;
      if (gen !== webEpoch() || !pageReady || lifecycle() !== "active") return;
      clientLog("warn", "term.web_unresponsive", { address, why, id, ms: WEB_PING_MS });
      recoverWebView(`ping_timeout:${why}`);
    }, WEB_PING_MS);
  }

  function flashNotice(msg: string, ms = 1800) {
    clearTimeout(noticeTimer);
    notice.set(msg);
    if (ms > 0) {
      noticeTimer = setTimeout(() => {
        if (notice() === msg) notice.set("");
      }, ms);
    }
  }

  let sendQ = Promise.resolve();
  function typed(e: { m: string; p: any; after?: number }) {
    sendQ = enqueue(sendQ, async () => {
      if (e.p.s !== session.state.s) {
        session.send({ type: "input", m: e.m, p: { ...e.p, s: undefined }, after: e.after });
        return;
      }
      notify(e.m, e.p);
      if (e.after) await sleep(e.after);
    });
  }

  const session = termSession(address, (effects, ses) => {
    for (const e of effects) {
      if (e.type === "rpc" && e.m === "term.open") {
        const epoch = e.epoch;
        if (ses.state.opened) termOpening(address, true);
        const openT0 = Date.now();
        rpc("term.open", e.p).then(
          (r: any) => { termRpcOpened(Date.now() - openT0); ses.send({ type: "opened", r, epoch }); },
          (err: any) => ses.send({ type: "openFailed", message: err?.message ?? String(err), epoch }),
        );
      } else if (e.type === "rpc") {
        rpc(e.m, e.p).catch(() => {});
      } else if (e.type === "notify" && e.m === "term.fit") {
        clientLog("info", "term.fit_tx", { address, s: e.p?.s, fit: e.p?.fit ?? null });
        notify(e.m, e.p);
      } else if (e.type === "notify" && e.m === "term.more") {
        clientLog("info", "term.more_tx", { address, s: e.p?.s, have: e.p?.have });
        notify(e.m, e.p);
      } else if (e.type === "notify") {
        typed(e);
      } else if (e.type === "view") {
        post(e.msg.t === "out" ? { t: "out", d: e.msg.d, fresh: e.msg.fresh, hist: e.msg.hist, older: e.msg.older } : e.msg);
        if (e.msg.t === "open" && e.msg.reopened) probeWebView("reopen");
      } else if (e.type === "notice") {
        notice.set(e.text);
      } else if (e.type === "retry") {
        setTimeout(() => ses.send({ type: "retry" }), e.ms);
      }
    }
  });
  const sid = () => session.state.s;

  function lightKey(label: string) {
    clearTimeout(litTimer);
    litKey.set(label);
    litTimer = setTimeout(() => litKey.set(""), 3000);
  }
  function clearLit() {
    if (!litKey()) return;
    clearTimeout(litTimer);
    litKey.set("");
  }
  function stopRepeat() {
    clearTimeout(repeatDelay);
    clearInterval(repeatEvery);
    repeatDelay = repeatEvery = 0;
  }

  function out(d: string, after = 0, scrollLatest = true) {
    if (scrollLatest) {
      post({ t: "typing" });
      termTyped();
    }
    session.send({ type: "input", m: "term.input", p: { d }, after });
  }
  const line = new LiveLine((d) => out(d));
  const sync = () => { burst.set(line.value); };

  const onStream = (msg: any) => {
    if (msg.ev === "out") termOutputArrived();
    else if (msg.ev === "size") clientLog("info", "term.size_ev", { address, s: msg.s, cols: msg.cols, rows: msg.rows });
    else if (msg.ev === "closed") clientLog("info", "term.closed_ev", { address, s: msg.s, reason: msg.reason ?? null, exitCode: msg.exitCode ?? null });
    session.send({ type: "stream", msg });
  };

  activeTermAddress.set(address);
  setStreamListener(onStream);

  let seenEpoch = linkEpoch();
  effect(() => {
    const n = linkEpoch();
    const ready = status() === "ready";
    session.send({ type: "link", ready, renewed: ready && n !== seenEpoch });
    if (ready) seenEpoch = n;
  });
  effect(() => { if (webReady()) session.send({ type: "view" }); });
  effect(() => {
    const t = term();
    const st = session.state;
    if (t && st.opened && !st.sized) post({ t: "size", cols: t.cols, rows: t.rows });
  });
  let wasAway = false;
  effect(() => {
    const st = lifecycle();
    if (st === "background") {
      wasAway = true;
      clearPing();
      clientLog("info", "term.away", { address, s: sid(), on: true, fit: session.state.fit ?? null, phase: session.state.phase });
      session.send({ type: "away", on: true });
    } else if (st === "active") {
      clientLog("info", "term.away", { address, s: sid(), on: false, fit: session.state.fit ?? null, phase: session.state.phase });
      session.send({ type: "away", on: false });
      if (webDeadInBg) {
        wasAway = false;
        recoverWebView("bg_resume");
      } else if (wasAway) {
        wasAway = false;
        probeWebView("resume");
      }
    }
  });

  function clearVoiceTimers() {
    clearInterval(voiceTickTimer);
    clearInterval(voiceMeterTimer);
    clearTimeout(voiceLimitTimer);
    voiceTickTimer = voiceMeterTimer = voiceLimitTimer = 0;
  }

  cleanup(() => {
    offSelAction?.();
    disposed = true;
    voiceGen++;
    clientLog("info", "term.cleanup", { address, s: sid() });
    if (activeTermAddress() === address) activeTermAddress.set(null);
    clearTimeout(bootTimer);
    clearPing();
    clearTimeout(litTimer);
    clearTimeout(noticeTimer);
    stopRepeat();
    clearVoiceTimers();
    if (voiceState() === "starting" || voiceState() === "rec") {
      try { host.call("voice.cancel").catch(() => {}); } catch {}
    }
    clearStreamListener(onStream);
    session.send({ type: "dispose" });
  });

  function fromPage(data: string) {
    let m: any;
    try { m = JSON.parse(data); } catch { return; }
    clearPing();
    if (m.t === "pong") {
      recoverCount = 0;
      return;
    }
    if (m.t === "ready") {
      clearTimeout(bootTimer);
      const webMs = Date.now() - mountedAt;
      termWebReady(webMs);
      clientLog("info", "term.ready", { ms: webMs, fit: m.fit ?? null, gen: webEpoch() });
      pageReady = true;
      if (m.fit) session.send({ type: "fit", fit: m.fit });
      for (const x of toPage.splice(0)) web?.postMessage(x);
      webReady.set(true);
    } else if (m.t === "fit") {
      session.send({ type: "fit", fit: m.fit });
    } else if (m.t === "ack" && sid() !== null) {
      notify("term.ack", { s: sid(), n: m.n });
    } else if (m.t === "drawn") {
      recoverCount = 0;
      termDrawn();
      clearLit();
      appCursor.set(Boolean(m.appCursor));
    } else if (m.t === "atLatest") {
      atLatest.set(Boolean(m.on));
    } else if (m.t === "selMenu") {
      // A Paste-only menu (a long-press on blank cells) needs a host whose menu has Paste.
      if (host.available() && (!m.paste || MENU_PASTE)) host.call("selection.menu", m).catch(() => {});
    } else if (m.t === "loupe") {
      if (LOUPE) host.call("selection.loupe", m).catch(() => {});
    } else if (m.t === "more") {
      session.send({ type: "more", have: m.have });
    } else if (m.t === "wheel" && sid() !== null) {
      notify("term.input", { s: sid(), d: m.d });
    } else if (m.t === "coast" && sid() !== null) {
      if (m.stop) notify("term.coast", { s: sid(), stop: true });
      else notify("term.coast", { s: sid(), d: m.d, v: m.v, cell: m.cell });
    } else if (m.t === "tap") {
      field.focus();
    } else if (m.t === "haptic") {
      tapHaptic();
    } else if (m.t === "copy" && typeof m.text === "string" && m.text) {
      tapHaptic();
      Clipboard.writeText(m.text).then(() => flashNotice("Copied", 1500)).catch(() => {});
    } else if (m.t === "openUrl" && typeof m.url === "string") {
      const safe = safeHttpUrl(m.url);
      if (safe && host.available()) {
        tapHaptic();
        host.call("url.open", { url: safe }).catch((err: any) => flashNotice(err?.message || "Can't open the link"));
      }
    } else if (m.t === "diag" && typeof m.ev === "string") {
      const { t: _t, ev, ...rest } = m;
      clientLog("info", ev, { address, s: sid(), ...rest });
    } else if (m.t === "log") {
      console.warn(`term page: ${m.m}`);
    }
  }

  const named = computed(() => Boolean(info()?.keys));
  const agentShortcuts = computed(() => (named() ? agentKeys(term()) : []));

  function pressNamed(names: string | string[], label = "") {
    const klist = Array.isArray(names) ? names : [names];
    if (label) lightKey(label);
    tapHaptic();
    line.commit();
    sync();
    post({ t: "typing" });
    termTyped();
    recordOp("key", klist.join("+"));
    session.send({ type: "input", m: "term.press", p: { keys: klist } });
  }

  /** What a paste brought (the system's paste button, the edit menu's Paste): typed into the terminal. */
  async function insertPasted(p: PasteData) {
    try {
      if (p.image) {
        uploading.set("pasted image");
        const ext = p.mime === "image/png" ? "png" : "jpg";
        const path = await sendImageBytes(fromBase64(p.image), p.mime || "image/jpeg", address, `pasted.${ext}`);
        line.commit();
        sync();
        out(imageInput(path, 0, 1).d);
        return;
      }
      if (!p.text) { flashNotice("Clipboard is empty"); return; }
      tapHaptic();
      line.commit();
      sync();
      out(pasteText(p.text.replace(/\r\n?/g, "\n")));
    } catch (e: any) {
      flashNotice(`Paste failed: ${e.message}`);
    } finally {
      uploading.set("");
    }
  }

  /** The app's own paste, where the host has no system paste button: iOS asks "Allow Paste?" for it. */
  /** The paste key: the system's Paste over it. Its choice comes back as `selection.action` `paste` (insertPasted). */
  let pasteKey: ViewRef | undefined;
  async function askPaste() {
    tapHaptic();
    const m = await pasteKey?.measure().catch(() => null);
    if (!m) { pasteFromClipboard(); return; }
    const rect = { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height };
    host.call("selection.menu", { show: true, paste: true, space: "app", rect, url: false }).catch(() => pasteFromClipboard());
  }

  async function pasteFromClipboard() {
    try {
      if (await Clipboard.hasImage()) {
        const img = await Clipboard.readImage();
        if (img?.url) {
          uploading.set("clipboard image");
          const blob = await (await fetch(img.url)).blob();
          const path = await sendImage(blob, address, "clipboard.png");
          line.commit();
          sync();
          out(imageInput(path, 0, 1).d);
          return;
        }
      }
      await insertPasted({ text: (await Clipboard.readText()) ?? "" });
    } catch (e: any) {
      flashNotice(`Paste failed: ${e.message}`);
    } finally {
      uploading.set("");
    }
  }

  function key(label: string, seq: string) {
    lightKey(label);
    if (seq === "paste") { pasteFromClipboard(); return; }
    tapHaptic();
    line.commit();
    sync();
    const bytes = ARROWS[seq] ? `\x1b${appCursor() ? "O" : "["}${ARROWS[seq]}` : seq;
    out(bytes);
  }

  function onKeyPress(label: string, seq: string) {
    if (didRepeat) { didRepeat = false; return; }
    key(label, seq);
  }

  function onKeyDown(label: string, seq: string) {
    if (!REPEAT.has(seq)) return;
    stopRepeat();
    didRepeat = false;
    repeatDelay = setTimeout(() => {
      didRepeat = true;
      key(label, seq);
      repeatEvery = setInterval(() => key(label, seq), 70);
    }, 380);
  }

  function send() {
    line.submit();
    notice.set("");
    sync();
  }

  function onInputChange(val: string) {
    line.set(val);
    sync();
  }

  async function pick() {
    try {
      const got = await Picker.pickImages({ multiple: true, limit: 6, maxDimension: 2048, quality: 0.85 });
      for (const [i, g] of got.entries()) {
        uploading.set(`image ${i + 1}/${got.length}`);
        const path = await sendImage(g.file, address);
        line.commit();
        sync();
        const { d, after } = imageInput(path, i, got.length);
        out(d, after);
      }
    } catch (e: any) {
      flashNotice(`Image not sent: ${e.message}`);
    } finally {
      uploading.set("");
    }
  }

  async function pickFiles() {
    try {
      const got = await Picker.pickFiles({ multiple: true, limit: 6, maxSize: 8 * 1024 * 1024 });
      const usable = got.filter((f) => f.status === "read" && f.file);
      const tooBig = got.filter((f) => f.status === "tooLarge");
      if (tooBig.length) flashNotice(`${tooBig[0].name} is over 8 MB`, 2600);
      for (const [i, item] of usable.entries()) {
        uploading.set(`file ${i + 1}/${usable.length}`);
        const path = await sendFile(item.file!, address, item.name);
        line.commit();
        sync();
        const { d, after } = imageInput(path, i, usable.length);
        out(d, after);
      }
    } catch (e: any) {
      flashNotice(`File not sent: ${e.message}`);
    } finally {
      uploading.set("");
    }
  }

  // ---- Liquid Glass live-waveform voice recording (tap mic → [✕ | waveform 0:01 | ✓])
  async function startVoice() {
    if (voiceState()) return;
    if (!host.available() || !info()?.voice) {
      flashNotice(info()?.voice ? "Recording isn't supported here" : "No voice key on the Mac");
      return;
    }
    if (kbdOpen()) Keyboard.dismiss();
    tapHaptic();
    notice.set("");
    const gen = ++voiceGen;
    voiceState.set("starting");
    voiceSec.set(0);
    waveBars.set(emptyWave());
    try {
      await host.call("voice.start");
      if (disposed || gen !== voiceGen) {
        host.call("voice.cancel").catch(() => {});
        return;
      }
      recStartedAt = Date.now();
      voiceState.set("rec");
      voiceTickTimer = setInterval(() => {
        if (gen !== voiceGen) return;
        voiceSec.set(Math.floor((Date.now() - recStartedAt) / 1000));
      }, 250);
      const sampleMeter = () => {
        if (gen !== voiceGen) return;
        host.call<{ level?: number }>("voice.meter").then((r) => {
          if (disposed || gen !== voiceGen || voiceState() !== "rec") return;
          const level = typeof r?.level === "number" ? Math.max(0, Math.min(1, r.level)) : 0;
          waveBars.update((prev) => [...prev.slice(1), level]);
        }).catch(() => {});
      };
      sampleMeter();
      voiceMeterTimer = setInterval(sampleMeter, WAVE_POLL_MS);
      voiceLimitTimer = setTimeout(() => {
        if (gen === voiceGen && voiceState() === "rec") confirmVoice();
      }, MAX_VOICE_MS);
    } catch (err: any) {
      if (gen === voiceGen) {
        clearVoiceTimers();
        voiceState.set("");
        flashNotice(err?.message || "Couldn't start recording");
      }
    }
  }

  function cancelVoice() {
    voiceGen++;
    clearVoiceTimers();
    voiceState.set("");
    voiceSec.set(0);
    waveBars.set(emptyWave());
    try { host.call("voice.cancel").catch(() => {}); } catch {}
  }

  async function confirmVoice() {
    if (voiceState() !== "rec") return;
    tapHaptic();
    const gen = ++voiceGen;
    clearVoiceTimers();
    voiceState.set("busy");
    try {
      const res = await host.call<{ data: string; mime: string }>("voice.stop");
      if (disposed || gen !== voiceGen) return;
      if (!res?.data) {
        flashNotice("Didn't hear anything");
        return;
      }
      const { text } = await transcribeAudio(res.data, res.mime || "audio/mp4", address);
      if (disposed || gen !== voiceGen) return;
      if (text) {
        tapHaptic();
        const sep = line.value && !/\s$/.test(line.value) ? " " : "";
        line.set(line.value + sep + text);
        sync();
      } else {
        flashNotice("Didn't catch that");
      }
    } catch (err: any) {
      if (!disposed && gen === voiceGen) flashNotice(`Couldn't transcribe: ${err.message}`);
    } finally {
      if (!disposed && gen === voiceGen) {
        voiceState.set("");
        voiceSec.set(0);
        waveBars.set(emptyWave());
      }
    }
  }

  const spaceLabel = computed(() => {
    const { terminals, layout } = list();
    const byAddr = new Map(terminals.map((x) => [x.address, x]));
    const sp = layout.find((s) => s.tabs.some((tab) => tab.terminals.includes(address)));
    return sp ? spaceName(sp, byAddr) : base(term()?.cwd);
  });

  /** What runs in it, as the session list names it; its internal address (`t37`) is never shown. */
  const title = computed(() => {
    const t = term();
    return t?.app || t?.program || base(t?.cwd) || spaceLabel() || "Terminal";
  });

  const macName = computed(() => paired()?.desktopName ?? info()?.desktopName ?? "Mac");

  /** Where it is: its workspace (and its folder when that is another), and the Mac. */
  const subtitle = computed(() => {
    const sp = spaceLabel();
    const cwd = base(term()?.cwd);
    const where = cwd && sp && cwd !== sp ? `${sp} / ${cwd}` : sp || cwd;
    return [where, macName()].filter(Boolean).join(" · ");
  });

  const floatingStatus = computed(() => {
    if (uploading()) return { text: `Uploading ${uploading()}…`, spin: true };
    if (status() !== "ready") return { text: `Reconnecting to ${macName()}…`, spin: true };
    if (notice()) return { text: notice(), spin: false };
    return null;
  });

  const voiceOk = computed(() => Boolean(info()?.voice) && host.available());
  const kbdOpen = computed(() => focused() || keyboardFrame().height > 0);

  return (
    <NavPage title={title()} headerVisible={false} statusBar={{ foreground: "light" }}>
      <View class="flex-1 bg-term-bg pt-[env(safe-area-inset-top)] pb-[env(keyboard-inset-height)]">
        <View class="flex-row items-center gap-3 px-3.5 pt-1 pb-2">
          <GlassCircle
            onPress={props.onBack}
            size={44}
            tone="term"
            accessibilityLabel="Back"
            testID="term-back"
          >
            <View style={{ rotate: "180deg" }}>
              <Icon src={chevronIcon} size={20} class="tint-term-fg" />
            </View>
          </GlassCircle>

          <View class="flex-1 items-center gap-0.5">
            <Text class="text-[17px] font-semibold text-term-fg" style={{ numberOfLines: 1 }}>
              {title()}
            </Text>
            <Text class="text-[13px] text-term-muted" style={{ numberOfLines: 1 }}>
              {subtitle()}
            </Text>
          </View>

          <GlassCircle
            onPress={() => filesOpen.set(true)}
            size={44}
            tone="term"
            accessibilityLabel="Files"
            testID="term-files"
          >
            <Icon src={folderOutlineIcon} size={20} class="tint-term-fg" />
          </GlassCircle>
        </View>

        <View class="relative flex-1 bg-term-bg">
          <Each of={[webEpoch()]}>
            {(k) => {
              const gen = k();
              return (
                <WebView
                  ref={(el) => { if (gen === webEpoch()) web = el; }}
                  html={TERM_HTML}
                  style={{ flex: 1 }}
                  scrollable={false}
                  onMessage={(e) => { if (gen === webEpoch()) fromPage(e.data); }}
                  onError={(e) => {
                    if (gen !== webEpoch()) return;
                    clientLog("warn", "term.web_error", { address, gen, code: e.code ?? null, msg: e.message });
                    if (e.code === "ERR_NSH_WEBVIEW_TERMINATED") recoverWebView("terminated");
                  }}
                  testID="term-web"
                />
              );
            }}
          </Each>

          <If when={!atLatest()}>
            <View class="absolute right-3.5 bottom-3">
              <GlassCircle
                onPress={() => post({ t: "toLatest" })}
                size={38}
                tone="term"
                accessibilityLabel="Jump to latest"
                testID="to-latest"
              >
                <Icon src={downIcon} size={18} class="tint-term-fg" />
              </GlassCircle>
            </View>
          </If>
        </View>

        {/* The bar under the terminal: one glass capsule of keys, the voice and keyboard circles beside it. */}
        <View
          class="relative items-center gap-2 bg-term-bg px-3 pt-1.5"
          style={{ paddingBottom: keyboardFrame().height > 0 ? 8 : safeArea().bottom + 8 }}
        >
          <If when={floatingStatus()}>
            {(st) => (
              <GlassCapsule tone="term" class="h-9 gap-2 px-4">
                {st().spin ? <Spinner side={15} tint={token("term-muted")} /> : null}
                <Text class="text-[13.5px] font-medium text-term-fg" style={{ numberOfLines: 1 }}>
                  {st().text}
                </Text>
              </GlassCapsule>
            )}
          </If>

          {/* Recording takes the bar's place. */}
          <If when={voiceState() === "rec" || voiceState() === "starting"}>
            <GlassCapsule tone="term" class="w-full gap-2 px-1.5" style={{ height: 48 }}>
              <Button
                onPress={cancelVoice}
                class="h-[36px] w-[36px] items-center justify-center rounded-full transition-transform duration-150 active:scale-95 active:bg-term-key-press"
                accessibilityLabel="Cancel recording"
                testID="voice-cancel"
              >
                <Icon src={xIcon} size={17} class="tint-term-fg" />
              </Button>

              <View class="h-full flex-1 flex-row items-center justify-between overflow-hidden px-1.5">
                {waveBars().map((lvl) => (
                  <View
                    class={`w-[2.5px] rounded-full ${lvl > 0.06 ? "bg-wave-active" : "bg-wave-idle"}`}
                    style={{ height: Math.max(3, Math.round(3 + lvl * 20)) }}
                  />
                ))}
              </View>

              <Text
                class="min-w-[36px] text-right text-[13.5px] text-term-muted"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {formatClock(voiceSec())}
              </Text>

              <Button
                onPress={confirmVoice}
                disabled={voiceState() !== "rec"}
                class="h-[34px] w-[34px] items-center justify-center rounded-full bg-primary transition-transform duration-150 active:scale-95 disabled:opacity-50"
                accessibilityLabel="Done recording"
                testID="voice-confirm"
              >
                <Icon src={checkIcon} size={17} class="tint-primary-foreground" />
              </Button>
            </GlassCapsule>
          </If>

          <If when={voiceState() === "busy"}>
            <GlassCapsule tone="term" class="w-full items-center justify-center gap-2 px-4" style={{ height: 48 }}>
              <Spinner side={16} tint={token("term-muted")} />
              <Text class="text-[14px] font-medium text-term-muted">Transcribing…</Text>
            </GlassCapsule>
          </If>

          <If when={!voiceState()}>
            <View class="w-full flex-row items-center gap-2" style={{ height: kbdOpen() ? 44 : 50 }}>
              {/* One group of keys in one capsule; their press is a fill, they have no background of their own. */}
              <GlassCapsule tone="term" class="h-full flex-1 gap-0.5 overflow-hidden px-1">
                <Popover
                  open={attachOpen()}
                  onOpenChange={(e) => attachOpen.set(e.open)}
                  placement="top"
                  align="start"
                  offset={12}
                  popupClass={`w-[216px] overflow-hidden rounded-[24px] py-1.5 transition-all duration-150 ${glassFallbackClass("term")}`}
                  popupStyle={glassStyle("term")}
                  popupStartingClass="opacity-0 scale-95"
                  popupEndingClass="opacity-0 scale-95"
                  trigger={
                    <View
                      accessibilityLabel="Add"
                      testID="pick"
                      class="h-[40px] w-[40px] items-center justify-center rounded-full active:bg-term-key-press"
                    >
                      <Icon src={plusIcon} size={19} class="tint-term-fg" />
                    </View>
                  }
                >
                  <View>
                    <Button
                      onPress={() => { attachOpen.set(false); pickFiles(); }}
                      class="min-h-[48px] flex-row items-center gap-3.5 px-5 active:bg-term-key"
                      testID="attach-files"
                      accessibilityLabel="Choose file"
                    >
                      <Icon src={folderOutlineIcon} size={19} class="tint-term-fg" />
                      <Text class="text-[16px] font-medium text-term-fg">Choose file</Text>
                    </Button>
                    <Button
                      onPress={() => { attachOpen.set(false); pick(); }}
                      class="min-h-[48px] flex-row items-center gap-3.5 px-5 active:bg-term-key"
                      testID="attach-photo"
                      accessibilityLabel="Photo library"
                    >
                      <Icon src={photoIcon} size={19} class="tint-term-fg" />
                      <Text class="text-[16px] font-medium text-term-fg">Photo library</Text>
                    </Button>
                    <If when={!PASTE_KEY}>
                      <Button
                        onPress={() => { attachOpen.set(false); pasteFromClipboard(); }}
                        class="min-h-[48px] flex-row items-center gap-3.5 px-5 active:bg-term-key"
                        testID="attach-paste"
                        accessibilityLabel="Paste clipboard"
                      >
                        <Icon src={pasteIcon} size={19} class="tint-term-fg" />
                        <Text class="text-[16px] font-medium text-term-fg">Paste clipboard</Text>
                      </Button>
                    </If>
                  </View>
                </Popover>

                <View class="h-[22px] w-px bg-term-border" />

                <Scroll
                  horizontal
                  scrollbar={false}
                  keyboardShouldPersistTaps="always"
                  class="flex-1"
                  contentClass="flex-row items-center pr-2"
                >
                  <If when={PASTE_KEY}>
                    <Button
                      ref={(el) => (pasteKey = el)}
                      onPress={askPaste}
                      accessibilityLabel="Paste"
                      testID="paste"
                      class="h-[40px] min-w-[38px] items-center justify-center rounded-full px-2.5 active:bg-term-key-press"
                    >
                      <Icon src={pasteIcon} size={18} class="tint-term-fg" />
                    </Button>
                  </If>
                  {KEYBAR_FRONT.map(([label, seq]) => (
                    <Button
                      onPress={() => onKeyPress(label, seq)}
                      onPressDown={() => onKeyDown(label, seq)}
                      onPressUp={stopRepeat}
                      testID={seq === "\r" ? "send" : undefined}
                      accessibilityLabel={label}
                      class={`h-[40px] min-w-[38px] items-center justify-center rounded-full px-2.5 active:bg-term-key-press ${
                      litKey() === label ? "bg-term-key-press" : ""
                    }`}
                    >
                      <Text class="text-[15px] font-medium text-term-fg">{label}</Text>
                    </Button>
                  ))}
                  {agentShortcuts().map(([label, names]) => (
                    <Button
                      onPress={() => pressNamed(names, label)}
                      accessibilityLabel={label}
                      class={`h-[40px] min-w-[38px] items-center justify-center rounded-full px-2.5 active:bg-term-key-press ${
                      litKey() === label ? "bg-term-key-press" : ""
                    }`}
                    >
                      <Text class="text-[15px] font-medium text-term-fg">{label}</Text>
                    </Button>
                  ))}
                  {KEYBAR_BACK.map(([label, seq]) => (
                    <Button
                      onPress={() => onKeyPress(label, seq)}
                      onPressDown={() => onKeyDown(label, seq)}
                      onPressUp={stopRepeat}
                      accessibilityLabel={label}
                      class={`h-[40px] min-w-[38px] items-center justify-center rounded-full px-2.5 active:bg-term-key-press ${
                      litKey() === label ? "bg-term-key-press" : ""
                    }`}
                    >
                      <Text class="text-[15px] font-medium text-term-fg">{label}</Text>
                    </Button>
                  ))}
                </Scroll>
              </GlassCapsule>

              <GlassCircle onPress={startVoice} size={kbdOpen() ? 44 : 50} tone="term" testID="voice" accessibilityLabel="Voice input">
                <Icon src={micIcon} size={19} class={voiceOk() ? "tint-term-fg" : "tint-term-muted"} />
              </GlassCircle>

              <GlassCircle
                onPress={() => { if (kbdOpen()) Keyboard.dismiss(); else field.focus(); }}
                size={kbdOpen() ? 44 : 50}
                tone="term"
                testID="kbd-toggle"
                accessibilityLabel={kbdOpen() ? "Hide keyboard" : "Keyboard"}
              >
                <Icon src={kbdOpen() ? chevronDownIcon : kbdIcon} size={19} class="tint-term-fg" />
              </GlassCircle>
            </View>
          </If>

          {/* The keyboard's field, out of sight: what is typed goes straight to the terminal. */}
          <Input
            ref={field}
            value={burst()}
            multiline
            submitBehavior="submit"
            returnKeyType="send"
            autoCapitalize="none"
            autoCorrect={false}
            onChange={(e) => onInputChange(e.value)}
            onCompositionChange={(e) => { line.compose(e.composing); sync(); }}
            onKeyPress={(e) => { if (e.key === "Backspace") line.backspace(); }}
            onSubmit={send}
            onFocus={() => focused.set(true)}
            onBlur={() => focused.set(false)}
            class="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
            testID="composer"
            accessibilityLabel="Type to terminal"
          />
        </View>

        <FilesSheet
          open={filesOpen()}
          rootId={`term:${address}`}
          subtitle={spaceLabel()}
          onClose={() => filesOpen.set(false)}
          onOpenFile={(rootId, path, fileTitle) => props.onOpenPreview(rootId, path, fileTitle)}
        />
      </View>
    </NavPage>
  );
}
