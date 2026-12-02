import { test } from 'node:test';
import assert from 'node:assert/strict';
import { herdProject, needsYou, sessions, herdList, screenTail, replyCommand, parseJsonl } from '../herdr-app/mods/wayne-needs/model.js';

const post = (seq, time, agent, text) => JSON.stringify({ seq, time, agent, text });
const board = (...lines) => lines.join('\n') + '\n';

test('a herd project is closed once the coordinator posts a plain [done] last', () => {
  const p = herdProject('rb100', {
    roster: { coordinator: { pane: 't135' }, members: { a: {}, b: {} } },
    board: board(post(1, '2026-11-29T06:00:00Z', 'a', '@coordinator [done] x'), post(2, '2026-11-29T06:34:37Z', 'coordinator', '[done] 验收通过')),
    alerts: post(0, '2026-11-29T06:33:47Z', 'x', 'y'),
  });
  assert.equal(p.open, false);
  assert.deepEqual(p.pending, []);
  assert.deepEqual(p.members, ['a', 'b']);
  assert.equal(p.coordinator, 't135');
});

test('a herd alert is pending until the coordinator posts after it', () => {
  const alert = (time) => JSON.stringify({ time, kind: 'mention', key: '#2', text: 'ping' });
  const base = [post(1, '2026-12-01T10:00:00Z', 'coordinator', '@a 开工'), post(2, '2026-12-01T10:05:00Z', 'a', '@coordinator [done] r')];
  const waiting = herdProject('p', { roster: {}, board: board(...base), alerts: alert('2026-12-01T10:05:01Z') });
  assert.equal(waiting.open, true);
  assert.equal(waiting.pending.length, 1);
  const answered = herdProject('p', { roster: {}, board: board(...base, post(3, '2026-12-01T10:06:00Z', 'coordinator', '@a failed: lint')), alerts: alert('2026-12-01T10:05:01Z') });
  assert.equal(answered.open, true);
  assert.equal(answered.pending.length, 0);
});

test('a coordinator @-post that starts with [done] does not close the project', () => {
  const p = herdProject('p', { roster: {}, board: board(post(1, '2026-12-01T10:00:00Z', 'coordinator', '@a [done]?')), alerts: '' });
  assert.equal(p.open, true);
});

test('a half-written last board line is skipped, not fatal', () => {
  assert.deepEqual(parseJsonl('{"a":1}\n{"b":'), [{ a: 1 }]);
});

test('needs you: blocked and errored first, then finished, then open herd alerts; idle/working never', () => {
  const terms = [
    { address: 't1', state: 'live', status: 'done', status_ms: 100 },
    { address: 't2', state: 'live', status: 'working' },
    { address: 't3', state: 'live', status: 'blocked', status_ms: 300 },
    { address: 'mac-mini/t9', state: 'live', status: 'blocked', status_ms: 200 },
    { address: 't4', state: 'finished', status: 'blocked' },
    { address: 't5', state: 'live', status: 'idle' },
    { address: 't6', state: 'live', status: 'error', status_ms: 250 },
  ];
  const herd = [
    { kind: 'herd', id: 'herd:a', open: true, pending: [{ time: '2026-12-01T10:00:00Z' }] },
    { kind: 'herd', id: 'herd:b', open: true, pending: [] },
    { kind: 'herd', id: 'herd:c', open: false, pending: [{ time: '2026-12-01T09:00:00Z' }] },
  ];
  assert.deepEqual(needsYou(terms, [], herd).map((i) => i.id), ['term:mac-mini/t9', 'term:t6', 'term:t3', 'term:t1', 'herd:a']);
});

test('needs you names a terminal by its pane in Herdr when it has one', () => {
  const [item] = needsYou(
    [{ address: 't3', state: 'live', status: 'blocked' }],
    [{ address: 't3', space_name: 'herdr-relay', tab_name: '1', program: { name: 'Claude Code' }, pane_name: null, seq: 4 }],
    [],
  );
  assert.equal(item.title, 'Claude Code');
  assert.equal(item.where, 'herdr-relay / 1');
});

test('sessions nest hc children under their parent and keep orphans at the top level', () => {
  const terms = [
    { address: 't1', state: 'live' },
    { address: 't2', state: 'live', parent: 't1' },
    { address: 't3', state: 'live', parent: 't2' },
    { address: 't4', state: 'live', parent: 'gone' },
    { address: 't5', state: 'finished', parent: 't1' },
  ];
  assert.deepEqual(sessions(terms, []).map((s) => [s.address, s.depth]), [['t1', 0], ['t2', 1], ['t3', 2], ['t4', 0]]);
});

test('herd list: open projects first, then the most recently active', () => {
  const list = herdList([{ name: 'old', open: false, at: 3 }, { name: 'live', open: true, at: 1 }, { name: 'new', open: false, at: 9 }]);
  assert.deepEqual(list.map((p) => p.name), ['live', 'new', 'old']);
});

test('screen tail drops the blank rows under the prompt', () => {
  assert.deepEqual(screenTail('a\nb  \nc\n\n\n   \n', 2), ['b', 'c']);
});

test('reply: blocked agents get --force (the person is answering the dialog); herd replies post as coordinator', () => {
  assert.deepEqual(replyCommand({ kind: 'term', address: 't3', status: 'blocked' }, 'yes', 'hp'), ['hc', ['send', '--force', 't3', 'yes']]);
  assert.deepEqual(replyCommand({ kind: 'term', address: 't1', status: 'done' }, 'next', 'hp'), ['hc', ['send', 't1', 'next']]);
  assert.deepEqual(replyCommand({ kind: 'herd', name: 'rb100' }, '@a failed: x', '/h/herd-post'), ['/h/herd-post', ['rb100', 'coordinator', '@a failed: x']]);
});
