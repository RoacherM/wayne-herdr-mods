// The real machine for the usage providers: HTTP, files, programs, the keychain, and the cache file.
// Tests pass their own io object with the same shape. DESIGN.md「用量（wayne-usage）」
import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** API keys a provider has no login file for live here: service wayne-herdr-mods.usage, account = key name. */
export const KEY_SERVICE = 'wayne-herdr-mods.usage';
/** Key name (what `usage key <name>` takes) → the provider it is for. */
export const KEYS = Object.freeze({ factory: 'factory', 'opencode-go': 'openCodeGo' });
/** `security` exit status for "no such item". Anything else (36 locked, 51 denied, 128 cancelled) is a failure. */
export const NO_SUCH_ITEM = 44;

/** The keychain item's text, or null when there is none. A locked or refusing keychain throws. */
export async function readKeychain(io, args) {
  let r;
  try { r = await io.run('/usr/bin/security', ['find-generic-password', ...args, '-w'], { timeoutMs: 10_000 }); }
  catch (error) { throw new Error(`Keychain did not answer (${error.killed ? 'timed out' : error.message})`); }
  if (r.code === NO_SUCH_ITEM) return null;
  if (r.code !== 0) throw new Error(`Keychain not readable now (security exit ${r.code})`);
  return r.stdout.replace(/\n$/, '');
}

/** { code, stdout, stderr }; rejects only when the program can't start (error.code 'ENOENT') or times out. */
function run(cmd, args, { timeoutMs = 30_000, cwd, env, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { timeout: timeoutMs, cwd, env: env ? { ...process.env, ...env } : process.env, maxBuffer: 4 << 20 },
      (error, stdout, stderr) => {
        if (error && (typeof error.code !== 'number' || error.killed)) { reject(error); return; }
        resolve({ code: error ? error.code : 0, stdout, stderr });
      });
    if (input != null) child.stdin.end(input);
  });
}

export function machineIo(dataDir) {
  return {
    home: homedir(),
    dataDir,
    tmpDir: tmpdir(),
    path: process.env.PATH ?? '/usr/bin:/bin',
    now: () => Date.now(),
    run,
    async http(url, { method = 'GET', headers, body, timeoutMs }) {
      const res = await fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      return { status: res.status, text: await res.text() };
    },
    async readFile(path) {
      try { return await readFile(path, 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    async writeFile(path, text, mode) {
      if ((await this.readFile(path)) === text) return;
      await mkdir(dirname(path), { recursive: true, mode: 0o700 }); // may create the data dir itself
      await writeFile(path, text);
      await chmod(path, mode);
    },
    async secret(name) {
      return (await readKeychain(this, ['-s', KEY_SERVICE, '-a', name]))?.trim() || null;
    },
  };
}

/** An API key: printable ASCII, no spaces (it goes to `security` as one line). */
export function checkKey(key) {
  const k = String(key ?? '').trim();
  if (!/^[\x21-\x7e]{8,512}$/.test(k)) throw new Error('That does not look like an API key');
  return k;
}

export async function saveKey(name, key) {
  // -w last with no value: security reads the password twice from stdin, so it never shows in `ps`.
  const r = await run('/usr/bin/security', ['add-generic-password', '-U', '-s', KEY_SERVICE, '-a', name, '-l', `wayne-herdr-mods usage: ${name}`, '-w'], { input: `${key}\n${key}\n` });
  if (r.code !== 0) throw new Error(`Keychain: ${r.stderr.trim() || `exit ${r.code}`}`);
}

export async function deleteKey(name) {
  const r = await run('/usr/bin/security', ['delete-generic-password', '-s', KEY_SERVICE, '-a', name]);
  return r.code === 0;
}

const cachePath = (dataDir) => join(dataDir, 'usage.json');

/** The cache, or an empty one when there is none yet or it can't be read (it is only a cache). */
export async function loadCache(dataDir) {
  let text;
  try { text = await readFile(cachePath(dataDir), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return { version: 1, accounts: {} }; throw error; }
  try {
    const cache = JSON.parse(text);
    if (cache?.version === 1 && cache.accounts && typeof cache.accounts === 'object') return cache;
  } catch { /* a torn or foreign file: start over below */ }
  return { version: 1, accounts: {} };
}

/** Drop one provider's cached reading (its key changed: the old figures are not this key's). */
export async function forgetAccount(dataDir, id) {
  const cache = await loadCache(dataDir);
  if (!cache.accounts[id]) return;
  delete cache.accounts[id];
  await saveCache(dataDir, cache);
}

/** Written whole and renamed into place, so a reader never sees half a file. 0600: plan names only, but ours. */
export async function saveCache(dataDir, cache) {
  const p = cachePath(dataDir);
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const tmp = `${p}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(cache)}\n`, { mode: 0o600 });
  await rename(tmp, p);
}
