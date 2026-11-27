// Every native call the iOS app makes (host.call / host.post) must be granted in ios/nsh.json
// `capabilities.host` and handled by the Swift host (ios/host/Sources). nsh rejects an ungranted
// name with ERR_ACCESS_DENIED, and the app swallows those errors: `selection.menu` was missing, so
// the system selection menu never opened on the phone (I-009), and every `log.write` was dropped.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const ios = new URL('../ios/', import.meta.url).pathname;

function files(dir, ext) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p, ext);
    return ext.some((x) => e.name.endsWith(x)) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

const appFiles = [join(ios, 'App.tsx'), ...files(join(ios, 'src'), ['.ts', '.tsx'])];
const called = new Map(); // name → first file using it
for (const f of appFiles) {
  for (const [, name] of readFileSync(f, 'utf8').matchAll(/host\.(?:call|post)(?:<[^>]*>)?\(\s*["'`]([^"'`]+)["'`]/g)) {
    if (!called.has(name)) called.set(name, f.slice(ios.length));
  }
}
const grants = JSON.parse(readFileSync(join(ios, 'nsh.json'), 'utf8')).capabilities?.host ?? [];
const granted = (name) => grants.some((g) => (g.endsWith('.*') ? name.startsWith(g.slice(0, -1)) : g === name));
const handled = new Set(
  files(join(ios, 'host/Sources'), ['.swift']).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\.handle\("([^"]+)"/g)].map((m) => m[1])),
);

test('the app makes native calls (the scan finds them)', () => {
  assert.ok(called.has('selection.menu') && called.has('url.open'), [...called.keys()].join(', '));
});

test('every native call is granted in nsh.json capabilities.host', () => {
  const denied = [...called].filter(([name]) => !granted(name)).map(([name, f]) => `${name} (${f})`);
  assert.deepEqual(denied, []);
});

test('every native call has a Swift handler', () => {
  const missing = [...called].filter(([name]) => !handled.has(name)).map(([name, f]) => `${name} (${f})`);
  assert.deepEqual(missing, []);
});
