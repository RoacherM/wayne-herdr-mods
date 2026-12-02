import { lanesOf } from "./flow.js";

// What the Needs You overlay lists, as plain data (DESIGN.md「Needs You 浮层」).
// L1: every live core terminal (all machines, with hc parents). L2: ~/herd boards.
// No reads of an agent's private transcripts: what an agent wants surfaces as its OSC 7501 status.

const URGENCY = { blocked: 0, error: 0, done: 1 };

export function parseJsonl(text) {
  const out = [];
  for (const line of (text ?? "").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a half-written last line: skip it until it is whole */ }
  }
  return out;
}

const ms = (iso) => (iso ? Date.parse(iso) || 0 : 0);

// One ~/herd/<name> project. Closed: the coordinator's last post is a plain `[done]` summary
// (herd skill: the closing post has no @). Pending: alerts newer than the coordinator's last post.
export function herdProject(name, { roster, board, alerts }) {
  const posts = parseJsonl(board);
  const coord = "coordinator";
  const lastCoord = [...posts].reverse().find((p) => p.agent === coord);
  const last = posts.at(-1);
  const open = !(last && last.agent === coord && /^\[done\]/.test(last.text ?? ""));
  const since = ms(lastCoord?.time);
  const allAlerts = parseJsonl(alerts);
  const pending = open ? allAlerts.filter((a) => ms(a.time) > since) : [];
  const members = Object.keys(roster?.members ?? {});
  return {
    kind: "herd",
    id: `herd:${name}`,
    name,
    open,
    members,
    // Everyone on the board counts, even if the roster was rewritten mid-project.
    lanes: lanesOf(members, posts),
    specs: roster?.members ?? {},
    coordinator: roster?.coordinator?.pane ?? null,
    coordinatorMachine: roster?.coordinator?.machine ?? null,
    deadline: roster?.deadline_utc ?? null,
    posts,
    alerts: allAlerts,
    pending,
    at: ms(last?.time),
  };
}

function termItem(t, agent) {
  return {
    kind: "term",
    id: `term:${t.address}`,
    address: t.address,
    status: t.status ?? null,
    program: agent?.program ?? t.program ?? null,
    title: t.name ?? agent?.pane_name ?? agent?.program?.name ?? t.program?.name ?? t.agent ?? t.address,
    where: agent ? `${agent.space_name} / ${agent.tab_name}` : (t.where ?? t.labels?.where ?? null),
    parent: t.parent ?? null,
    seq: agent?.seq ?? 0,
    at: t.status_ms ?? 0,
  };
}

// Needs You: agents that are blocked, errored or finished unseen, then open herd projects with
// unanswered alerts. Most urgent first; within a level, the one waiting longest first.
export function needsYou(terms, agents, projects) {
  const byAddr = new Map(agents.map((a) => [a.address, a]));
  const items = terms
    .filter((t) => t.state === "live" && t.status in URGENCY)
    .map((t) => termItem(t, byAddr.get(t.address)))
    .sort((a, b) => URGENCY[a.status] - URGENCY[b.status] || (a.at || a.seq) - (b.at || b.seq));
  const herd = projects.filter((p) => p.open && p.pending.length).sort((a, b) => ms(a.pending[0].time) - ms(b.pending[0].time));
  return [...items, ...herd];
}

// Sessions: every live terminal, children under their parent (depth for indentation).
export function sessions(terms, agents) {
  const byAddr = new Map(agents.map((a) => [a.address, a]));
  const live = terms.filter((t) => t.state === "live");
  const addrs = new Set(live.map((t) => t.address));
  const kids = new Map();
  for (const t of live) {
    const p = t.parent && addrs.has(t.parent) ? t.parent : null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(t);
  }
  const out = [];
  const seen = new Set();
  const walk = (parent, depth) => {
    for (const t of kids.get(parent) ?? []) {
      if (seen.has(t.address)) continue;
      seen.add(t.address);
      out.push({ ...termItem(t, byAddr.get(t.address)), depth });
      walk(t.address, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function herdList(projects) {
  return [...projects].sort((a, b) => Number(b.open) - Number(a.open) || b.at - a.at);
}

// The bottom of a terminal's screen, without the blank rows under the prompt.
export function screenTail(text, n) {
  const lines = (text ?? "").replace(/\s+$/, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  return lines.slice(-n);
}

export function ago(at, now) {
  if (!at) return "";
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// What `u` sends, as argv. Blocked agents are answering a dialog: the person typing here is
// that answer, so it goes through with --force (hc refuses a plain send to a blocked program).
export function replyCommand(item, text, herdPost) {
  if (item.kind === "term") return ["hc", ["send", ...(item.status === "blocked" ? ["--force"] : []), item.address, text]];
  return [herdPost, [item.name, "coordinator", text]];
}
