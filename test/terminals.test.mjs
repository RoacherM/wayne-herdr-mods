// What a phone sees of a terminal (host/terminals.js): display facts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { iconOf, programOf, project, readHerdrPrograms } from '../host/terminals.js';

test('a script run by an interpreter is named after the script', () => {
  assert.equal(programOf({ name: 'node', argv: ['node', '/opt/homebrew/bin/paco'] }), 'paco');
  assert.equal(programOf({ name: 'node', argv: ['node', '/opt/homebrew/bin/epi'] }), 'paco');
  // 2026-11-27: paco/epi showed as "cli" on the phone (its wrapper runs bun on ~/.paco/current/dist/cli.js).
  assert.equal(programOf({ name: 'bun', argv: ['/Users/me/.paco/runtime/bun/bin/bun', '/Users/me/.paco/current/dist/cli.js', '--approve'] }), 'paco');
  assert.equal(programOf({ name: 'bun', argv: ['/Users/me/.bun/bin/bun', '/Users/me/.epi/current/dist/cli.js', '--approve'] }), 'paco');
  assert.equal(project({ address: 't17', foreground: { name: 'bun', argv: ['/Users/me/.paco/runtime/bun/bin/bun', '/Users/me/.paco/current/dist/cli.js'] } }).icon, 'paco');
  assert.equal(project({ address: 't17', foreground: { name: 'bun', argv: ['/Users/me/.bun/bin/bun', '/Users/me/.epi/current/dist/cli.js'] } }).icon, 'paco');
  assert.equal(programOf({ name: 'python3', argv: ['python3', '-u', 'tools/agent.py', '--x'] }), 'agent');
  assert.equal(programOf({ name: 'bun', argv: ['bun', 'run', 'dev'] }), 'bun', 'a subcommand is not a script');
  assert.equal(programOf({ name: 'claude', argv: ['claude', '--dangerously-skip-permissions'] }), 'claude');
  assert.equal(programOf({ name: 'zsh', argv: ['/bin/zsh', '-l'] }), 'zsh');
  assert.equal(programOf(null), null);
});

test('the phone never gets argv', () => {
  const p = project({ address: 't1', foreground: { name: 'node', argv: ['node', '/x/paco', '--key', 'secret'], cwd: '/w' } });
  assert.equal(p.program, 'paco');
  assert.equal(p.icon, 'paco');
  assert.ok(!JSON.stringify(p).includes('secret'));
});

test('iconOf maps Herdr agent and program names to sidebar icon keys', () => {
  assert.equal(iconOf('claude-code', 'claude'), 'claude');
  assert.equal(iconOf('antigravity', 'zsh'), 'antigravity');
  assert.equal(iconOf(null, 'agy'), 'antigravity');
  assert.equal(iconOf('paco', 'bun'), 'paco');
  assert.equal(iconOf('epi', 'node'), 'paco');
  assert.equal(iconOf(null, 'zsh'), 'shell');
  assert.equal(iconOf(null, null), 'shell');
  assert.equal(iconOf(null, 'python3'), 'python');
});

// t25 on 2026-11-05: epi exited, zsh is back in front, the report still says app=epi.
test('an agent that exited leaves a shell, not its icon', () => {
  const gone = project({ address: 't25', foreground: { name: 'zsh', argv: ['/bin/zsh', '-l'] }, status: { app: 'epi', state: 'done' } });
  assert.equal(gone.app, null);
  assert.equal(gone.icon, 'shell');
  const live = project({ address: 't1k', foreground: { name: 'agy', argv: ['agy'] }, status: { app: 'antigravity', state: 'idle' } });
  assert.equal(live.icon, 'antigravity');
  // Legacy herdr-status still reports app=epi for already-running paco sessions.
  const paco = project({ address: 't13y', foreground: { name: 'bun', argv: ['/Users/me/.paco/runtime/bun/bin/bun', '/Users/me/.paco/current/dist/cli.js'] }, status: { app: 'epi', state: 'working' } });
  assert.equal(paco.app, 'paco');
  assert.equal(paco.program, 'paco');
  assert.equal(paco.icon, 'paco');
});

