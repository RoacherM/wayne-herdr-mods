// The iOS home inbox (ios/src/inbox.ts): the current Mac's terminals, grouped by what they need from
// you, and the line naming that Mac (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」).
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRelTime, inbox, macLine } from '../ios/src/inbox.ts';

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
    ['需要你', ['t1']],
    ['完成', ['t3']],
    ['工作中', ['t9']],
    ['空闲', ['t2']],
  ]);
});

test('within a group the newest change comes first', () => {
  assert.deepEqual(inbox(list([term('x', 'done', 50), term('y', 'done', 10)]), NOW)[0].rows.map((r) => r.term.address), ['y', 'x']);
});

test('a blocked row says what it waits for; a done row keeps what the agent said', () => {
  const rows = rowsOf(mac);
  assert.deepEqual(rows.find((r) => r.term.address === 't1').badge, { label: '等你确认', tone: 'warn' });
  assert.equal(rows.find((r) => r.term.address === 't3').note, '测试全部通过');
  assert.equal(rows.find((r) => r.term.address === 't3').time, '刚刚');
});

test('no terminals, no groups', () => {
  assert.deepEqual(inbox({ terminals: [], layout: [] }, NOW), []);
});

test('the line under the title names the Mac, and adds words only when something is wrong', () => {
  const line = (o) => macLine({ name: 'Mac mini', ...o });
  assert.deepEqual(line({ status: 'ready', core: 'online' }), { text: 'Mac mini', state: 'up' });
  assert.deepEqual(line({ status: 'ready' }), { text: 'Mac mini', state: 'up' });
  assert.deepEqual(line({ status: 'ready', core: 'offline' }), { text: 'Mac mini · herdr 未运行', state: 'down' });
  assert.deepEqual(line({ status: 'connecting' }), { text: 'Mac mini…', state: 'busy' });
  assert.deepEqual(line({ status: 'idle' }), { text: 'Mac mini…', state: 'busy' });
  assert.deepEqual(line({ status: 'offline' }), { text: 'Mac mini · 离线', state: 'down' });
  assert.deepEqual(line({ status: 'error', problem: '配对已失效' }), { text: '配对已失效', state: 'down' });
  assert.deepEqual(line({ status: 'error' }), { text: 'Mac mini · 连接出错', state: 'down' });
});

test('times read as just now, then minutes, hours, days; no time is blank', () => {
  const ago = (s) => formatRelTime(NOW - s * 1000, NOW);
  assert.deepEqual([ago(0), ago(59), ago(60), ago(3599), ago(3600), ago(86399), ago(86400), ago(3 * 86400)],
    ['刚刚', '刚刚', '1m', '59m', '1h', '23h', '1d', '3d']);
  assert.equal(formatRelTime(NOW + 5000, NOW), '刚刚');
  assert.equal(formatRelTime(undefined, NOW), '');
  assert.equal(formatRelTime(0, NOW), '');
  assert.equal(formatRelTime(1, NOW), `${Math.floor((NOW - 1) / 86_400_000)}d`);
});

test('badges and notes: an error says so, an unknown wait says 需要你, an idle terminal keeps no note', () => {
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
  assert.deepEqual(rows.e.badge, { label: '出错', tone: 'bad' });
  assert.equal(rows.e.note, 'boom');
  assert.deepEqual(rows.q.badge, { label: '在问你', tone: 'warn' });
  assert.deepEqual(rows.u.badge, { label: '需要你', tone: 'warn' });
  assert.deepEqual(rows.b.badge, { label: '需要你', tone: 'warn' });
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
