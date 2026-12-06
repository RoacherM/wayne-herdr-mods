// What a usage reading says: one limit window's figure, how far through its clock it is, and whether
// it lasts until it resets. Pure functions over one reading; the Mac works the figures out, the phone
// only words them (shared/usage-words.js). DESIGN.md「用量（wayne-usage）」
//
// Ported from Pulse (https://github.com/qunqin24/Pulse, Apache-2.0, Copyright (c) 2026 qunqin24):
// Usage/ProviderUsage.swift (figure, elapsedFraction, isSpent, headline) and Usage/BurnRate.swift.
// Changed: JavaScript, times in epoch milliseconds, no pinned headline, no localisation.
//
// A window: { id, kind, scope, used (0…1), seconds, reportsLength, resetsAt (ms | null), exhausted }
// kind: 'fiveHour' | 'daily' | 'weekly' | 'monthly' | 'other'.

const HOUR = 3_600_000;
/** Nothing is said about a window barely open: one burst over a tiny elapsed share reads as a huge rate. */
export const MIN_ELAPSED = 0.03;
/** A run-out time further out than this is not shown: the least certain figure, and not actionable yet. */
export const HORIZON_MS = 2 * HOUR;
/** A cached reading older than this says nothing about now. */
export const MAX_AGE_MS = 24 * HOUR;

const clamp01 = (x) => Math.min(Math.max(x, 0), 1);

/** A fraction as a whole percent that never rounds away that there is *some*, or that there is *not all*. */
export function figure(fraction) {
  if (!Number.isFinite(fraction)) return 0;
  const percent = clamp01(fraction) * 100;
  if (percent <= 0) return 0;
  if (percent >= 100) return 100;
  return Math.min(Math.max(Math.round(percent), 1), 99);
}

/** The kind a length states: named from the measured length, never from the provider's label. */
export function kindOf(seconds) {
  const day = 86_400;
  if (seconds === 5 * 3600) return 'fiveHour';
  if (seconds === day) return 'daily';
  if (seconds >= 6 * day && seconds <= 8 * day) return 'weekly';
  if (seconds >= 27 * day && seconds <= 32 * day) return 'monthly';
  return 'other';
}

/** The provider said it is gone, or it is at 100%. */
export const isSpent = (w) => w.exhausted || w.used >= 1;

/**
 * How far through its clock the window is, 0…1; null without both a reset and a reported length
 * (a length kept only to sort by is not evidence).
 */
export function elapsedFraction(w, now) {
  if (!w.reportsLength || w.resetsAt == null || !(w.seconds > 0)) return null;
  return clamp01(1 - (w.resetsAt - now) / (w.seconds * 1000));
}

/**
 * Whether the window runs out before it resets, from one reading: the rate is what is gone over how
 * long the window has been open. `inMs` only when that is before the reset and inside HORIZON_MS.
 * null when nothing may be said (window barely open, no clock, already reset). A full window has
 * run out now (inMs 0); an unused one lasts.
 */
export function forecast(w, now) {
  const elapsed = elapsedFraction(w, now);
  if (elapsed == null || elapsed < MIN_ELAPSED || elapsed >= 1) return null;
  const used = clamp01(w.used);
  if (used === 0) return { runsOut: false, inMs: null };
  const untilReset = w.resetsAt - now;
  const open = (untilReset / (1 - elapsed)) * elapsed; // how long the window has been open
  const untilEmpty = ((1 - used) / used) * open; // what is left, at the rate so far
  const runsOut = untilEmpty < untilReset;
  return { runsOut, inMs: runsOut && untilEmpty <= HORIZON_MS ? untilEmpty : null };
}

/** The window to lead with: the fullest; ties keep the provider's order. null when there are none. */
export function headline(windows) {
  let best = null;
  for (const w of windows) if (!best || w.used > best.used) best = w;
  return best;
}

/** "about 45 minutes": rounded, because the precision is not real. */
export function approximate(ms) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 15) return 'under 15 min';
  if (minutes < 68) {
    const quarters = Math.round(minutes / 15);
    return quarters === 4 ? 'about 1 h' : `about ${quarters * 15} min`;
  }
  return `about ${Math.round((minutes / 60) * 2) / 2} h`;
}

/**
 * A cached reading as of now: windows whose reset has passed are dropped (their figure belongs to a
 * cycle that is over). A reading older than MAX_AGE_MS, or none, is null.
 */
export function current(reading, now) {
  if (!reading || now - reading.observedAt > MAX_AGE_MS) return null;
  return { ...reading, windows: reading.windows.filter((w) => w.resetsAt == null || w.resetsAt > now) };
}

/** A window as the report shows it: the figure, the clock and the verdict worked out for `now`. */
export function present(w, now) {
  return {
    ...w,
    percent: figure(w.used),
    spent: isSpent(w),
    elapsed: elapsedFraction(w, now),
    forecast: forecast(w, now),
  };
}
