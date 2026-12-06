// The Usage tab's words and rows (DESIGN.md「手机上的用量（2026-12-06）」): the chosen Mac's report from
// `usage.cached` / `usage.read`, as rows a screen draws. The Mac works the figures out (shared/usage-windows.js);
// the wording is the Mac's own (shared/usage-words.js). Pure (no nsh), so test/ios-usage.test.mjs runs it in Node.
import { current, present } from "../../shared/usage-windows.js";
import { ago, note, state, windowName } from "../../shared/usage-words.js";

export type UsageWindow = {
  id: string;
  kind: string;
  scope: string | null;
  used: number;
  seconds: number;
  reportsLength: boolean;
  resetsAt: number | null;
  exhausted: boolean;
  percent: number;
  spent: boolean;
  elapsed: number | null;
  forecast: { runsOut: boolean; inMs: number | null } | null;
};
export type UsageAccount = {
  id: string;
  label: string;
  plan: string | null;
  credit: string | null;
  observedAt: number | null;
  ageSeconds: number | null;
  error: { kind: "login" | "failed"; message: string } | null;
  windows: UsageWindow[];
};
export type UsageReport = { generatedAt: number; accounts: UsageAccount[] };

/**
 * A report as of the phone's `now`, however long ago the Mac made it (the tab keeps each Mac's last one): the
 * Mac's own rules again (shared/usage-windows.js), so a window that has reset since is gone, a reading over a
 * day old shows no figures, the age grows, and each clock and verdict is worked out for now.
 */
export function asOf(report: UsageReport, now: number): UsageReport {
  return {
    generatedAt: report.generatedAt,
    accounts: report.accounts.map((a) => {
      if (a.observedAt == null) return a;
      const reading = current({ observedAt: a.observedAt, windows: a.windows }, now);
      return {
        ...a,
        observedAt: reading ? a.observedAt : null,
        ageSeconds: reading ? Math.round((now - a.observedAt) / 1000) : null,
        windows: (reading?.windows ?? []).map((w) => present(w, now)),
      };
    }),
  };
}

/** A provider's program icon (ios/src/prog-icons.ts): the agent people run for that plan. */
const ICONS: Record<string, string> = {
  claudeCode: "claude",
  codex: "codex",
  antigravity: "antigravity",
  grok: "grok",
  openCodeGo: "opencode",
  factory: "droid",
};
export const providerIcon = (id: string) => ICONS[id] ?? "agent";

/** 'ok' says nothing; 'hot' runs out before it resets; 'spent' is used up. Only the last two get a mark. */
export type Tone = "ok" | "hot" | "spent";

export type WindowRow = {
  id: string;
  name: string;
  percent: string;
  /** How much of the bar is filled, 0…1. */
  fill: number;
  /** Where the clock mark sits, 0…1; null when the window has no clock (no reset, or a length only to sort by). */
  elapsed: number | null;
  note: string;
  tone: Tone;
  /** All of it for VoiceOver, the clock mark included. */
  label: string;
};

export function windowRow(w: UsageWindow, now: number): WindowRow {
  const name = windowName(w);
  const said = note(w, now);
  const clock = w.elapsed == null ? "" : `${Math.round(w.elapsed * 100)}% of its time gone`;
  return {
    id: w.id,
    name,
    percent: `${w.percent}%`,
    fill: Math.min(Math.max(w.used, 0), 1),
    elapsed: w.elapsed,
    note: said,
    tone: state(w),
    label: [name, `${w.percent}% used`, clock, said].filter(Boolean).join(", "),
  };
}

/** A figure older than this says when it was read. */
export const STALE_SECONDS = 10 * 60;

/**
 * The line a card ends with, when there is something to say: a login to renew (the only line in its card,
 * no figures), why the figures could not be renewed, how old they are, or that there is nothing to show.
 */
export function accountNote(a: UsageAccount): { text: string; tone: "warn" | "muted" } | null {
  if (a.error?.kind === "login") return { text: a.error.message, tone: "warn" };
  const old = a.ageSeconds != null && a.ageSeconds >= STALE_SECONDS ? `Updated ${ago(a.ageSeconds)}` : "";
  if (a.error) return { text: [a.error.message, a.windows.length ? old : ""].filter(Boolean).join(" · "), tone: "muted" };
  if (old) return { text: old, tone: "muted" };
  // Fresh and empty: every window is unstarted. No reading at all (over a day old): nothing current to say.
  if (!a.windows.length) return { text: a.observedAt == null ? "No recent figures" : "Nothing used yet", tone: "muted" };
  return null;
}

/** "Max 5x", "Pro 5x · 12.5 credits". */
export const planText = (a: UsageAccount) => [a.plan, a.credit].filter(Boolean).join(" · ");

/**
 * What the tab says when it has no cards: the link's state first, then why the Mac did not answer, then an
 * answer with nothing in it. "" while the first answer is on its way (the screen shows a spinner).
 */
export function usageEmpty(o: { status: string; problem?: string; report: UsageReport | null; error: string }): string {
  if (o.report?.accounts.length) return "";
  if (o.status === "offline") return "Offline";
  if (o.status === "error") return o.problem || "Can't connect";
  if (o.status !== "ready") return "Connecting…";
  // A Mac with an older wayne-herdr-mods has no such method (its answer is「未知方法 usage.cached」).
  if (/usage\.(cached|read)/.test(o.error)) return "Update wayne-herdr-mods on this Mac";
  if (o.error) return o.error;
  return o.report ? "No coding plans signed in on this Mac" : "";
}

/**
 * The line over the cards while they show: the link is down, or the last refresh failed. The cards then carry
 * their age ("Updated 25m ago"). "" when all is well, or when there are no cards (the empty state says it).
 * A link coming back ("connecting") is not worth a line: it is back in a moment or turns offline.
 */
export function usageBanner(o: { status: string; problem?: string; error: string; hasFigures: boolean }): string {
  if (!o.hasFigures) return "";
  if (o.status === "offline") return "Offline";
  if (o.status === "error") return o.problem || "Can't connect";
  if (o.status === "ready" && o.error) return `Couldn't refresh: ${o.error}`;
  return "";
}
