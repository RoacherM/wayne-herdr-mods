// The iOS app's busy circle turns (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」). 2026-11-27 the user saw
// 识别中… and the reconnect line show a still quarter circle: TermScreen drew spinner.svg as a plain icon.
// Every busy circle goes through controls.tsx's Spinner, which turns, and is left out with reduced motion
// (the words next to it say what is going on). That it really turns on iOS: ios/probe/spinner.test.tsx.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../ios/', import.meta.url);
const sources = (dir) => readdirSync(new URL(dir, root), { recursive: true })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => [`${dir}${f}`, readFileSync(new URL(`${dir}${f}`, root), 'utf8')]);
const all = [...sources('src/'), ['App.tsx', readFileSync(new URL('App.tsx', root), 'utf8')]];

test('only the Spinner control draws the busy circle', () => {
  const users = all.filter(([, s]) => s.includes('assets/spinner.svg')).map(([f]) => f);
  assert.deepEqual(users, ['src/ui/controls.tsx']);
});

test('the Spinner turns, and is left out with reduced motion', () => {
  const src = readFileSync(new URL('src/ui/controls.tsx', root), 'utf8');
  const body = src.slice(src.indexOf('export function Spinner('), src.indexOf('\n}\n', src.indexOf('export function Spinner(')));
  assert.match(body, /class="[^"]*\banimate-spin\b/);
  assert.doesNotMatch(body, /motion-safe:animate-spin/);
  assert.match(body, /reduceMotion\(\)/);
});

test('the reconnect line and 识别中… use it', () => {
  const term = readFileSync(new URL('src/screens/TermScreen.tsx', root), 'utf8');
  assert.match(term, /st\(\)\.spin \? <Spinner\b/);
  assert.match(term, /<Spinner\b[^>]*\/>\s*<Text[^>]*>识别中…/);
});
