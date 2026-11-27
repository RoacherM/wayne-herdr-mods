// The iOS home (ios/src/inbox.ts): the chosen Mac's terminals, grouped by what they need from you, and
// what each Mac card says (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」).
import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyText, formatRelTime, inbox, macIcon, needsCount, shortName } from '../ios/src/inbox.ts';

const NOW = 1_800_000_000_000;
const term = (address, state, ago, extra = {}) => ({ address, state, statusMs: NOW - ago * 1000, cwd: '/Users/me/proj', ...extra });
const list = (terminals) => ({ core: 'online', terminals, layout: [{ id: 's1', name: 'proj', tabs: [{ id: 'a', terminals: terminals.map((t) => t.address) }] }] });

const mac = list([
  term('t1', 'blocked', 5, { kind: 'permission' }),
  term('t2', 'idle', 60),
  term('t3', 'done', 2, { msg: '测试全部通过' }),
  term('t9', 'working', 30),
]);
const rowsOf = (l) => inbox(l, NOW).flatMap((g) => g.rows);

test('terminals land in groups, in the order they need you', () => {
  assert.deepEqual(inbox(mac, NOW).map((g) => [g.title, g.rows.map((r) => r.term.address)]), [
    ['Needs you', ['t1']],
    ['Done', ['t3']],
    ['Working', ['t9']],
    ['Idle', ['t2']],
  ]);
});

test('within a group the newest change comes first', () => {
  assert.deepEqual(inbox(list([term('x', 'done', 50), term('y', 'done', 10)]), NOW)[0].rows.map((r) => r.term.address), ['y', 'x']);
});

test('a blocked row says what it waits for; a done row keeps what the agent said', () => {
  const rows = rowsOf(mac);
  assert.deepEqual(rows.find((r) => r.term.address === 't1').badge, { label: 'Needs approval', tone: 'warn' });
  assert.equal(rows.find((r) => r.term.address === 't3').note, '测试全部通过');
  assert.equal(rows.find((r) => r.term.address === 't3').time, 'now');
});

test('no terminals, no groups', () => {
  assert.deepEqual(inbox({ terminals: [], layout: [] }, NOW), []);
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

test('a terminal with no status time sorts last in its group', () => {
  const l = list([
    { address: 'old', state: 'idle', cwd: '/Users/me/proj' },
    term('new', 'idle', 9_000_000),
  ]);
  assert.deepEqual(inbox(l, NOW)[0].rows.map((r) => r.term.address), ['new', 'old']);
  const both = list([{ address: 'x', state: 'idle' }, { address: 'y', state: 'idle', statusMs: 1 }]);
  assert.deepEqual(inbox(both, NOW)[0].rows.map((r) => r.term.address), ['y', 'x']);
});

test('a row is titled by its workspace, with the folder when it differs; a workspace without a name borrows one', () => {
  const sp = (id, extra, addrs) => ({ id, tabs: [{ id: `${id}t`, terminals: addrs }], ...extra });
  const l = {
      core: 'online',
      terminals: [
        term('a', 'idle', 1, { cwd: '/Users/me/proj' }),
        term('b', 'idle', 2, { cwd: '/Users/me/proj/sub' }),
        term('c', 'idle', 3, { cwd: '/Users/me/site', where: 'site / 2' }),
        term('d', 'idle', 4, { cwd: '/Users/me/jobs' }),
        term('e', 'idle', 5, { cwd: '/Users/me/loose' }),
      ],
      layout: [sp('s1', { name: 'proj' }, ['a', 'b']), sp('s2', {}, ['closed', 'c']), sp('s3', { folder: '~/Projects/jobs/' }, ['d'])],
  };
  const title = Object.fromEntries(inbox(l, NOW)[0].rows.map((r) => [r.term.address, r.title]));
  assert.deepEqual(title, { a: 'proj', b: 'proj · sub', c: 'site', d: 'jobs', e: 'loose' });
});
