// One refresh pass over every provider, and the report `wayne-herdr-mods usage --json` prints (what
// the wayne-usage mod draws). DESIGN.md「用量（wayne-usage）」
//
// The cache (usage.json in the data dir) keeps, per provider, the last good reading plus the last
// error: { observedAt, askedAt, plan, credit, windows, error: { kind, message } | null }.
// A provider is asked again only after REFRESH_MS, however many callers there are, or as soon as a
// window in its last reading has reset (that figure is over; the new one is a question away).
import { antigravity } from './antigravity.js';
import { claude } from './claude.js';
import { codex } from './codex.js';
import { factory } from './factory.js';
import { grok } from './grok.js';
import { openCodeGo } from './opencode-go.js';
import { current, headline, present } from '../../shared/usage-windows.js';

export const PROVIDERS = [claude, codex, antigravity, grok, openCodeGo, factory];
export const REFRESH_MS = 60_000;

/** A provider's next cache entry from its answer (a reading, null for "not set up here", or an error). */
async function ask(io, provider, prev) {
  const now = io.now();
  try {
    const reading = await provider.read(io);
    return reading && { ...reading, observedAt: now, askedAt: now, error: null };
  } catch (error) {
    const kind = error.kind === 'login' ? 'login' : 'failed';
    const said = { kind, message: error.message };
    // A login problem shows no figures: they would read as current while nothing can update them.
    if (kind === 'login') return { plan: prev?.plan ?? null, credit: null, windows: [], observedAt: null, askedAt: now, error: said };
    return { plan: null, credit: null, windows: [], observedAt: null, ...prev, askedAt: now, error: said };
  }
}

/** Whether a cache entry is still the answer for now. */
const fresh = (prev, now) => now - prev.askedAt < REFRESH_MS && !prev.windows.some((w) => w.resetsAt != null && w.resetsAt <= now);

/** The cache after asking every provider that is due (see the top of this file). Never throws. */
export async function refresh(io, cache, providers = PROVIDERS) {
  const now = io.now();
  const accounts = {};
  await Promise.all(providers.map(async (p) => {
    const prev = cache.accounts?.[p.id];
    const next = prev && fresh(prev, now) ? prev : await ask(io, p, prev);
    if (next) accounts[p.id] = next;
  }));
  return { version: 1, accounts };
}

/**
 * The report for `now`: providers in a fixed order, each window with its figure, clock and verdict.
 * Times are epoch milliseconds.
 */
export function report(cache, now, providers = PROVIDERS) {
  const accounts = providers.flatMap((p) => (cache.accounts?.[p.id] ? [account(p, cache.accounts[p.id], now)] : []));
  return { generatedAt: now, accounts };
}

/**
 * A window that has not started: nothing used and no clock running (Antigravity's untouched Claude and
 * GPT buckets). It says only "all of it is there", which every reader already assumes. One the provider
 * calls locked is kept: that is news.
 */
const unstarted = (w) => w.used === 0 && w.resetsAt == null && !w.exhausted;

/** One provider's cache entry as reported now. A reading too old, or none, shows no figures and no age. */
function account(p, entry, now) {
  const reading = entry.observedAt == null ? null : current(entry, now);
  const windows = (reading?.windows ?? []).filter((w) => !unstarted(w)).map((w) => present(w, now));
  return {
    id: p.id,
    label: p.label,
    plan: entry.plan ?? null,
    credit: reading?.credit ?? null,
    observedAt: reading ? entry.observedAt : null,
    ageSeconds: reading ? Math.round((now - entry.observedAt) / 1000) : null,
    error: entry.error,
    headline: headline(windows)?.id ?? null,
    windows,
  };
}
