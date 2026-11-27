// A stand-in Mac for UI work: a scratch herdr-core (HC_SESSION=relay-ui) with a few terminals in
// different states, a herdr-app layout doc, and the host service on the local relay.
//   npm run relay:dev   # in another shell
//   node dev/fake-desktop.mjs          # prints a pairing link; auto-approves the pairing
//   FAKE_SESSION=relay-ui-2 FAKE_NAME='Mac mini' node dev/fake-desktop.mjs   # a second Mac beside it
// Ctrl-C stops the scratch core. Herdr.app's own core is never touched.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openCore } from '../host/hc.js';
import { controlCall, startService } from '../host/service.js';
import { createState } from '../host/state.js';

const RELAY = process.env.RELAY ?? 'http://127.0.0.1:8799';
// REAL_VOICE=1 uses the key in the keychain (real recognition); otherwise a fake key just shows the mic.
if (!process.env.REAL_VOICE) process.env.WAYNE_HERDR_MODS_VOLC_KEY ??= 'fake-key-for-ui';
const SESSION = process.env.FAKE_SESSION ?? 'relay-ui';
const r = (s) => `printf '\\033]7501;${s}\\033\\\\'`;
const b64 = (s) => Buffer.from(s).toString('base64');

// A scratch core left from an earlier run still has its terminals (same names): start clean.
{ const old = await openCore({ session: SESSION }); await old.call('server.stop').catch(() => {}); old.close(); await new Promise((res) => setTimeout(res, 500)); }
const mac = await openCore({ session: SESSION });
const term = async (script, where, cwd = '/tmp') => (await mac.call('terminal.run', { argv: ['/bin/sh', '-c', script], cwd, labels: { where }, rm: true })).address;
// A process named `claude` (a copied system shell is killed by macOS; a tiny compiled one is not),
// so the list shows it as Claude Code.
const fakeBin = await mkdtemp(join(tmpdir(), 'herdr-relay-bin-'));
await writeFile(join(fakeBin, 'claude.c'), '#include <stdlib.h>\nint main(int c, char **v) { return c > 1 ? system(v[1]) : 0; }\n');
execFileSync('cc', ['-O1', '-o', join(fakeBin, 'claude'), join(fakeBin, 'claude.c')]);
execFileSync('cc', ['-O1', '-o', join(fakeBin, 'codex'), join(fakeBin, 'claude.c')]); // the same, named `codex`
execFileSync('cc', ['-O1', '-o', join(fakeBin, 'agy'), join(fakeBin, 'claude.c')]); // and `agy`: a shell in front means the agent exited
const asAgent = async (bin, script, where) => (await mac.call('terminal.run', { argv: [join(fakeBin, bin), script], cwd: '/tmp', labels: { where }, rm: true })).address;
const asClaude = (script, where) => asAgent('claude', script, where);
const shell = (await mac.call('terminal.run', { argv: ['/bin/zsh', '-f'], cwd: process.env.HOME, labels: { where: 'herdr-relay · shell' }, rm: true })).address;
const claude = await asClaude(`${r('state=working:app=claude')}; printf '\\033[1m● 正在修改 host/phones.js\\033[0m\\n'; sleep 1; printf '  ⎿ 已更新 3 处\\n\\n'; ${r(`state=blocked:kind=permission:app=claude:msg=${b64('要运行 npm test 吗？')}`)}; printf '\\033[?25l\\033[33m要运行 npm test 吗？\\033[0m\\n ❯ 1. 是\\n   2. 是，以后都允许\\n   3. 否\\n'; stty -echo; while read -r l; do echo "你选了 $l"; ${r('state=working:app=claude')}; sleep 2; ${r('state=done:app=claude')}; done`, 'herdr-relay · claude');
// Antigravity waiting for its plan to be approved: blocked, but its own input line takes the answer
// (the cursor is shown there). Typing must go straight in.
const agy = await asAgent('agy', `${r(`state=blocked:kind=permission:app=antigravity:msg=${b64('Approve plan')}`)}; printf '计划写好了。\\n          1 artifact · /artifact to review\\n> '; while read -r l; do printf '收到 %s\\n> ' "$l"; done`, 'plan · agy');
// Blocked with the cursor hidden, but it reads a line: only the bubble's tap lets typing in.
const stuck = await asAgent('agy', `${r(`state=blocked:kind=permission:app=antigravity:msg=${b64('Review')}`)}; printf '\\033[?25l要你看一下\\n'; while read -r l; do printf '收到 %s\\n' "$l"; done`, 'plan · stuck');
// Asks as Claude Code does (fake-menu.mjs): the key bar's ↑↓ and ⏎ answer it.
const asker = await asClaude(`${process.execPath} ${new URL('./fake-menu.mjs', import.meta.url).pathname}`, 'ask · claude');
const codex = (await mac.call('terminal.run', { argv: [join(fakeBin, 'codex'), `${r('state=working:app=codex')}; for i in $(seq 1 30); do echo "step $i: building…"; sleep 0.2; done; ${r(`state=done:app=codex:msg=${b64('测试全部通过')}`)}; sleep 100000`], cwd: '/tmp', labels: { where: 'site / 1' }, rm: true })).address;
const logs = await term(`while true; do date '+%H:%M:%S  GET /v1/health 200'; sleep 2; done`, 'site / 2');

const leaf = (t) => ({ content: { terminal: t } });
const doc = await mac.call('doc.get', { name: 'herdr-app' });
await mac.call('doc.set', { name: 'herdr-app', version: doc.version, value: { spaces: [
  { id: 's1', name: 'herdr-relay', folder: '~/Projects/sides/herdr-relay', tabs: [{ id: 'a', name: 'main', root: { children: [leaf(claude), leaf(shell)] } }] },
  // No name: Herdr.app shows it after where its terminals are now ("site"), not the folder it was made in.
  { id: 's2', name: '', folder: '~/Projects/old-site', tabs: [{ id: 'b', name: 'build', root: leaf(codex) }, { id: 'c', name: 'logs', root: leaf(logs) }, { id: 'd', name: 'plan', root: { children: [leaf(agy), leaf(stuck)] } }, { id: 'e', name: 'ask', root: leaf(asker) }] },
] } });
// A Mac window viewing the claude terminal at a desktop size.
for (const t of [claude, shell, codex, logs]) await mac.call('terminal.attach', { terminal: t, cols: 110, rows: 34 });

const dataDir = process.env.DATA_DIR ?? await mkdtemp(join(tmpdir(), 'herdr-relay-ui-'));
if (process.env.FAKE_NAME) { // the name the phone shows for this Mac (state.json customName)
  await createState({ dir: dataDir });
  const file = join(dataDir, 'state.json');
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), customName: process.env.FAKE_NAME }, null, 2));
}
const svc = await startService({ relayUrl: RELAY, dataDir, coreOptions: { session: SESSION }, log: (m) => console.error(m) });
for (;;) { const v = await controlCall(dataDir, 'status'); if (v.relay === 'online' && v.core === 'online') break; await new Promise((res) => setTimeout(res, 200)); }
const start = await controlCall(dataDir, 'pair.start');
console.log(`LINK ${start.pairing.offer.link}`);
(async () => { for (;;) { const v = await controlCall(dataDir, 'watch', { ms: 20_000 }); if (v.pairing.request) { await controlCall(dataDir, 'pair.decide', { allow: true }); console.log('PAIRED'); } } })();
const stop = async () => { await svc.stop(); await mac.call('server.stop').catch(() => {}); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
