// A terminal's agent by what it runs as (shared/agents.js, DESIGN.md「agent 图标的映射」). The command
// lines are what herdr-core reported on this Mac (2026-11-27) or what each agent's install gives.
import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENTS, agentKey, isAgent, programOf } from '../shared/agents.js';

const fg = (name, ...argv) => ({ name, argv });

test('a script an interpreter runs from an entry point is named after where it lives, not "cli"', () => {
  // paco (formerly epi): a shell wrapper that execs bun on ~/.paco/current/dist/cli.js (seen as "cli" before).
  assert.equal(programOf(fg('bun', '/Users/me/.paco/runtime/bun/bin/bun', '/Users/me/.paco/current/dist/cli.js', '--approve')), 'paco');
  assert.equal(programOf(fg('bun', '/Users/me/.bun/bin/bun', '/Users/me/.epi/current/dist/cli.js', '--approve')), 'paco');
  assert.equal(programOf(fg('node', 'node', '/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js')), 'claude');
  assert.equal(programOf(fg('node', 'node', '/opt/homebrew/lib/node_modules/@google/gemini-cli/dist/index.js')), 'gemini');
  assert.equal(programOf(fg('node', 'node', '/opt/homebrew/lib/node_modules/@qwen-code/qwen-code/cli.js')), 'qwen');
  assert.equal(programOf(fg('node', 'node', '/opt/homebrew/lib/node_modules/@sourcegraph/amp/dist/main.js')), 'amp');
});

test('a script named after its program keeps that name', () => {
  assert.equal(programOf(fg('node', 'node', '/opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js')), 'codex');
  assert.equal(programOf(fg('node', 'node', '/opt/homebrew/bin/paco')), 'paco');
  assert.equal(programOf(fg('node', 'node', '/opt/homebrew/bin/epi')), 'paco');
  assert.equal(programOf(fg('python3', 'python3', '-u', 'tools/agent.py', '--x')), 'agent');
  assert.equal(programOf(fg('python3.12', '/Users/me/.local/share/uv/tools/aider-chat/bin/python', '/Users/me/.local/bin/aider')), 'aider');
  assert.equal(programOf(fg('node', 'node', '/repo/node_modules/vite/bin/vite.js')), 'vite');
  assert.equal(programOf(fg('node', 'node', '/repo/node_modules/some-tool/dist/index.js')), 'some-tool');
  assert.equal(programOf(fg('bun', 'bun', 'run', 'dev')), 'bun', 'a subcommand is not a script');
});

test('a binary is named as it was called, as it is named without its platform, or by its folder', () => {
  assert.equal(programOf(fg('claude', 'claude', '--dangerously-skip-permissions')), 'claude');
  // The native Claude Code binary is a file named after its version.
  assert.equal(programOf(fg('2.1.332', '/Users/me/.local/share/claude/versions/2.1.332')), 'claude');
  assert.equal(programOf(fg('2.1.332', 'claude')), 'claude');
  // ~/.grok/bin/{grok,agent} both link to grok-macos-aarch64.
  assert.equal(programOf(fg('grok-macos-aarch64', 'agent')), 'grok');
  assert.equal(programOf(fg('grok-macos-aarch64', 'grok')), 'grok');
  assert.equal(programOf(fg('agy', 'agy', '--model', 'gemini-4-carbon-high')), 'antigravity');
  assert.equal(programOf(fg('kiro-cli', 'kiro-cli')), 'kiro');
  assert.equal(programOf(fg('zsh', '/bin/zsh', '-l')), 'zsh');
  assert.equal(programOf(fg('vim', 'vim', 'x')), 'vim');
  assert.equal(programOf(null), null);
});

test('what agents report and their commands name the same key', () => {
  for (const [raw, key] of [['claude-code', 'claude'], ['qwen-code', 'qwen'], ['gemini-cli', 'gemini'], ['cursor-agent', 'cursor'],
    ['github-copilot', 'copilot'], ['grok-build', 'grok'], ['factory-droid', 'droid'], ['kimi-code', 'kimi'], ['agy', 'antigravity'],
    ['qodercli', 'qoder'], ['Claude-Code', 'claude'], ['paco', 'paco'], ['epi', 'paco']]) assert.equal(agentKey(raw), key, raw);
  assert.equal(agentKey('node'), null);
  assert.equal(agentKey(''), null);
  assert.equal(isAgent('paco'), true);
  assert.equal(isAgent('vim'), false);
});

test('one entry per key, and no command or package claimed by two agents', () => {
  const seen = new Map();
  for (const a of AGENTS) {
    assert.ok(!seen.has(`key:${a.key}`), `key ${a.key} twice`);
    seen.set(`key:${a.key}`, a.key);
    for (const n of [...(a.cmds ?? []), ...(a.apps ?? [])]) {
      const prev = seen.get(`name:${n}`);
      assert.ok(!prev || prev === a.key, `${n}: ${prev} and ${a.key}`);
      seen.set(`name:${n}`, a.key);
    }
    for (const p of a.pkgs ?? []) {
      const prev = seen.get(`pkg:${p}`);
      assert.ok(!prev || prev === a.key, `${p}: ${prev} and ${a.key}`);
      seen.set(`pkg:${p}`, a.key);
    }
  }
});
