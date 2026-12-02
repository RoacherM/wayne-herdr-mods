/**
 * Coding agents by what they run as (DESIGN.md「agent 图标的映射」): one table, so a terminal's icon and
 * name follow the agent however it was started — a native binary (`claude`, named after its version
 * on disk), a script an interpreter runs (`bun ~/.paco/current/dist/cli.js`, `node …/@openai/codex/bin/
 * codex.js`), a binary named for its platform (`grok-macos-aarch64`), or a name it reports itself
 * (`claude-code`). Pure: the host (host/terminals.js) and the phones use it.
 *
 * Per agent: `key` — the icon key Herdr.app and the phones use (Herdr.app's own key where it has one);
 * `cmds` — executable names; `pkgs` — npm / PyPI packages its script runs from; `dirs` — the folder it
 * installs into (a dot folder in $HOME, or its folder under share/); `apps` — what it reports as `app`.
 * Sources of the commands and packages: each agent's install docs, and the ACP agent registry
 * (https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json, 2026-11-27).
 */
export const AGENTS = [
  { key: 'claude', name: 'Claude Code', cmds: ['claude'], pkgs: ['@anthropic-ai/claude-code'], dirs: ['claude'], apps: ['claude-code'] },
  { key: 'codex', name: 'Codex', cmds: ['codex'], pkgs: ['@openai/codex'], dirs: ['.codex'] },
  { key: 'gemini', name: 'Gemini CLI', cmds: ['gemini'], pkgs: ['@google/gemini-cli'], apps: ['gemini-cli'] },
  { key: 'qwen', name: 'Qwen Code', cmds: ['qwen'], pkgs: ['@qwen-code/qwen-code'], apps: ['qwen-code'] },
  { key: 'opencode', name: 'OpenCode', cmds: ['opencode'], pkgs: ['opencode-ai'], dirs: ['.opencode'] },
  { key: 'crush', name: 'Crush', cmds: ['crush'], pkgs: ['@charmland/crush'] },
  { key: 'amp', name: 'Amp', cmds: ['amp'], pkgs: ['@sourcegraph/amp'], dirs: ['.amp'] },
  { key: 'cursor', name: 'Cursor', cmds: ['cursor-agent'], dirs: ['cursor-agent'], apps: ['cursor-agent'] },
  { key: 'copilot', name: 'GitHub Copilot', cmds: ['copilot'], pkgs: ['@github/copilot'], apps: ['github-copilot'] },
  { key: 'kiro', name: 'Kiro', cmds: ['kiro-cli', 'kiro'], dirs: ['kirocli'], apps: ['kiro-cli'] },
  { key: 'kimi', name: 'Kimi', cmds: ['kimi', 'kimi-code'], pkgs: ['kimi-cli', '@moonshot-ai/kimi-code'], apps: ['kimi-code'] },
  { key: 'goose', name: 'goose', cmds: ['goose'] },
  { key: 'droid', name: 'Droid', cmds: ['droid'], pkgs: ['droid'], dirs: ['.factory'], apps: ['factory-droid'] },
  { key: 'devin', name: 'Devin', cmds: ['devin'] },
  { key: 'antigravity', name: 'Antigravity', cmds: ['agy', 'antigravity'] },
  { key: 'grok', name: 'Grok', cmds: ['grok'], pkgs: ['@xai-official/grok', '@vibe-kit/grok-cli'], dirs: ['.grok'], apps: ['grok-build'] },
  { key: 'pi', name: 'Pi', cmds: ['pi'], pkgs: ['@mariozechner/pi-coding-agent'] },
  { key: 'omp', name: 'oh-my-pi', cmds: ['omp'], dirs: ['.omp'] },
  { key: 'paco', name: 'Paco', cmds: ['paco', 'epi'], dirs: ['.paco', '.epi'] },
  { key: 'qoder', name: 'Qoder', cmds: ['qodercli', 'qoder'], pkgs: ['@qoder-ai/qodercli'] },
  { key: 'hermes', name: 'Hermes', cmds: ['hermes'] },
  { key: 'dim', name: 'Dim', cmds: ['dim', 'dimcode'], pkgs: ['dimcode'] },
  { key: 'cline', name: 'Cline', cmds: ['cline'], pkgs: ['cline'] },
  { key: 'kilo', name: 'Kilo Code', cmds: ['kilo', 'kilocode'], pkgs: ['@kilocode/cli'] },
  { key: 'auggie', name: 'Auggie', cmds: ['auggie'], pkgs: ['@augmentcode/auggie'] },
  { key: 'codebuddy', name: 'CodeBuddy', cmds: ['codebuddy', 'cbc'], pkgs: ['@tencent-ai/codebuddy-code'], apps: ['codebuddy-code'] },
  { key: 'vibe', name: 'Mistral Vibe', cmds: ['vibe', 'vibe-acp'], pkgs: ['mistral-vibe'], apps: ['mistral-vibe'] },
  { key: 'junie', name: 'Junie', cmds: ['junie'] },
  { key: 'openhands', name: 'OpenHands', cmds: ['openhands'], pkgs: ['openhands', 'openhands-ai'] },
  { key: 'trae', name: 'Trae Agent', cmds: ['trae', 'trae-cli', 'trae-agent'], pkgs: ['trae-agent'] },
  { key: 'minimax', name: 'MiniMax Code', cmds: ['minimax', 'minimax-code'], pkgs: ['@minimax-ai/code-acp'], apps: ['minimax-code'] },
  { key: 'glm', name: 'GLM', cmds: ['glm'], pkgs: ['glm-acp-agent'] },
  { key: 'poolside', name: 'Poolside', cmds: ['pool', 'poolside'] },
  { key: 'cortex', name: 'Cortex Code', cmds: ['cortex'], apps: ['cortex-code'] },
  { key: 'stakpak', name: 'Stakpak', cmds: ['stakpak'] },
  { key: 'vtcode', name: 'VT Code', cmds: ['vtcode'] },
  { key: 'autohand', name: 'Autohand', cmds: ['autohand'] },
  { key: 'deepagents', name: 'DeepAgents', cmds: ['deepagents'], pkgs: ['deepagents-cli', 'deepagents-acp'] },
  { key: 'fast-agent', name: 'fast-agent', cmds: ['fast-agent'], pkgs: ['fast-agent-mcp', 'fast-agent-acp'] },
  { key: 'dirac', name: 'Dirac', cmds: ['dirac', 'dirac-cli'], pkgs: ['dirac-cli'] },
  { key: 'kimchi', name: 'Kimchi', cmds: ['kimchi'] },
  { key: 'crow', name: 'crow-cli', cmds: ['crow-cli'] },
  { key: 'corust', name: 'Corust Agent', cmds: ['corust', 'corust-agent'] },
  { key: 'harn', name: 'Harn', cmds: ['harn'] },
  { key: 'sigit', name: 'siGit Code', cmds: ['sigit'], pkgs: ['@smbcloud/sigit'] },
  { key: 'minion', name: 'Minion Code', cmds: ['minion-code'], pkgs: ['minion-code'] },
  // No icon of their own anywhere we looked (LobeHub, the ACP registry): the agent icon, the right name.
  { key: 'aider', name: 'Aider', cmds: ['aider'], pkgs: ['aider-chat', 'aider-install'] },
  { key: 'continue', name: 'Continue', cmds: ['cn'], pkgs: ['@continuedev/cli'] },
  { key: 'iflow', name: 'iFlow CLI', cmds: ['iflow'], pkgs: ['@iflow-ai/iflow-cli'] },
  { key: 'plandex', name: 'Plandex', cmds: ['plandex', 'pdx'] },
  { key: 'codebuff', name: 'Codebuff', cmds: ['codebuff'], pkgs: ['codebuff'] },
  { key: 'gptme', name: 'gptme', cmds: ['gptme'], pkgs: ['gptme'] },
];

