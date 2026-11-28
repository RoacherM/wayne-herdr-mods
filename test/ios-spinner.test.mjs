// The iOS app's busy circle turns (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」). 2026-11-27 the user saw
// 识别中… (now Transcribing…) and the reconnect line show a still quarter circle: TermScreen drew spinner.svg as a plain icon.
// Every busy circle is shadcn-nsh's Spinner (ios/components/ui/spinner.tsx), a ring that turns, left out
// with reduced motion (the words next to it say what is going on). That it really turns on iOS:
// ios/probe/spinner.test.tsx.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../ios/', import.meta.url);
const sources = (dir) => readdirSync(new URL(dir, root), { recursive: true })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => [`${dir}${f}`, readFileSync(new URL(`${dir}${f}`, root), 'utf8')]);
const all = [...sources('src/'), ['App.tsx', readFileSync(new URL('App.tsx', root), 'utf8')]];

test('no screen draws a busy circle from a still picture', () => {
  assert.deepEqual(all.filter(([, s]) => /spinner\.svg/.test(s)).map(([f]) => f), []);
  assert.deepEqual(
    all.filter(([, s]) => /\bSpinner\b/.test(s) && !s.includes('@/components/ui/spinner')).map(([f]) => f),
    [],
  );
});

test('the Spinner turns, and is left out with reduced motion', () => {
  const src = readFileSync(new URL('components/ui/spinner.tsx', root), 'utf8');
  const body = src.slice(src.indexOf('export function Spinner('));
  assert.match(body, /animationName: "spin"/);
  assert.match(body, /animationIterationCount: "infinite"/);
  assert.match(body, /<If when=\{!reduceMotion\(\)\}>/);
});

test('the reconnect line, Transcribing… and working rows use it', () => {
  const term = readFileSync(new URL('src/screens/TermScreen.tsx', root), 'utf8');
  assert.match(term, /st\(\)\.spin \? <Spinner\b/);
  assert.match(term, /<Spinner\b[^>]*\/>\s*<Text[^>]*>Transcribing…/);
  const home = readFileSync(new URL('src/ui/home.tsx', root), 'utf8');
  assert.match(home, /mark === "working" \? \(\s*<Spinner\b/);
});
