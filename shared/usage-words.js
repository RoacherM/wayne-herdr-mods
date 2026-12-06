// How a reported window reads: its name, its state, and the one line beside its figure. Shared by
// `wayne-herdr-mods usage`, the wayne-usage mod (esbuild bundles this file into it) and the phone's
// Usage tab, so all three say the same thing. No Node, Herdr or nsh APIs here.
// DESIGN.md「用量（wayne-usage）」「手机上的用量（2026-12-06）」
import { approximate } from './usage-windows.js';

const NAMES = { fiveHour: '5-hour', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

/** "Weekly · Fable"; an unnamed length by its days (whole days only) or hours. */
export function windowName(w) {
  const base = NAMES[w.kind] ?? (w.seconds >= 86_400 && w.seconds % 86_400 === 0 ? `${w.seconds / 86_400}-day` : `${Math.max(Math.round(w.seconds / 3600), 1)}-hour`);
  return w.scope ? `${base} · ${w.scope}` : base;
}

/** "2h 31m", "3d 4h", "45m", "<1m". */
export function span(ms) {
  const m = Math.max(Math.floor(ms / 60_000), 0);
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return h % 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${Math.floor(h / 24)}d`;
}

/**
 * 'spent' (gone, or the provider says so), 'hot' (on course to run out before it resets), 'ok'.
 * The verdict is Pulse's single-reading burn rate (windows.js forecast).
 */
export function state(w) {
  if (w.spent) return 'spent';
  return w.forecast?.runsOut ? 'hot' : 'ok';
}

/** The line beside the figure: when it runs out if that comes first, else when it resets. */
export function note(w, now) {
  const resets = w.resetsAt != null && w.resetsAt > now ? `resets in ${span(w.resetsAt - now)}` : null;
  const s = state(w);
  if (s === 'spent') return resets ? `Used up · ${resets}` : 'Used up';
  if (s === 'hot') return w.forecast.inMs != null ? `Runs out in ${approximate(w.forecast.inMs)}` : `Runs out before reset${resets ? ` · ${resets}` : ''}`;
  return resets ? `${resets[0].toUpperCase()}${resets.slice(1)}` : '';
}

/** "just now", "4m ago", "2h ago". */
export function ago(seconds) {
  if (seconds == null) return '';
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}
