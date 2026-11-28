// Needs: node ios/build-term.mjs (writes ios/src/term-html.ts) and Google Chrome. No relay, no desktop.
// Text selected in the iOS terminal page while an agent keeps drawing (DESIGN.md「选字时画面不动」):
// the menu must not be asked for again on every frame, and Copy must copy what was selected.
// Frames are shaped as Antigravity's (agy, gemini-4-carbon-high, 2026-11-27): the alternate screen,
// then one synchronized frame every ~80 ms that moves the cursor up and rewrites lines in place.
//   node dev/sel-stream-smoke.mjs        → exit code 1 if either fails
//   node dev/sel-stream-smoke.mjs FILE   → replay a raw recording instead (script -q FILE agy …)
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { TERM_HTML } from '../ios/src/term-html.ts';

const COLS = 57, ROWS = 49;
const SYNC_ON = '\x1b[?2026h', SYNC_OFF = '\x1b[?2026l';

/** agy-shaped frames: the answer's lines redrawn in place, each frame with other words. */
function synthetic(n) {
  const out = [Buffer.from('\x1b[?1049h\x1b[H\x1b[2J')];
  for (let f = 0; f < n; f++) {
    let s = `${SYNC_ON}\x1b[H`;
    // Short words, other ones in every frame (as an answer being written).
    for (let r = 0; r < ROWS - 4; r++) s += `\x1b[2K${`a${f}b${r} `.repeat(6)}\r\n`;
    out.push(Buffer.from(`${s}\x1b[2K> thinking ${f}${SYNC_OFF}`));
  }
  return out;
}

function recorded(file) {
  const raw = readFileSync(file), mark = Buffer.from(SYNC_ON), out = [];
  let at = 0;
  for (;;) { const i = raw.indexOf(mark, at + 1); if (i < 0) { out.push(raw.subarray(at)); return out; } out.push(raw.subarray(at, i)); at = i; }
}

const frames = process.argv[2] ? recorded(process.argv[2]) : synthetic(120);
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
let failed = false;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 375, height: 740, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => { window.__posted = []; window.nsh = { postMessage: (m) => window.__posted.push(JSON.parse(m)) }; });
  const file = join(mkdtempSync(join(tmpdir(), 'sel-stream-')), 'term.html');
  writeFileSync(file, TERM_HTML);
  await page.goto(`file://${file}`);
  await new Promise((r) => setTimeout(r, 1200));
  const send = (m) => page.evaluate((s) => window.dispatchEvent(new MessageEvent('message', { data: s })), JSON.stringify(m));
  const posted = () => page.evaluate(() => window.__posted);
  const out = (buf) => send({ t: 'out', d: buf.toString('base64') });
  await send({ t: 'open', sized: false, cols: COLS, rows: ROWS });

  const mid = Math.floor(frames.length * 0.45);
  for (let i = 0; i < mid; i++) await out(frames[i]);
  await new Promise((r) => setTimeout(r, 400));

  // Long-press a word, as a finger does (touch-scroll.js: 380 ms).
  const cdp = await page.createCDPSession();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 180 }] });
  await new Promise((r) => setTimeout(r, 600));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((r) => setTimeout(r, 200));
  const at = (await posted()).length;
  const shownFirst = (await posted()).filter((m) => m.t === 'selMenu' && m.show).length;
  if (shownFirst !== 1) { console.log(`FAIL: want the menu asked for once on long-press, got ${shownFirst}`); failed = true; }

  // What the selection held right then. A twin page gets the same frames and the same long-press,
  // and copies at once: the reference for what Copy must give later.
  const twin = await browser.newPage();
  await twin.setViewport({ width: 375, height: 740, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await twin.evaluateOnNewDocument(() => { window.__posted = []; window.nsh = { postMessage: (m) => window.__posted.push(JSON.parse(m)) }; });
  await twin.goto(`file://${file}`);
  await new Promise((r) => setTimeout(r, 1200));
  const tsend = (m) => twin.evaluate((s) => window.dispatchEvent(new MessageEvent('message', { data: s })), JSON.stringify(m));
  await tsend({ t: 'open', sized: false, cols: COLS, rows: ROWS });
  for (let i = 0; i < mid; i++) await tsend({ t: 'out', d: frames[i].toString('base64') });
  await new Promise((r) => setTimeout(r, 400));
  const tcdp = await twin.createCDPSession();
  await tcdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 180 }] });
  await new Promise((r) => setTimeout(r, 600));
  await tcdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((r) => setTimeout(r, 200));
  await tsend({ t: 'selAction', action: 'copy' });
  const want = (await twin.evaluate(() => window.__posted)).filter((m) => m.t === 'copy').at(-1)?.text;
  await twin.close();

  // The agent keeps drawing for ~4 s at its pace.
  let bytes = 0;
  for (let i = mid; i < Math.min(frames.length, mid + 50); i++) { bytes += frames[i].length; await out(frames[i]); await new Promise((r) => setTimeout(r, 80)); }
  await new Promise((r) => setTimeout(r, 300));
  const during = (await posted()).slice(at);
  const shows = during.filter((m) => m.t === 'selMenu' && m.show).length;
  const acked = during.filter((m) => m.t === 'ack').reduce((n, m) => n + m.n, 0);
  console.log(`while drawing: menu asked for ${shows}×, acked ${acked} of ${bytes} bytes`);
  if (shows !== 0) { console.log('FAIL: the menu was asked for again while nothing about the selection changed'); failed = true; }
  if (acked !== bytes) { console.log('FAIL: bytes held while selecting must still be credited (herdr-core must not stop at its window)'); failed = true; }

  const copyAt = (await posted()).length;
  await send({ t: 'selAction', action: 'copy' });
  const got = (await posted()).filter((m) => m.t === 'copy').at(-1)?.text;
  console.log(`selected ${JSON.stringify(want)}, Copy gives ${JSON.stringify(got)}`);
  if (!want || got !== want) { console.log('FAIL: Copy must give the text that was selected'); failed = true; }

  // After Copy the held frames are drawn: the screen catches up, and nothing is credited twice.
  await new Promise((r) => setTimeout(r, 300));
  const after = (await posted()).slice(at).filter((m) => m.t === 'ack').reduce((n, m) => n + m.n, 0);
  if (after !== bytes) { console.log(`FAIL: ${after} bytes credited after drawing the held frames, want ${bytes}`); failed = true; }
  const caughtUp = (await posted()).slice(copyAt).filter((m) => m.t === 'drawn').length;
  if (caughtUp < 1) { console.log('FAIL: the held frames were not drawn after Copy (the screen stays frozen)'); failed = true; }

  // Held output belongs to the screen it came for: a reset (or a new stream) drops it, never draws it after.
  await new Promise((r) => setTimeout(r, 200));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 180 }] });
  await new Promise((r) => setTimeout(r, 600));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((r) => setTimeout(r, 200));
  await out(Buffer.from('STALE_HELD_BEFORE_RESET\r\n'));
  const resetAt = (await posted()).length;
  await send({ t: 'reset' });
  await new Promise((r) => setTimeout(r, 300));
  const stale = (await posted()).slice(resetAt).filter((m) => m.t === 'drawn').length;
  if (stale) { console.log('FAIL: output held before a reset was drawn after it'); failed = true; }
  if (!failed) console.log('OK');
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
