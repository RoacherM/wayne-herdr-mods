// Factory (Droid): the token-rate limits of the plan, standard and Core pools.
// Same route as Pulse's Providers/Profiled/FactoryUsageService.swift (Apache-2.0), which took the
// shapes from CodexBar (MIT). DESIGN.md「用量（wayne-usage）」
// Key: `wayne-herdr-mods usage key factory` (an fk-… API key, keychain). Only the newer billing
// (`usesTokenRateLimitsBilling`) is read; Pulse's reading on this Mac (2026-12-05) came from it.
// Not checked live here (no key on 2026-12-06).
import { failed, getJson, toMs } from './answer.js';

const BASE = 'https://api.factory.ai/api';
// A billing month is not thirty days: its length only orders the row, so no clock.
const SHAPES = [['fiveHour', 'fiveHour', 18_000, true], ['weekly', 'weekly', 604_800, true], ['monthly', 'monthly', 2_592_000, false]];

/** One pool's windows. A window whose end passed with no new one stated is gone, not 0%. */
function pool(p, scope, now) {
  return SHAPES.flatMap(([key, kind, seconds, reportsLength]) => {
    const w = p?.[key];
    if (!(typeof w?.usedPercent === 'number' && w.usedPercent >= 0)) return [];
    const end = toMs(w.windowEnd);
    const resetsAt = w.secondsRemaining > 0 ? now + w.secondsRemaining * 1000 : end != null && end > now ? end : null;
    if (resetsAt == null && end != null) return [];
    return [{
      id: `factory.${scope ? `${scope.toLowerCase()}.` : ''}${key}`, kind, scope, used: w.usedPercent / 100,
      seconds, reportsLength, resetsAt, exhausted: w.usedPercent >= 100,
    }];
  });
}

/** The limits answer → windows; Core only once it has something in it. null when not on this billing. */
export function windowsFrom(body, now) {
  if (body?.usesTokenRateLimitsBilling !== true || !body.limits) return null;
  const core = pool(body.limits.core, 'Core', now);
  return [...pool(body.limits.standard, null, now), ...(core.some((w) => w.used > 0 || w.resetsAt != null) ? core : [])];
}

/** Extra usage bought on top, when the account can use it or has some. */
function credit(body) {
  const cents = body?.extraUsageBalanceCents;
  return typeof cents === 'number' && cents >= 0 && (cents > 0 || body.extraUsageAllowed) ? `$${(cents / 100).toFixed(2)}` : null;
}

export const factory = {
  id: 'factory',
  label: 'Factory',
  async read(io) {
    const key = await io.secret('factory');
    if (!key) return null;
    const refused = 'Key refused. Set it again: wayne-herdr-mods usage key factory';
    const headers = { Authorization: `Bearer ${key}`, 'x-factory-client': 'web-app', Origin: 'https://app.factory.ai', Referer: 'https://app.factory.ai/', Accept: 'application/json' };
    // The plan name is optional: only a refused key stops the reading here.
    const me = await getJson(io, `${BASE}/app/auth/me`, { headers, refused }).catch((error) => { if (error.kind === 'login') throw error; return null; });
    const sub = me?.organization?.subscription;
    const tierText = typeof sub?.factoryTier === 'string' ? sub.factoryTier : '';
    const tier = tierText ? `${tierText[0].toUpperCase()}${tierText.slice(1)}` : null;
    const body = await getJson(io, `${BASE}/billing/limits`, { headers, refused });
    const windows = windowsFrom(body, io.now());
    if (!windows) throw failed('This account is on older Factory billing, which is not read yet');
    const extra = credit(body);
    if (!windows.length && !extra) throw failed('No limits in the answer');
    return { plan: sub?.orbSubscription?.plan?.name?.trim() || tier, credit: extra, windows };
  },
};
