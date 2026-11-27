// The home inbox (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): the current Mac's terminals,
// grouped by what they need from you. Pure (no nsh), so test/inbox.test.mjs runs it in Node.
import type { List, Space, Terminal } from "./conn";

export const KIND_TEXT: Record<string, string> = {
  permission: "等你确认",
  question: "在问你",
  auth: "要登录",
};

export const base = (p?: string | null) => (p ? p.replace(/\/+$/, "").split("/").pop() || p : "");

export function formatRelTime(ms?: number | null, now = Date.now()): string {
  if (!ms || ms <= 0) return "";
  const sec = Math.floor(Math.max(0, now - ms) / 1000);
  if (sec < 60) return "刚刚";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

export function spaceName(space: Space, byAddr: Map<string, Terminal>) {
  if (space.name) return space.name;
  for (const tab of space.tabs) {
    for (const a of tab.terminals) {
      const w = byAddr.get(a)?.where;
      if (w) return w.replace(/ \/ \d+$/, "");
    }
  }
  return base(space.folder) || "工作区";
}

export type Group = "needs" | "done" | "working" | "idle";
export const GROUPS: { id: Group; title: string }[] = [
  { id: "needs", title: "需要你" },
  { id: "done", title: "完成" },
  { id: "working", title: "工作中" },
  { id: "idle", title: "空闲" },
];
export const groupOf = (t: Terminal): Group =>
  t.state === "blocked" || t.state === "error" ? "needs" : t.state === "done" ? "done" : t.state === "working" ? "working" : "idle";

export type InboxRow = {
  term: Terminal;
  spaceTitle: string;
  title: string;
  note: string;
  where: string;
  badge: { label: string; tone: "warn" | "bad" } | null;
  time: string;
};

/** Each terminal's workspace name, from the Mac's layout. */
function spaceTitles(list: List): Map<string, string> {
  const byAddr = new Map(list.terminals.map((t) => [t.address, t]));
  const spaceOf = new Map<string, string>();
  for (const sp of list.layout) {
    const name = spaceName(sp, byAddr);
    for (const tb of sp.tabs) for (const addr of tb.terminals) spaceOf.set(addr, name);
  }
  return spaceOf;
}

/** What a terminal waits for, in words (not only a color). */
function badgeOf(t: Terminal): InboxRow["badge"] {
  if (t.state === "blocked") return { label: KIND_TEXT[t.kind ?? ""] ?? "需要你", tone: "warn" };
  if (t.state === "error") return { label: "出错", tone: "bad" };
  return null;
}

/** The row's title: workspace, and the folder when it differs. */
const titleOf = (spaceTitle: string, cwdBase: string, where: string) =>
  cwdBase && cwdBase !== spaceTitle ? `${spaceTitle} · ${cwdBase}` : spaceTitle || where;

/** What the agent last said, unless it is idle again. */
const noteOf = (t: Terminal) => (t.msg && (t.state ?? "idle") !== "idle" ? t.msg : "");

function rowOf(t: Terminal, spaceOf: Map<string, string>, now: number): InboxRow {
  const cwdBase = base(t.cwd);
  const spaceTitle = spaceOf.get(t.address) ?? (cwdBase || t.address);
  const where = t.app || t.program || "shell";
  return {
    term: t,
    spaceTitle,
    title: titleOf(spaceTitle, cwdBase, where),
    note: noteOf(t),
    where,
    badge: badgeOf(t),
    time: formatRelTime(t.statusMs, now),
  };
}

/** The terminals by group (newest change first within a group, empty groups left out). */
export function inbox(list: List, now = Date.now()) {
  const spaceOf = spaceTitles(list);
  const by = new Map<Group, InboxRow[]>();
  for (const t of list.terminals) {
    const g = groupOf(t);
    if (!by.has(g)) by.set(g, []);
    by.get(g)!.push(rowOf(t, spaceOf, now));
  }
  return GROUPS.filter((g) => by.has(g.id)).map((g) => ({
    ...g,
    rows: by.get(g.id)!.sort((a, b) => (b.term.statusMs ?? 0) - (a.term.statusMs ?? 0)),
  }));
}

/** The line under the title: the Mac's name, and words only when something is wrong. `state` picks its mark. */
export function macLine(o: { name: string; status: string; core?: string; problem?: string }) {
  if (o.status === "ready" && o.core && o.core !== "online") return { text: `${o.name} · herdr 未运行`, state: "down" as const };
  if (o.status === "ready") return { text: o.name, state: "up" as const };
  if (o.status === "offline") return { text: `${o.name} · 离线`, state: "down" as const };
  if (o.status === "error") return { text: o.problem || `${o.name} · 连接出错`, state: "down" as const };
  return { text: `${o.name}…`, state: "busy" as const };
}
