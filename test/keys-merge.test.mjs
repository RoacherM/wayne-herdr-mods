// install adds our herdr-app/keys.json bindings to the user's keys.json (DESIGN.md「Needs You 浮层」):
// never a key they already bound, never a file that isn't there or isn't JSON.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mergeKeys, syncHerdrDir } from '../host/herdr-files.js';

const here = dirname(fileURLToPath(import.meta.url));
const OURS = JSON.parse(readFileSync(join(here, '../herdr-app/keys.json'), 'utf8'));

test('our hotkey opens the Needs You overlay', () => {
  assert.equal(OURS.global['cmd-shift-b'], 'mod.open:wayne-needs');
});

test('adds our binding and keeps every other key and section', () => {
  const current = { global: { 'cmd-q': 'app.quit' }, terminal: { 'cmd-c': 'terminal.copy' } };
  const out = JSON.parse(mergeKeys(JSON.stringify(current), OURS));
  assert.equal(out.global['cmd-q'], 'app.quit');
  assert.equal(out.global['cmd-shift-b'], 'mod.open:wayne-needs');
  assert.deepEqual(out.terminal, current.terminal);
});

test('a key the user already bound stays theirs', () => {
  const current = JSON.stringify({ global: { 'cmd-shift-b': 'layout.toggle:sidebar' } });
  assert.equal(mergeKeys(current, OURS), null);
});

test('no keys.json or invalid JSON: nothing is written', () => {
  assert.equal(mergeKeys(null, OURS), null);
  assert.equal(mergeKeys('{ nope', OURS), null);
  const dir = mkdtempSync(join(tmpdir(), 'keys-merge-'));
  try {
    syncHerdrDir(dir, { 'keys.json': JSON.stringify(OURS) });
    assert.equal(existsSync(join(dir, 'keys.json')), false);
    writeFileSync(join(dir, 'keys.json'), JSON.stringify({ global: { 'cmd-q': 'app.quit' } }));
    syncHerdrDir(dir, { 'keys.json': JSON.stringify(OURS) });
    syncHerdrDir(dir, { 'keys.json': JSON.stringify(OURS) });
    const out = JSON.parse(readFileSync(join(dir, 'keys.json'), 'utf8'));
    assert.deepEqual(out.global, { 'cmd-q': 'app.quit', 'cmd-shift-b': 'mod.open:wayne-needs' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
