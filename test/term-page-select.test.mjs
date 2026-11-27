// The iOS terminal page (ios/build-term.mjs) must have no DOM-selectable element. The selection is
// xterm's and the menu is Swift's SelectionMenu; anything selectable lets the WebView's own
// long-press start a second selection with its Copy/Translate menu over ours. Before the fix only
// #host was user-select:none, so the drag handles in #sel-ui (drawn under the finger at 380 ms)
// were selectable and the WebView selected them (I-009, iOS 27.2 simulator, 2026-11-27).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const src = readFileSync(new URL('../ios/build-term.mjs', import.meta.url), 'utf8');
const open = src.indexOf('<style>${css}');
const css = src.slice(open + '<style>${css}'.length, src.indexOf('</style>', open)).replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => ({
  sels: sel.split(',').map((s) => s.trim()),
  decls: body.split(';').map((d) => d.split(':').map((s) => s.trim())).filter(([k]) => k),
}));

test('the page CSS is found', () => {
  assert.ok(rules.some((r) => r.sels.includes('#sel-ui')), 'no #sel-ui rule: the page template moved');
});

test('the page root turns DOM selection off for everything in it', () => {
  const root = rules.find((r) => r.sels.includes('body'));
  assert.ok(root, 'no body rule');
  const value = (k) => root.decls.find(([name]) => name === k)?.[1];
  assert.equal(value('-webkit-user-select'), 'none');
  assert.equal(value('user-select'), 'none');
});

test('no rule of the page turns selection back on', () => {
  const on = rules.flatMap((r) => r.decls
    .filter(([k, v]) => /^(-webkit-)?user-select$/.test(k) && !/^none(!important)?$/.test(v))
    .map(([k, v]) => `${r.sels.join(',')} { ${k}: ${v} }`));
  assert.deepEqual(on, []);
});

test("xterm's accessibility tree (user-select:text in xterm.css) is overridden", () => {
  const acc = rules.find((r) => r.sels.some((s) => s.endsWith('.xterm-accessibility-tree')));
  assert.ok(acc, 'no override for .xterm-accessibility-tree');
  assert.ok(acc.decls.some(([k, v]) => k === 'user-select' && v === 'none!important'));
});