const byName = new Map();
for (const a of AGENTS) {
  for (const n of [a.key, ...(a.cmds ?? []), ...(a.apps ?? [])]) if (!byName.has(n)) byName.set(n, a.key);
}
const byPkg = new Map(AGENTS.flatMap((a) => (a.pkgs ?? []).map((p) => [p, a.key])));
const byDir = new Map(AGENTS.flatMap((a) => (a.dirs ?? []).map((d) => [d, a.key])));
const KEYS = new Set(AGENTS.map((a) => a.key));

/** The agent a name says (a command, a key, what it reports: `claude-code`), or null. */
export const agentKey = (raw) => (raw ? byName.get(String(raw).toLowerCase()) ?? null : null);
/** Whether `key` is a coding agent's. */
export const isAgent = (key) => KEYS.has(key);
/** The agent's name as a person says it (`Claude Code`), or null. */
export const agentName = (key) => AGENTS.find((a) => a.key === key)?.name ?? null;

const INTERPRETERS = /^(node|nodejs|python[0-9.]*|bun|deno|ruby|perl|php|uv|uvx)$/;
/** File names that say nothing: an entry point, not a program (`cli.js`, `index.js`). */
const GENERIC_FILE = /^(cli|index|main|run|start|entry|app|bin|launcher|wrapper|server|__main__)$/;
/** Folders that say nothing either, on the way up from such a file. */
const GENERIC_DIR = /^(dist|build|lib|libexec|bin|src|out|current|latest|versions?|app|package|contents|macos|resources|share|local|opt|usr|homebrew|cellar|site-packages|dist-packages|scripts|cli|\d[\d.]*)$/i;
const VERSION = /^v?\d+(\.\d+)+([-+.].*)?$/;
const PLATFORM = /-(macos|darwin|apple|linux|windows|win)(-(aarch64|arm64|x86_64|x64|amd64|universal))?$|-(aarch64|arm64|x86_64|x64|amd64)$/;

