// The iOS home inbox (ios/src/inbox.ts): every paired Mac's terminals in one list, grouped by what
// they need from you (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」).
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRelTime, inbox } from '../ios/src/inbox.ts';

const NOW = 1_800_000_000_000;
const term = (address, state, ago, extra = {}) => ({ address, state, statusMs: NOW - ago * 1000, cwd: '/Users/me/proj', ...extra });
const list = (terminals) => ({ core: 'online', terminals, layout: [{ id: 's1', name: 'proj', tabs: [{ id: 'a', terminals: terminals.map((t) => t.address) }] }] });

const pro = { id: 'pro', name: 'MacBook Pro', status: 'ready', list: list([term('t1', 'blocked', 5, { kind: 'permission' }), term('t2', 'idle', 60)]) };
const mini = { id: 'mini', name: 'Mac mini', status: 'ready', list: list([term('t1', 'done', 2, { msg: '测试全部通过' }), term('t9', 'working', 30)]) };

test('terminals of every Mac land in one set of groups, in the order they need you', () => {
  const { groups, down } = inbox([pro, mini], NOW);
  assert.deepEqual(groups.map((g) => [g.title, g.rows.map((r) => `${r.mac}/${r.term.address}`)]), [
    ['需要你', ['MacBook Pro/t1']],
    ['完成', ['Mac mini/t1']],
    ['工作中', ['Mac mini/t9']],
    ['空闲', ['MacBook Pro/t2']],
  ]);
  assert.deepEqual(down, []);
});

test('the same address on two Macs stays two rows with their own keys', () => {
  const keys = inbox([pro, mini], NOW).groups.flatMap((g) => g.rows.map((r) => r.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('pro:t1') && keys.includes('mini:t1'));
});

test('within a group the newest change comes first, whichever Mac it is on', () => {
  const a = { ...pro, list: list([term('x', 'done', 50)]) };
  const b = { ...mini, list: list([term('y', 'done', 10)]) };
  assert.deepEqual(inbox([a, b], NOW).groups[0].rows.map((r) => r.term.address), ['y', 'x']);
});

test('a blocked row says what it waits for; a done row keeps what the agent said', () => {
  const rows = inbox([pro, mini], NOW).groups.flatMap((g) => g.rows);
  assert.deepEqual(rows.find((r) => r.key === 'pro:t1').badge, { label: '等你确认', tone: 'warn' });
  assert.equal(rows.find((r) => r.key === 'mini:t1').note, '测试全部通过');
  assert.equal(rows.find((r) => r.key === 'mini:t1').time, '刚刚');
});

test('a Mac that is offline shows no rows and one line saying so', () => {
  const { groups, down } = inbox([pro, { ...mini, status: 'offline' }], NOW);
  assert.ok(groups.every((g) => g.rows.every((r) => r.macId === 'pro')));
  assert.deepEqual(down, ['Mac mini 离线']);
});

test('a Mac that is reconnecting keeps its last list and no warning (no flicker)', () => {
  const { groups, down } = inbox([pro, { ...mini, status: 'connecting' }], NOW);
  assert.ok(groups.some((g) => g.rows.some((r) => r.macId === 'mini')));
  assert.deepEqual(down, []);
});

test('a Mac whose herdr is not running shows no rows and says so', () => {
  const { groups, down } = inbox([{ ...pro, list: { ...pro.list, core: 'offline' } }], NOW);
  assert.deepEqual(groups, []);
  assert.deepEqual(down, ['MacBook Pro · herdr 未运行']);
});

test('a Mac with no list yet adds nothing', () => {
  assert.deepEqual(inbox([{ id: 'new', name: 'New', status: 'connecting' }], NOW), { groups: [], down: [] });
  assert.deepEqual(inbox([{ id: 'new', name: 'New', status: 'ready' }], NOW), { groups: [], down: [] });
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
  const mac = { id: 'm', name: 'Mac', status: 'ready', list: list([
    term('e', 'error', 1, { msg: 'boom' }),
    term('q', 'blocked', 2, { kind: 'question' }),
    term('u', 'blocked', 3, { kind: 'mystery' }),
    term('b', 'blocked', 4),
    term('i', 'idle', 5, { msg: 'old words' }),
    term('w', 'working', 6, { msg: 'building', app: 'claude', program: 'node' }),
    term('p', 'working', 7, { program: 'node' }),
    term('s', 'working', 8),
  ]) };
  const rows = Object.fromEntries(inbox([mac], NOW).groups.flatMap((g) => g.rows).map((r) => [r.term.address, r]));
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
  const mac = { id: 'm', name: 'Mac', status: 'ready', list: list([
    { address: 'old', state: 'idle', cwd: '/Users/me/proj' },
    term('new', 'idle', 9_000_000),
  ]) };
  assert.deepEqual(inbox([mac], NOW).groups[0].rows.map((r) => r.term.address), ['new', 'old']);
  const both = { ...mac, list: list([{ address: 'x', state: 'idle' }, { address: 'y', state: 'idle', statusMs: 1 }]) };
  assert.deepEqual(inbox([both], NOW).groups[0].rows.map((r) => r.term.address), ['y', 'x']);
});

test('a row is titled by its workspace, with the folder when it differs; a workspace without a name borrows one', () => {
  const sp = (id, extra, addrs) => ({ id, tabs: [{ id: `${id}t`, terminals: addrs }], ...extra });
  const mac = {
    id: 'm', name: 'Mac', status: 'ready',
    list: {
      core: 'online',
      terminals: [
        term('a', 'idle', 1, { cwd: '/Users/me/proj' }),
        term('b', 'idle', 2, { cwd: '/Users/me/proj/sub' }),
        term('c', 'idle', 3, { cwd: '/Users/me/site', where: 'site / 2' }),
        term('d', 'idle', 4, { cwd: '/Users/me/jobs' }),
        term('e', 'idle', 5, { cwd: '/Users/me/loose' }),
      ],
      layout: [sp('s1', { name: 'proj' }, ['a', 'b']), sp('s2', {}, ['closed', 'c']), sp('s3', { folder: '~/Projects/jobs/' }, ['d'])],
    },
  };
  const title = Object.fromEntries(inbox([mac], NOW).groups[0].rows.map((r) => [r.term.address, r.title]));
  assert.deepEqual(title, { a: 'proj', b: 'proj · sub', c: 'site', d: 'jobs', e: 'loose' });
});
