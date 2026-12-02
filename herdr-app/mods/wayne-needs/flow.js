// The Herd view of wayne-needs as plain data: one ~/herd project drawn as a swimlane flowchart
// (DESIGN.md「Needs You 浮层」). A lane per agent, a box per board post in its author's lane, a line
// from a post to the next post of each agent it @-mentions (the answer). Rules follow herd-watchd:
// @name / @all / @fix wake, [done] delivers, [rework] / failed: / 打回 / 重做 / rejected sends back.

const MENTION_RE = /(?<![A-Za-z0-9_-])@([A-Za-z0-9_-]+)/g;
export const REWORK_RE = /(\[rework\]|\bfailed:|打回|重做|\brejected\b)/i;
const DONE_RE = /\[done\]/i;

/** herd-watchd's find_mentions: @name, @all = everyone, @fix = fix-1, fix-2. */
export function mentions(text, names) {
  const found = new Set();
  for (const [, tok] of (text ?? "").matchAll(MENTION_RE)) {
    const t = tok.toLowerCase();
    for (const n of names) {
      const l = n.toLowerCase();
      if (t === "all" || l === t || l.startsWith(`${t}-`)) found.add(n);
    }
  }
  return [...found];
}

const isReply = (e) => e.kind === "post" && e.from !== "coordinator" && DONE_RE.test(e.text);
// The coordinator often quotes "@coordinator [done]" in its calls; only its plain "[done] …" closes.
const isClose = (e) => e.kind === "post" && e.from === "coordinator" && /^\s*\[done\]/i.test(e.text);

/** Lanes: the coordinator, then everyone in the roster or on the board, by first appearance. */
export function lanesOf(members, posts) {
  const names = [...new Set(["coordinator", ...members, ...posts.map((p) => p.agent).filter(Boolean)])];
  const first = (n) => {
    const i = posts.findIndex((p) => p.agent === n || mentions(p.text, [n]).length);
    return i < 0 ? 1e9 : i;
  };
  return ["coordinator", ...names.slice(1).sort((a, b) => first(a) - first(b))];
}

/** Board posts and herd-watch alerts in time order. A mention alert only repeats a post. */
export function events(project) {
  const ms = (x) => Date.parse(x.time) || 0;
  const ev = project.posts.map((q) => ({
    kind: "post", t: ms(q), from: q.agent, seq: q.seq, text: q.text ?? "",
    to: mentions(q.text, project.lanes).filter((n) => n !== q.agent),
  }));
  for (const a of project.alerts) {
    if (a.kind === "mention") continue;
    const who = (a.key ?? "").startsWith("quota:") ? a.key.slice(6) : "coordinator";
    ev.push({ kind: "alert", t: ms(a), from: "herd-watch", to: [who], alert: a.kind, text: a.text ?? "" });
  }
  return ev.sort((a, b) => a.t - b.t);
}

/** What the board says about each lane now, and since when. */
export function phases(project, ev) {
  const st = Object.fromEntries(project.lanes.map((n) => [n, null]));
  const since = {};
  const set = (n, s, t) => { if (st[n] !== s) { st[n] = s; since[n] = t; } };
  for (const e of ev) {
    if (e.kind !== "post") continue;
    if (e.from === "coordinator") set("coordinator", isClose(e) ? "closed" : "working", e.t);
    else if (e.from in st) set(e.from, isReply(e) || st[e.from] === "delivered" ? "delivered" : "working", e.t);
    for (const r of e.to) {
      if (!(r in st) || r === "coordinator") continue;
      set(r, REWORK_RE.test(e.text) ? "rework" : st[r] === "delivered" ? "delivered" : "working", e.t);
    }
    if (!st.coordinator) set("coordinator", "working", e.t);
  }
  if (st.coordinator === "closed") for (const n of project.lanes) if (st[n] === "delivered") st[n] = "accepted";
  return { state: st, since };
}

/** Boxes and lines. Rows are causal steps (longest path, plus "after my own previous box"), so
 *  parallel work shares a row. A call nobody answered yet ends in one "waiting" box per lane. */
