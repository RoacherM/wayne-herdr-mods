// The iOS home (ios/src/inbox.ts): the chosen Mac's terminals under its workspaces, in the Mac's own order,
// and what each Mac card says (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」).
import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyText, formatRelTime, macIcon, needsCount, shortName, workspaces } from '../ios/src/inbox.ts';

const NOW = 1_800_000_000_000;
const term = (address, state, ago, extra = {}) => ({ address, state, statusMs: NOW - ago * 1000, cwd: '/Users/me/proj', ...extra });
const list = (terminals) => ({ core: 'online', terminals, layout: [{ id: 's1', name: 'proj', tabs: [{ id: 'a', terminals: terminals.map((t) => t.address) }] }] });
const sp = (id, extra, ...tabs) => ({ id, ...extra, tabs: tabs.map((terminals, i) => ({ id: `${id}-${i}`, terminals })) });

const mac = list([
  term('t1', 'blocked', 5, { kind: 'permission' }),
  term('t2', 'idle', 60),
  term('t3', 'done', 2, { msg: '测试全部通过' }),
  term('t9', 'working', 30),
]);
const rowsOf = (l) => workspaces(l, NOW).flatMap((g) => g.rows);

test('terminals sit under their workspace, workspaces and terminals in the Mac\'s order', () => {
  const l = {
    terminals: ['t1', 't2', 't3', 't9'].map((a, i) => term(a, ['blocked', 'idle', 'done', 'working'][i], i)),
    layout: [sp('s2', { name: 'site' }, ['t9']), sp('s1', { name: 'proj' }, ['t2', 't1'], ['t3'])],
  };
  assert.deepEqual(workspaces(l, NOW).map((g) => [g.id, g.title, g.rows.map((r) => r.term.address)]), [
    ['s2', 'site', ['t9']],
    ['s1', 'proj', ['t2', 't1', 't3']],
  ]);
  assert.equal(workspaces(l, NOW)[1].space, l.layout[1]);
});

test('a workspace with no live terminal is left out; terminals the layout does not place go last, under Other', () => {
  const l = {
    terminals: [term('a', 'idle', 1), term('loose', 'working', 2)],
    layout: [sp('s1', { name: 'gone' }, ['closed']), sp('s2', { name: 'proj' }, ['a'])],
  };
  assert.deepEqual(workspaces(l, NOW).map((g) => [g.id, g.title, g.space ? g.space.id : null, g.rows.map((r) => r.term.address)]), [
    ['s2', 'proj', 's2', ['a']],
    ['other', 'Other', null, ['loose']],
  ]);
});

test('a blocked row says what it waits for; a done row keeps what the agent said', () => {
  const rows = rowsOf(mac);
  assert.deepEqual(rows.find((r) => r.term.address === 't1').badge, { label: 'Needs approval', tone: 'warn' });
  assert.equal(rows.find((r) => r.term.address === 't3').note, '测试全部通过');
  assert.equal(rows.find((r) => r.term.address === 't3').time, 'now');
});

test('no terminals, no groups', () => {
  assert.deepEqual(workspaces({ terminals: [], layout: [] }, NOW), []);
  assert.deepEqual(workspaces({ terminals: [], layout: [sp('s1', { name: 'proj' }, [])] }, NOW), []);
});

test('a Mac card shows the name without its owner, and the right picture', () => {
  assert.equal(shortName('ByronWayne的 MacBook Pro'), 'MacBook Pro');
  assert.equal(shortName('ByronWayne的MacBook Pro'), 'MacBook Pro');
  assert.equal(shortName('ByronWayne’s Mac mini'), 'Mac mini');
  assert.equal(shortName("Wayne's iMac"), 'iMac');
  assert.equal(shortName('Mac mini'), 'Mac mini');
  assert.equal(shortName("Wayne's"), "Wayne's");
  assert.equal(macIcon('ByronWayne的 MacBook Pro'), 'laptop');
  assert.equal(macIcon('ByronWayne’s Mac mini'), 'desktop');
});

test('a Mac card counts the sessions that need you: blocked and errors', () => {
  assert.equal(needsCount(mac), 1);
  assert.equal(needsCount(list([term('a', 'blocked', 1), term('b', 'error', 2), term('c', 'done', 3)])), 2);
  assert.equal(needsCount(undefined), 0);
});