const base = (p) => String(p ?? '').split('/').filter(Boolean).pop() ?? '';
const stem = (f) => f.replace(/\.(m?js|cjs|ts|mts|py|rb|pl|php|exe)$/, '');

/** The npm package a path runs from: `…/node_modules/@scope/pkg/…` → `@scope/pkg`. */
function packageOf(path) {
  const parts = String(path).split('/');
  const i = parts.lastIndexOf('node_modules');
  if (i < 0 || i + 1 >= parts.length) return null;
  return parts[i + 1].startsWith('@') && parts[i + 2] ? `${parts[i + 1]}/${parts[i + 2]}` : parts[i + 1];
}

/** A path's own name: its file, or past an entry point and folders that say nothing, the folder it lives in. */
function nameOfPath(path) {
  const parts = String(path).split('/').filter(Boolean);
  const file = stem(parts.pop() ?? '');
  if (file && !GENERIC_FILE.test(file) && !VERSION.test(file)) return { name: file, agent: agentKey(file) };
  while (parts.length) {
    const dir = parts.pop();
    const k = byDir.get(dir) ?? agentKey(dir.replace(/^\./, ''));
    if (k) return { name: k, agent: k };
    if (!GENERIC_DIR.test(dir)) return { name: dir.replace(/^\./, ''), agent: null };
  }
  return { name: file || null, agent: null };
}

/**
 * What runs in front, as a person would name it: a coding agent's key when it is one, else the
 * program's name (a script an interpreter runs is named after the script). Only this name goes to the
 * phone, never argv.
 */
export function programOf(fg) {
  if (!fg?.name) return null;
  const argv = fg.argv ?? [];
  const exe = String(fg.name);
  if (INTERPRETERS.test(exe)) {
    const script = argv.slice(1).find((a) => !a.startsWith('-'));
    if (!script || !/[/.]/.test(script)) return exe; // `bun run dev`: no script file
    const pkg = packageOf(script);
    if (pkg && byPkg.has(pkg)) return byPkg.get(pkg);
    const own = nameOfPath(script);
    if (own.agent) return own.agent;
    if (pkg && !GENERIC_FILE.test(stem(base(script)))) return own.name ?? exe;
    return (pkg ? base(pkg) : own.name) || exe;
  }
  // A binary: as it was called (`claude`), as it is named (`grok-macos-aarch64` → grok), or by where it lives
  // (`~/.local/share/claude/versions/2.1.332`).
  const called = base(argv[0]);
  for (const n of [called, exe, exe.replace(PLATFORM, ''), called.replace(PLATFORM, '')]) {
    const k = agentKey(n);
    if (k) return k;
  }
  if (VERSION.test(exe) || VERSION.test(called)) {
    const own = nameOfPath(argv[0] ?? '');
    if (own.agent || own.name) return own.agent ?? own.name;
  }
  return exe.replace(PLATFORM, '') || exe;
}
