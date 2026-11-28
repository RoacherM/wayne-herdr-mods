// While text is selected the terminal page holds output and asks for the system menu only when the
// selection moves (DESIGN.md「选字时画面不动」). Seen on 2026-11-27 with agy (gemini-4-carbon-high):
// ~12 frames a second re-asked for the menu each frame, so Copy blinked and copied other text.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHold, HOLD_MAX, menuKey } from '../app/src/sel-hold.js';

const bytes = (n, v = 1) => new Uint8Array(n).fill(v);

test('held output comes back whole and in order, and the hold is empty after', () => {
  const h = createHold();
  assert.equal(h.keep(bytes(3, 1)), true);
  assert.equal(h.keep(bytes(2, 2)), true);
  assert.equal(h.size, 5);
  assert.deepEqual(h.take().map((b) => [...b]), [[1, 1, 1], [2, 2]]);
  assert.equal(h.size, 0);
  assert.deepEqual(h.take(), []);
});

test('the hold says when it is full: up to the cap is fine, past it is not', () => {
  const h = createHold(10);
  assert.equal(h.keep(bytes(10)), true);
  assert.equal(h.keep(bytes(1)), false);
  assert.equal(h.take().length, 2, 'what went past the cap is still handed back, not lost');
  assert.equal(HOLD_MAX, 1024 * 1024);
});

test('the menu key changes only when the selection moves or a link appears', () => {
  const r = { x: 27.68, y: 172, w: 93.96, h: 14 };
  assert.equal(menuKey(r, false), menuKey({ ...r }, false));
  assert.equal(menuKey(r, false), menuKey({ ...r, x: 27.9 }, false), 'sub-pixel jitter is not a move');
  assert.notEqual(menuKey(r, false), menuKey({ ...r, y: 186 }, false));
  assert.notEqual(menuKey(r, false), menuKey({ ...r, w: 120 }, false));
  assert.notEqual(menuKey(r, false), menuKey(r, true));
});
