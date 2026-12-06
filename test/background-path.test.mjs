import assert from 'node:assert/strict';
import test from 'node:test';
import { composePath, STANDARD_DIRS } from '../host/background-path.js';

const dirs = (path) => path.split(':');

test('the host PATH: what the shell said first, the standard dirs after it, no repeats', () => {
  const said = '/Users/me/.bun/bin:/opt/homebrew/bin:/usr/bin';
  const path = composePath(said);
  assert.deepEqual(dirs(path).slice(0, 3), ['/Users/me/.bun/bin', '/opt/homebrew/bin', '/usr/bin']);
  for (const dir of STANDARD_DIRS()) assert.ok(dirs(path).includes(dir), dir);
  assert.equal(new Set(dirs(path)).size, dirs(path).length, 'no repeated dir');
  assert.equal(dirs(path).filter((d) => d === '/usr/bin').length, 1);
});

test('the host PATH: no shell to ask still gets the standard dirs, and nothing empty', () => {
  const path = composePath(null);
  assert.deepEqual(dirs(path), STANDARD_DIRS());
  assert.ok(STANDARD_DIRS().every((d) => d.length > 0 && d.includes('/')));
  assert.ok(!dirs(composePath(':')).includes(''));
});