export function graph(project, ev) {
  const lanes = project.lanes;
  const nodes = [], edges = [], last = {}, pending = {};
  ev.forEach((e, i) => {
    const lane = e.kind === "alert" ? (lanes.includes(e.to[0]) ? e.to[0] : "coordinator") : e.from;
    if (!lanes.includes(lane)) return;
    const preds = e.kind === "post" ? (pending[lane] ?? []) : [];
    const kind = e.kind === "alert" ? "alert" : isClose(e) ? "close" : REWORK_RE.test(e.text) ? "rework" : isReply(e) ? "reply" : "call";
    const n = { id: `n${i}`, i, e, lane, kind };
    n.rank = Math.max(last[lane] ? last[lane].rank + 1 : 0, ...preds.map((s) => s.rank + 1));
    for (const s of preds) edges.push({ from: s, to: n });
    if (e.kind === "post") pending[lane] = [];
    last[lane] = n;
    nodes.push(n);
    if (e.kind === "post") for (const r of e.to) if (r !== lane && lanes.includes(r)) (pending[r] ??= []).push(n);
  });
  for (const [lane, srcs] of Object.entries(pending)) {
    if (!srcs.length) continue;
    const w = { id: `w-${lane}`, lane, kind: "waiting", since: Math.min(...srcs.map((s) => s.e.t)),
      rank: Math.max(last[lane] ? last[lane].rank + 1 : 0, ...srcs.map((s) => s.rank + 1)) };
    nodes.push(w);
    for (const s of srcs) edges.push({ from: s, to: w });
  }
  return { lanes, nodes, edges };
}

export const BOX = Object.freeze({ pad: 24, h: 72, alertH: 28, pitch: 120, top: 8, gutter: 28, maxW: 248 });

/** Positions and orthogonal routes (lovely-mermaid's routeForward / routeSkip): down out of the
 *  source, across on a track in the gap below it, down into the target. Each line in a gap gets its
 *  own track, ordered so lines don't cross; a skip runs down the gutter beside the target lane
 *  unless that lane is clear, and a line within one lane goes straight down. */
export function layout(g, width) {
  const { pad, h, alertH, pitch, top, gutter, maxW } = BOX;
  const colW = Math.max(1, (width - pad * 2) / Math.max(1, g.lanes.length));
  const boxW = Math.max(40, Math.min(colW - gutter, maxW));
  const cx = (lane) => Math.round(pad + colW * (g.lanes.indexOf(lane) + 0.5));
  for (const n of g.nodes) {
    n.h = n.kind === "alert" ? alertH : h;
    n.cx = cx(n.lane);
    n.x = n.cx - boxW / 2;
    n.y = top + n.rank * pitch + (h - n.h) / 2;
  }
  const spread = (list, key, field) => {
    list.sort((a, b) => key(a) - key(b));
    list.forEach((e, i) => { e[field] = (i - (list.length - 1) / 2) * 10; });
  };
  const outs = new Map(), ins = new Map();
  for (const e of g.edges) {
    if (!outs.has(e.from)) outs.set(e.from, []);
    if (!ins.has(e.to)) ins.set(e.to, []);
    outs.get(e.from).push(e);
    ins.get(e.to).push(e);
  }
  outs.forEach((l) => spread(l, (e) => e.to.cx, "ox"));
  ins.forEach((l) => spread(l, (e) => e.from.cx, "ix"));

  const gap = pitch - h, gapTop = (r) => top + r * pitch + h;
  const clear = (lane, r1, r2) => !g.nodes.some((n) => n.lane === lane && n.rank > r1 && n.rank < r2);
  const uses = new Map();
  const use = (r, e, k) => { if (!uses.has(r)) uses.set(r, []); uses.get(r).push([e, k]); };
  for (const e of g.edges) {
    e.skip = e.to.rank !== e.from.rank + 1 && !clear(e.to.lane, e.from.rank, e.to.rank);
    e.sx = e.from.cx + e.ox;
    e.tx = e.to.cx + e.ix;
    e.busY = e.appY = null;
    if (!e.skip && Math.abs(e.sx - e.tx) < 1) continue;
    if (e.skip) e.gx = e.to.cx - Math.sign(e.to.cx - e.from.cx || -1) * (colW / 2) + (e.ix / 10) * 3;
    use(e.from.rank, e, "bus");
    if (e.skip) use(e.to.rank - 1, e, "app");
  }
  // Rightward runs above leftward ones; rightward: the later start higher; leftward: the earlier.
  const span = ([e, k]) => (k === "bus" ? [e.sx, e.skip ? e.gx : e.tx] : [e.gx, e.tx]);
  const order = (q) => { const [a, b] = span(q); return b > a ? -1e6 - a : a; };
  uses.forEach((list, r) => {
    list.sort((p, q) => order(p) - order(q));
    const step = list.length > 1 ? Math.min(10, (gap - 20) / (list.length - 1)) : 0;
    list.forEach(([e, k], i) => {
      e[k === "bus" ? "busY" : "appY"] = gapTop(r) + 10 + (list.length > 1 ? i * step : (gap - 20) / 2);
    });
  });
  for (const e of g.edges) {
    const sy = e.from.y + e.from.h, ty = e.to.y;
    if (e.busY == null) e.pts = [[e.sx, sy], [e.tx, ty]];
    else if (!e.skip) e.pts = [[e.sx, sy], [e.sx, e.busY], [e.tx, e.busY], [e.tx, ty]];
    else e.pts = [[e.sx, sy], [e.sx, e.busY], [e.gx, e.busY], [e.gx, e.appY], [e.tx, e.appY], [e.tx, ty]];
  }
  const rows = g.nodes.length ? Math.max(...g.nodes.map((n) => n.rank)) + 1 : 0;
  return { colW, boxW, cx, height: top + rows * pitch + 24 };
}