test('an empty list says why', () => {
  assert.equal(emptyText({ status: 'ready', core: 'online' }), 'No terminals');
  assert.equal(emptyText({ status: 'ready' }), 'No terminals');
  assert.equal(emptyText({ status: 'ready', core: 'offline' }), "herdr isn't running");
  assert.equal(emptyText({ status: 'offline' }), 'Offline');
  assert.equal(emptyText({ status: 'error', problem: '配对已失效' }), '配对已失效');
  assert.equal(emptyText({ status: 'error' }), "Can't connect");
  assert.equal(emptyText({ status: 'connecting' }), 'Connecting…');
});

test('times read as just now, then minutes, hours, days; no time is blank', () => {
  const ago = (s) => formatRelTime(NOW - s * 1000, NOW);
  assert.deepEqual([ago(0), ago(59), ago(60), ago(3599), ago(3600), ago(86399), ago(86400), ago(3 * 86400)],
    ['now', 'now', '1m', '59m', '1h', '23h', '1d', '3d']);
  assert.equal(formatRelTime(NOW + 5000, NOW), 'now');
  assert.equal(formatRelTime(undefined, NOW), '');
  assert.equal(formatRelTime(0, NOW), '');
  assert.equal(formatRelTime(1, NOW), `${Math.floor((NOW - 1) / 86_400_000)}d`);
});

test('badges and notes: an error says so, an unknown wait says Needs you, an idle terminal keeps no note', () => {
  const l = list([
    term('e', 'error', 1, { msg: 'boom' }),
    term('q', 'blocked', 2, { kind: 'question' }),
    term('u', 'blocked', 3, { kind: 'mystery' }),
    term('b', 'blocked', 4),
    term('i', 'idle', 5, { msg: 'old words' }),
    term('w', 'working', 6, { msg: 'building', app: 'claude', program: 'node' }),
    term('p', 'working', 7, { program: 'node' }),
    term('s', 'working', 8),
  ]);
  const rows = Object.fromEntries(rowsOf(l).map((r) => [r.term.address, r]));
  assert.deepEqual(rows.e.badge, { label: 'Error', tone: 'bad' });
  assert.equal(rows.e.note, 'boom');
  assert.deepEqual(rows.q.badge, { label: 'Has a question', tone: 'warn' });
  assert.deepEqual(rows.u.badge, { label: 'Needs you', tone: 'warn' });
  assert.deepEqual(rows.b.badge, { label: 'Needs you', tone: 'warn' });
  assert.equal(rows.i.badge, null);
  assert.equal(rows.i.note, '');
  assert.equal(rows.w.note, 'building');
  assert.deepEqual([rows.w.where, rows.p.where, rows.s.where], ['claude', 'node', 'shell']);
});

test('a row is titled by its program, with the folder when it is not the workspace\'s; a workspace without a name borrows one', () => {
  const l = {
    core: 'online',
    terminals: [
      term('a', 'idle', 1, { cwd: '/Users/me/proj', app: 'claude' }),
      term('b', 'idle', 2, { cwd: '/Users/me/proj/sub', program: 'zsh' }),
      term('c', 'idle', 3, { cwd: '/Users/me/site', where: 'site / 2' }),
      term('d', 'idle', 4, { cwd: '/Users/me/jobs', program: 'node' }),
      term('e', 'idle', 5, { cwd: '/Users/me/loose' }),
      term('f', 'idle', 6, { cwd: null }),
    ],
    layout: [sp('s1', { name: 'proj' }, ['a', 'b']), sp('s2', {}, ['closed', 'c']), sp('s3', { folder: '~/Projects/jobs/' }, ['d'])],
  };
  const groups = workspaces(l, NOW);
  assert.deepEqual(groups.map((g) => g.title), ['proj', 'site', 'jobs', 'Other']);
  const title = Object.fromEntries(groups.flatMap((g) => g.rows).map((r) => [r.term.address, r.title]));
  assert.deepEqual(title, { a: 'claude', b: 'zsh · sub', c: 'shell', d: 'node', e: 'shell · loose', f: 'shell' });
});
