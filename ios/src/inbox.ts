// The home inbox (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): the terminals of every paired Mac
// in one list, grouped by what they need from you. Pure (no nsh), so test/inbox.test.mjs runs it in Node.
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

/** A paired Mac as the inbox sees it: its link status and the last terminal list it sent. */
export type Mac = { id: string; name: string; status: string; list?: List };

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
  key: string;
  macId: string;
  mac: string;
  term: Terminal;
  spaceTitle: string;
  title: string;
  note: string;
  where: string;
  badge: { label: string; tone: "warn" | "bad" } | null;
  time: string;
};

const coreUp = (l?: List) => !l?.core || l.core === "online";

/** Whether a Mac's rows show: it is up or coming back (its last list stays, no flicker), with herdr running. */
const listed = (mac: Mac): mac is Mac & { list: List } =>
  (mac.status === "ready" || mac.status === "connecting") && Boolean(mac.list) && coreUp(mac.list);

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

function rowOf(mac: Mac, t: Terminal, spaceOf: Map<string, string>, now: number): InboxRow {
  const cwdBase = base(t.cwd);
  const spaceTitle = spaceOf.get(t.address) ?? (cwdBase || t.address);
  const where = t.app || t.program || "shell";
  return {
    key: `${mac.id}:${t.address}`,
    macId: mac.id,
    mac: mac.name,
    term: t,
    spaceTitle,
    title: titleOf(spaceTitle, cwdBase, where),
    note: noteOf(t),
    where,
    badge: badgeOf(t),
    time: formatRelTime(t.statusMs, now),
  };
}

/** One Mac's terminals as rows; none when it is down. */
function rowsOf(mac: Mac, now: number): InboxRow[] {
  if (!listed(mac)) return [];
  const spaceOf = spaceTitles(mac.list);
  return mac.list.terminals.map((t) => rowOf(mac, t, spaceOf, now));
}

/** Why a Mac shows nothing, or null when it is fine (or still connecting: no flicker while it comes back). */
function downText(mac: Mac): string | null {
  if (mac.status === "offline") return `${mac.name} 离线`;
  if (mac.status === "error") return `${mac.name} 连接出错`;
  if (mac.status === "ready" && !coreUp(mac.list)) return `${mac.name} · herdr 未运行`;
  return null;
}

/** Every Mac's rows by group (newest change first within a group, empty groups left out), and the Macs that are down. */
export function inbox(macs: Mac[], now = Date.now()) {
  const by = new Map<Group, InboxRow[]>();
  for (const mac of macs) {
    for (const row of rowsOf(mac, now)) {
      const g = groupOf(row.term);
      if (!by.has(g)) by.set(g, []);
      by.get(g)!.push(row);
    }
  }
  const groups = GROUPS.filter((g) => by.has(g.id)).map((g) => ({
    ...g,
    rows: by.get(g.id)!.sort((a, b) => (b.term.statusMs ?? 0) - (a.term.statusMs ?? 0)),
  }));
  const down = macs.map(downText).filter((s): s is string => Boolean(s));
  return { groups, down };
}
