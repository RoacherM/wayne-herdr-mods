// The home list (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): the chosen Mac's terminals, grouped by
// its workspaces in the Mac's own order. Pure (no nsh), so test/inbox.test.mjs runs it in Node.
import type { List, Space, Terminal } from "./conn";

export const KIND_TEXT: Record<string, string> = {
  permission: "Needs approval",
  question: "Has a question",
  auth: "Needs login",
};

export const base = (p?: string | null) => (p ? p.replace(/\/+$/, "").split("/").pop() || p : "");

export function formatRelTime(ms?: number | null, now = Date.now()): string {
  if (!ms || ms <= 0) return "";
  const sec = Math.floor(Math.max(0, now - ms) / 1000);
  if (sec < 60) return "now";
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
  return base(space.folder) || "Workspace";
}

/** Whether a terminal waits on you: a question, a permission, an error. */
const needsYou = (t: Terminal) => t.state === "blocked" || t.state === "error";

export type InboxRow = {
  term: Terminal;
  /** The program, then the folder when it is not the workspace's own (`zsh · sub`): for screen readers and tests. */
  title: string;
  /** The program alone, and that folder alone: the row shows them in two weights. */
  name: string;
  folder: string;
  note: string;
  where: string;
  badge: { label: string; tone: "warn" | "bad" } | null;
  time: string;
};

/** A workspace of the Mac and its terminals; `space` is null for the ones the Mac's layout does not place. */
export type WorkspaceGroup = { id: string; space: Space | null; title: string; rows: InboxRow[] };

/** What a terminal waits for, in words (not only a color). */
function badgeOf(t: Terminal): InboxRow["badge"] {
  if (t.state === "blocked") return { label: KIND_TEXT[t.kind ?? ""] ?? "Needs you", tone: "warn" };
  if (t.state === "error") return { label: "Error", tone: "bad" };
  return null;
}

/** What the agent last said, unless it is idle again. */
const noteOf = (t: Terminal) => (t.msg && (t.state ?? "idle") !== "idle" ? t.msg : "");

/** A row under its workspace: the program, and the folder when it is not the workspace's own. */
function rowOf(t: Terminal, spaceTitle: string, now: number): InboxRow {
  const cwdBase = base(t.cwd);
  const where = t.app || t.program || "shell";
  const folder = cwdBase && cwdBase !== spaceTitle ? cwdBase : "";
  return {
    term: t,
    title: folder ? `${where} · ${folder}` : where,
    name: where,
    folder,
    note: noteOf(t),
    where,
    badge: badgeOf(t),
    time: formatRelTime(t.statusMs, now),
  };
}

/**
 * The Mac's workspaces in its order, each with its terminals in its order (tab by tab), as Herdr.app shows
 * them; a workspace with no live terminal is left out. Terminals the layout does not place go last, under
 * "Other".
 */
export function workspaces(list: List, now = Date.now()): WorkspaceGroup[] {
  const byAddr = new Map(list.terminals.map((t) => [t.address, t]));
  const placed = new Set<string>();
  const groups: WorkspaceGroup[] = [];
  for (const sp of list.layout) {
    const title = spaceName(sp, byAddr);
    const terms = sp.tabs.flatMap((tb) => tb.terminals).flatMap((a) => byAddr.get(a) ?? []);
    for (const t of terms) placed.add(t.address);
    if (terms.length) groups.push({ id: sp.id, space: sp, title, rows: terms.map((t) => rowOf(t, title, now)) });
  }
  const rest = list.terminals.filter((t) => !placed.has(t.address));
  if (rest.length) groups.push({ id: "other", space: null, title: "Other", rows: rest.map((t) => rowOf(t, "", now)) });
  return groups;
}

/** A Mac's name without its owner (`ByronWayne的 MacBook Pro`, `ByronWayne’s Mac mini` → `MacBook Pro`, `Mac mini`). */
export function shortName(name: string): string {
  const short = name.replace(/^.+?(?:的|['’]s)\s*/u, "").trim();
  return short || name;
}

/** Which picture a Mac gets: a laptop for a MacBook, a desktop for the rest. */
export const macIcon = (name: string): "laptop" | "desktop" => (/macbook/i.test(name) ? "laptop" : "desktop");

/** How many of a Mac's terminals need you. */
export const needsCount = (list?: List) => list?.terminals.filter(needsYou).length ?? 0;

/** What the list says when it has no rows. */
export function emptyText(o: { status: string; core?: string; problem?: string }): string {
  if (o.status === "ready") return o.core && o.core !== "online" ? "herdr isn't running" : "No terminals";
  if (o.status === "offline") return "Offline";
  if (o.status === "error") return o.problem || "Can't connect";
  return "Connecting…";
}
