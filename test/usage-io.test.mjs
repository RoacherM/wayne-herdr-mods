// host/usage/io.js on the real machine: temp folders, child processes and a local HTTP server.
// The keychain (secret / saveKey / deleteKey) is never touched here.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkKey, forgetAccount, loadCache, machineIo, readKeychain, saveCache } from '../host/usage/io.js';
import { usageStore } from '../host/usage/store.js';

const fresh = () => mkdtemp(join(tmpdir(), 'usage-io-'));

test('loadCache: none yet, torn or foreign is an empty cache; a good one comes back', async () => {
  const dir = await fresh();
  assert.deepEqual(await loadCache(dir), { version: 1, accounts: {} });
  await writeFile(join(dir, 'usage.json'), '{"version":1,"acc');
  assert.deepEqual(await loadCache(dir), { version: 1, accounts: {} });
  await writeFile(join(dir, 'usage.json'), 'null');
  assert.deepEqual(await loadCache(dir), { version: 1, accounts: {} });
  await writeFile(join(dir, 'usage.json'), '{"version":2,"accounts":{}}');
  assert.deepEqual(await loadCache(dir), { version: 1, accounts: {} });
  const good = { version: 1, accounts: { codex: { observedAt: 1, askedAt: 1, windows: [] } } };
  await saveCache(dir, good);
  assert.deepEqual(await loadCache(dir), good);
});

test('loadCache: a cache path it cannot read is an error, not an empty cache', async () => {
  const dir = await fresh();
  await saveCache(join(dir, 'usage.json'), { version: 1, accounts: {} }); // usage.json is now a folder
  await assert.rejects(loadCache(dir), { code: 'EISDIR' });
});

test('saveCache: 0600, no temp file left behind', async () => {
  const dir = join(await fresh(), 'data');
  await saveCache(dir, { version: 1, accounts: {} });
  assert.equal((await stat(join(dir, 'usage.json'))).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(dir), ['usage.json']);
});

test('machineIo.readFile: null for a missing file, the error for anything else', async () => {
  const dir = await fresh();
  const io = machineIo(dir);
  assert.equal(await io.readFile(join(dir, 'nope')), null);
  await assert.rejects(io.readFile(dir), { code: 'EISDIR' });
});

test('machineIo.writeFile: creates folders owner-only (it may make the data dir), sets the mode, leaves an unchanged file alone', async () => {
  const dir = await fresh();
  const io = machineIo(dir);
  const p = join(dir, 'data', 'usage-bin', 'open');
  await io.writeFile(p, '#!/bin/sh\n', 0o755);
  assert.equal((await stat(p)).mode & 0o777, 0o755);
  assert.equal((await stat(join(dir, 'data'))).mode & 0o777, 0o700);
  const before = (await stat(p)).mtimeMs;
  await io.writeFile(p, '#!/bin/sh\n', 0o755);
  assert.equal((await stat(p)).mtimeMs, before);
  assert.equal(await readFile(p, 'utf8'), '#!/bin/sh\n');
});

test('machineIo.run: exit codes resolve, stdin goes in, env adds to the real one; a missing program or a timeout rejects', async () => {
  const io = machineIo(await fresh());
  assert.deepEqual(await io.run('/bin/sh', ['-c', 'printf "$X:"; cat; exit 3'], { input: 'in', env: { X: 'x' } }), { code: 3, stdout: 'x:in', stderr: '' });
  assert.deepEqual(await io.run('/bin/sh', ['-c', 'echo $HOME']), { code: 0, stdout: `${process.env.HOME}\n`, stderr: '' });
  await assert.rejects(io.run('/no/such/program', []), { code: 'ENOENT' });
  await assert.rejects(io.run('/bin/sleep', ['5'], { timeoutMs: 100 }), (e) => e.killed === true);
});

test('machineIo.http: status and text; a redirect is not followed (a token never goes to another host)', async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.headers.authorization);
    if (req.url === '/move') { res.writeHead(302, { Location: 'http://127.0.0.1:1/steal' }); res.end(); return; }
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end(`{"method":"${req.method}"}`);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const io = machineIo(await fresh());
    assert.deepEqual(await io.http(`${base}/x`, { method: 'POST', headers: { Authorization: 'Bearer t' }, body: '{}', timeoutMs: 2000 }), { status: 201, text: '{"method":"POST"}' });
    assert.equal((await io.http(`${base}/move`, { headers: { Authorization: 'Bearer t' }, timeoutMs: 2000 })).status, 302);
    assert.deepEqual(seen, ['Bearer t', 'Bearer t']);
  } finally {
    server.close();
  }
});

test('readKeychain: 44 is no item (null); any other exit or no answer throws; the text loses its newline', async () => {
  const io = (answer) => ({ run: async (cmd, args) => { assert.deepEqual([cmd, args], ['/usr/bin/security', ['find-generic-password', '-s', 'svc', '-w']]); return answer(); } });
  assert.equal(await readKeychain(io(() => ({ code: 44, stdout: '', stderr: '' })), ['-s', 'svc']), null);
  assert.equal(await readKeychain(io(() => ({ code: 0, stdout: 'k-1\n', stderr: '' })), ['-s', 'svc']), 'k-1');
  await assert.rejects(readKeychain(io(() => ({ code: 36, stdout: '', stderr: '' })), ['-s', 'svc']), /security exit 36/);
  await assert.rejects(readKeychain(io(() => { throw Object.assign(new Error('x'), { killed: true }); }), ['-s', 'svc']), /did not answer \(timed out\)/);
});

test('forgetAccount drops one provider and leaves the rest; nothing cached is fine', async () => {
  const dir = await fresh();
  await forgetAccount(dir, 'factory');
  assert.deepEqual(await readdir(dir), []);
  await saveCache(dir, { version: 1, accounts: { factory: { askedAt: 1 }, codex: { askedAt: 2 } } });
  await forgetAccount(dir, 'factory');
  assert.deepEqual(await loadCache(dir), { version: 1, accounts: { codex: { askedAt: 2 } } });
});

test('checkKey: trims; refuses short keys, spaces and control characters', () => {
  assert.equal(checkKey('  fk-12345678\n'), 'fk-12345678');
  for (const bad of ['', 'short', 'has space inside', 'tab\there123', null]) assert.throws(() => checkKey(bad));
});

test('usageStore: cached never asks; callers during a pass share it; the next pass asks again once due', async () => {
  const dir = await fresh();
  let now = 1_800_000_000_000, asked = 0, release;
  const gate = new Promise((r) => { release = r; });
  const io = { ...machineIo(dir), now: () => now };
  const window = { id: 'w', kind: 'weekly', scope: null, used: 0.4, seconds: 604_800, reportsLength: true, resetsAt: now + 86_400_000, exhausted: false };
  const slow = { id: 'codex', label: 'Codex', read: async () => { asked++; await gate; return { plan: 'Pro', credit: null, windows: [window] }; } };
  const store = usageStore(dir, io, [slow]);
  assert.deepEqual((await store.cached()).accounts, []);
  const a = store.read(), b = store.read();
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(asked, 1);
  assert.equal(ra, rb);
  assert.equal(ra.accounts[0].windows[0].percent, 40);
  assert.equal((await store.cached()).accounts[0].plan, 'Pro');
  await store.read();
  assert.equal(asked, 1); // inside REFRESH_MS: the saved answer
  now += 60_000;
  await store.read();
  assert.equal(asked, 2);
});