const PATHISH = /(?:https?:\/\/\S+|(?:~|\.{0,2}\/)[\w.~-]*(?:\/[\w.*{},~-]+)+\/?)/g;
/** What a box says: the first sentence of the post, without @names, tags, paths and URLs. */
export function gist(text) {
  const line = (text ?? "").split("\n").find((l) => l.trim()) ?? "";
  return line
    .replace(/`/g, "")
    .replace(/[（(][^（）()]*(?:https?:\/\/|\/[\w.-]+\/)[^（）()]*[）)]/g, "")
    .replace(PATHISH, "")
    .replace(/(?<![\w-])@[\w-]+/g, "")
    .replace(/\[(done|rework|初稿)\]/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s:：,，·]+/, "")
    .split(/[。；;]/)[0]
    .replace(/[：:]\s*$/, "")
    .trim();
}

/** Width of text in px, estimated (wide CJK = 1em, the rest ~0.56em); mods have no text measurer. */
export function textWidth(s, px) {
  let w = 0;
  for (const c of s) w += /[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/.test(c) ? px : px * 0.56;
  return w;
}

/** Up to `lines` lines that fit `w` px: no Latin word split, no line starting with closing
 *  punctuation or ending with an opening bracket; the last line ends in … when text is left. */
export function wrap(s, w, px, lines) {
  const out = [];
  let rest = String(s ?? "");
  const fits = (t) => textWidth(t, px) <= w;
  const ell = (t) => { while (t && !fits(`${t}…`)) t = t.slice(0, -1); return `${t.trimEnd()}…`; };
  while (rest && out.length < lines) {
    if (fits(rest)) { out.push(rest); break; }
    if (out.length === lines - 1) { out.push(ell(rest)); break; }
    let n = rest.length;
    while (n > 1 && !fits(rest.slice(0, n))) n--;
    const sp = rest.lastIndexOf(" ", n);
    if (sp > n * 0.6) n = sp;
    if (/[\w./-]/.test(rest[n - 1] ?? "") && /[\w./-]/.test(rest[n] ?? "")) {
      let k = n;
      while (k > 0 && /[\w./-]/.test(rest[k - 1])) k--;
      if (k > n * 0.4) n = k;
    }
    while (n > 1 && /^[，。：；、）)」』！？!?,.:;]/.test(rest.slice(n))) n--;
    while (n > 1 && /[（(「『[]$/.test(rest.slice(0, n))) n--;
    out.push(rest.slice(0, n).trimEnd());
    rest = rest.slice(n).trimStart();
  }
  return out;
}

/** Short words for a herd-watch alert; its full text shows when the box is picked. */
export function alertWords(e) {
  if (e.alert === "deadline") return "deadline reached";
  if (e.alert === "stall") { const m = /(\d+)\s*(?:分钟|min)/.exec(e.text); return m ? `quiet ${m[1]}m` : "quiet"; }
  if (e.alert === "quota") return "quota reached";
  return e.alert;
}
