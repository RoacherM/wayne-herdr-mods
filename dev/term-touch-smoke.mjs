// Needs: node ios/build-term.mjs (writes ios/src/term-html.ts) and Google Chrome. No relay, no desktop.
// What the iOS terminal page asks the Swift host for under a finger (DESIGN.md「原生 App 的样子」第 2 批):
// a long-press on blank cells asks for a Paste-only menu; on a word, the menu and the system magnifier,
// which ends when the finger lifts; the menu's Paste ends the selection.
//   node dev/term-touch-smoke.mjs        → exit code 1 if any of it does not hold
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { TERM_HTML } from '../ios/src/term-html.ts';

const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
let failed = false;
const fail = (why) => { console.log(`FAIL: ${why}`); failed = true; };
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 375, height: 740, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => { window.__posted = []; window.nsh = { postMessage: (m) => window.__posted.push(JSON.parse(m)) }; });
  const file = join(mkdtempSync(join(tmpdir(), 'term-touch-')), 'term.html');
  writeFileSync(file, TERM_HTML);
  await page.goto(`file://${file}`);
  await new Promise((r) => setTimeout(r, 1200));
  const send = (m) => page.evaluate((s) => window.dispatchEvent(new MessageEvent('message', { data: s })), JSON.stringify(m));
  const since = async (n) => (await page.evaluate(() => window.__posted)).slice(n);
  const count = async () => (await page.evaluate(() => window.__posted)).length;
  await send({ t: 'open', sized: false, cols: 44, rows: 40 });
  await send({ t: 'out', d: Buffer.from('hello world\r\nsecond line\r\n').toString('base64') });
  await new Promise((r) => setTimeout(r, 400));
  const cdp = await page.createCDPSession();
  const press = async (x, y, ms = 600) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await new Promise((r) => setTimeout(r, ms));
  };
  const lift = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // Blank cells, far below the text.
  let at = await count();
  await press(200, 500); await lift(); await new Promise((r) => setTimeout(r, 200));
  let got = await since(at);
  const blank = got.filter((m) => m.t === 'selMenu');
  if (blank.length !== 1 || !blank[0].show || !blank[0].paste) fail(`blank long-press: want one Paste-only menu, got ${JSON.stringify(blank)}`);
  if (got.some((m) => m.t === 'loupe')) fail('blank long-press opened the magnifier');

  // A word: the menu (not Paste-only), the magnifier while the finger is down, its end when it lifts.
  at = await count();
  await press(30, 12);
  got = await since(at);
  const menu = got.filter((m) => m.t === 'selMenu' && m.show);
  if (menu.length !== 1 || menu[0].paste) fail(`word long-press: want one menu with a selection, got ${JSON.stringify(menu)}`);
  const begin = got.filter((m) => m.t === 'loupe' && m.phase === 'begin');
  if (begin.length !== 1 || !(begin[0].caret?.h > 0)) fail(`want one loupe begin with a caret, got ${JSON.stringify(begin)}`);
  await lift(); await new Promise((r) => setTimeout(r, 200));
  if (!(await since(at)).some((m) => m.t === 'loupe' && m.phase === 'end')) fail('the magnifier did not end when the finger lifted');

  // The menu's Paste: the app types it; the page drops its selection and hides the menu.
  at = await count();
  await send({ t: 'selAction', action: 'paste' });
  await new Promise((r) => setTimeout(r, 100));
  if (!(await since(at)).some((m) => m.t === 'selMenu' && m.show === false)) fail('Paste did not end the selection');
  if (!failed) console.log('OK');
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
