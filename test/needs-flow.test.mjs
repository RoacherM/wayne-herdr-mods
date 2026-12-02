// The Herd view's flowchart model (DESIGN.md「Needs You 浮层」): herd-watchd's board rules, the
// box/line graph, line routing and box text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mentions, lanesOf, events, phases, graph, layout, gist, wrap, textWidth, alertWords, BOX } from '../herdr-app/mods/wayne-needs/flow.js';

let clock = Date.parse('2026-12-01T10:00:00Z');
const post = (agent, text) => ({ seq: 0, time: new Date((clock += 60e3)).toISOString(), agent, text });
const project = (members, posts, alerts = []) => {
  posts.forEach((p, i) => { p.seq = i + 1; });
  return { members, posts, alerts, lanes: lanesOf(members, posts) };
};
const run = (p) => { const ev = events(p); return { ev, ph: phases(p, ev), g: graph(p, ev) }; };

test('mentions follow herd-watchd: @name, @all, @fix for fix-1/fix-2, never inside a word', () => {
  const names = ['coordinator', 'fix-1', 'fix-2', 'rev'];
  assert.deepEqual(mentions('@fix go', names).sort(), ['fix-1', 'fix-2']);
  assert.deepEqual(mentions('@all', names).length, 4);
  assert.deepEqual(mentions('mail a@rev.dev', names), []);
  assert.deepEqual(mentions('@REV ok', names), ['rev']);
});

test('lanes: coordinator first, then by first appearance, board-only authors included', () => {
  const p = project(['late', 'early'], [post('coordinator', '@early go'), post('scout', 'hi'), post('coordinator', '@late go')]);
  assert.deepEqual(p.lanes, ['coordinator', 'early', 'scout', 'late']);
});

test('a coordinator call quoting "@coordinator [done]" is a call; a member [done] is a reply; the plain [done] closes', () => {
  const p = project(['a'], [
    post('coordinator', '@a 开工，完成后发 @coordinator [done] 收口'),
    post('a', '@coordinator [done] 交付'),
    post('coordinator', '[done] 验收通过'),
  ]);
  const { g, ph } = run(p);
  assert.deepEqual(g.nodes.map((n) => n.kind), ['call', 'reply', 'close']);
  assert.deepEqual(g.edges.map((e) => [e.from.i, e.to.i]), [[0, 1], [1, 2]]);
  assert.equal(ph.state.a, 'accepted');
  assert.equal(ph.state.coordinator, 'closed');
});

test('rework sends a member back, and the line leads to its next post', () => {
  const p = project(['a'], [post('coordinator', '@a go'), post('a', '@coordinator [done] v1'), post('coordinator', '@a [rework] fix lint'), post('a', '@coordinator [done] v2')]);
  const { g, ph } = run(p);
  assert.equal(g.nodes[2].kind, 'rework');
  assert.ok(g.edges.some((e) => e.from.i === 2 && e.to.i === 3));
  const ev = events(p);
  assert.equal(phases(p, ev.slice(0, 3)).state.a, 'rework');
  assert.equal(ph.state.a, 'delivered');
});

test('an unanswered call ends in one waiting box in the target lane', () => {
  const p = project(['a', 'b'], [post('coordinator', '@a @b go')]);
  const { g } = run(p);
  const waiting = g.nodes.filter((n) => n.kind === 'waiting');
  assert.deepEqual(waiting.map((n) => n.lane).sort(), ['a', 'b']);
  assert.ok(waiting.every((n) => n.rank === 1 && n.since === g.nodes[0].e.t));
});

test('alerts: quota on the member, stall and deadline on the coordinator, mentions dropped', () => {
  const p = project(['a'], [post('coordinator', '@a go')], [
    { time: new Date(clock + 1).toISOString(), kind: 'mention', key: '#1', text: 'x' },
    { time: new Date(clock + 2).toISOString(), kind: 'quota', key: 'quota:a', text: '402' },
    { time: new Date(clock + 3).toISOString(), kind: 'stall', key: 'stall:1', text: '公告板已 12 分钟无新帖' },
  ]);
  const { g } = run(p);
  const alerts = g.nodes.filter((n) => n.kind === 'alert');
  assert.deepEqual(alerts.map((n) => n.lane), ['a', 'coordinator']);
  assert.equal(alertWords(alerts[1].e), 'quiet 12m');
});

test('routes: right angles only, out of the source bottom, into the target top, one track per line in a gap', () => {
  // Four reviewers answer at different rows and fan into one closing post (edit-engine-v2-review).
  const r = ['r1', 'r2', 'r3', 'r4'];
  const p = project(r, [
    post('coordinator', '@all go'),
    ...r.map((n) => post(n, `@coordinator [done] ${n}`)),
    post('r3', 'note'), post('r3', '@coordinator [done] again'),
    post('coordinator', '[done] all accepted'),
  ]);
  const { g } = run(p);
  layout(g, 1200);
  const tracks = new Map();
  for (const e of g.edges) {
    const [s, t] = [e.pts[0], e.pts.at(-1)];
    assert.equal(s[1], e.from.y + e.from.h);
    assert.equal(t[1], e.to.y);
    for (let i = 1; i < e.pts.length; i++) {
      const [a, b] = [e.pts[i - 1], e.pts[i]];
      assert.ok(a[0] === b[0] || a[1] === b[1], 'segment is horizontal or vertical');
      if (a[1] === b[1] && a[0] !== b[0]) {
        const row = Math.floor((a[1] - BOX.top) / BOX.pitch);
        const inGap = a[1] - BOX.top - row * BOX.pitch;
        assert.ok(inGap > BOX.h && inGap < BOX.pitch, 'tracks run between rows, never through a box');
        const key = `${row}:${a[1]}`;
        assert.ok(!tracks.has(key) || tracks.get(key) === e, 'two lines never share a track');
        tracks.set(key, e);
      }
    }
  }
});

test('boxes fit their lane with a gutter on narrow and wide windows', () => {
  const p = project(['a', 'b', 'c', 'd', 'e'], [post('coordinator', '@all go')]);
  for (const w of [700, 1200, 2400]) {
    const { g } = run(p);
    const L = layout(g, w);
    assert.ok(L.boxW <= L.colW - BOX.gutter + 1e-9 || L.boxW === 40);
    assert.ok(L.boxW <= BOX.maxW);
    for (const n of g.nodes) assert.ok(n.x >= 0 && n.x + L.boxW <= w);
  }
});

test('gist keeps the words, not paths, URLs, @names or tags', () => {
  assert.equal(gist('@coordinator [done] Iter 2 收敛完成：/Users/x/herd/eval-runs/iter-2/hydro/qa.html 已接入'), 'Iter 2 收敛完成： 已接入');
  assert.equal(gist('根据新页面（http://127.0.0.1:18765/#audit 405 errors）请升级。其余'), '根据新页面请升级');
  assert.equal(gist('\n\n第一行：\n第二行'), '第一行');
});

test('wrap: no Latin word split, no line opening with closing punctuation, … when cut', () => {
  const lines = wrap('[红队评审摘要] edit-engine v2.0 方向（无状态声明式）', 150, 12, 2);
  assert.ok(lines.every((l) => textWidth(l, 12) <= 150));
  assert.ok(!lines.some((l) => /edit-engin$/.test(l)));
  assert.ok(lines.at(-1).endsWith('…'));
  assert.ok(!wrap('全量收敛与验收通过：skills', 96, 12, 2)[1]?.startsWith('：'));
  assert.deepEqual(wrap('short', 200, 12, 2), ['short']);
});