test('project turns done into idle once herdr.seen reaches turn', () => {
  const unseen = project({
    address: 't1',
    turn: 5,
    labels: { 'herdr.seen': '4' },
    status: { app: 'claude-code', state: 'done' },
  });
  assert.equal(unseen.state, 'done');

  const seen = project({
    address: 't1',
    turn: 5,
    labels: { 'herdr.seen': '5' },
    status: { app: 'claude-code', state: 'done' },
  });
  assert.equal(seen.state, 'idle');

  const noLabel = project({
    address: 't1',
    turn: 1,
    status: { app: 'claude-code', state: 'done' },
  });
  assert.equal(noLabel.state, 'done');

  const zeroTurnSeen = project({
    address: 't1',
    labels: { 'herdr.seen': '0' },
    status: { app: 'claude-code', state: 'done' },
  });
  assert.equal(zeroTurnSeen.state, 'idle');
});

// What Herdr.app shares (~/.config/herdr-app/shared.json): its agent table, cached by its new-menu.
// The phone shows what Herdr shows, for any agent Herdr knows now or later, with nothing to add by
// hand here. `wayne-herdr-mods.programs` is what our old my-tabs wrote per address until 2026-11-26;
// nothing updates it since, so it is left here only to prove it is ignored.
const shared = {
  'wayne-herdr-mods.programs': { t6: { key: 'shell', icon: 'icons/shell.svg', tint: true }, t25: { key: 'epi', icon: 'icons/epi.svg', tint: false } },
  'new-menu.agents': { '': [{ key: 'newbot', icon: 'icons/newbot.svg', tint: false, run: ['newbot-cli'] }, { key: 'kiro', icon: 'icons/kiro.svg', tint: false, run: ['kiro-cli'] }, { key: 'antigravity', icon: 'icons/antigravity.svg', tint: false, run: ['agy'] }] },
};

test("a terminal's icon is what runs in it now, not what the old my-tabs once wrote for its address", () => {
  const herdr = readHerdrPrograms(shared);
  // t6 was a shell when my-tabs last wrote; it runs Antigravity now (2026-11-27 iPhone screenshot: `>_` beside "antigravity").
  const p = project({ address: 't6', foreground: { name: 'agy', argv: ['agy'] }, status: { app: 'antigravity', state: 'done' } }, herdr);
  assert.equal(p.icon, 'antigravity');
  assert.equal(project({ address: 't25', foreground: { name: 'agy', argv: ['agy'] } }, herdr).icon, 'antigravity');
});

test('a shell in front wins over the agent that last reported', () => {
  const herdr = readHerdrPrograms(shared);
  assert.equal(project({ address: 't25', foreground: { name: 'zsh', argv: ['zsh'] }, status: { app: 'epi', state: 'done' } }, herdr).icon, 'shell');
});

test("without Herdr.app's answer, its agent table names a new agent's command", () => {
  const herdr = readHerdrPrograms(shared);
  assert.equal(iconOf(null, 'newbot-cli', herdr), 'newbot');
  assert.equal(project({ address: 't3', foreground: { name: 'newbot-cli', argv: ['newbot-cli'] } }, herdr).icon, 'newbot');
  assert.equal(herdr.byKey.newbot.tint, false);
});

test('a shared.json that cannot be read gives nothing, not an error', () => {
  for (const bad of [null, {}, { 'wayne-herdr-mods.programs': 'x', 'new-menu.agents': { '': 'y' } }]) {
    const herdr = readHerdrPrograms(bad);
    assert.deepEqual(herdr.byKey, {});
    assert.equal(project({ address: 't1', foreground: { name: 'claude', argv: ['claude'] } }, herdr).icon, 'claude');
  }
});
