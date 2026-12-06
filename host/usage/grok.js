// Grok: the subscription's credit pool from the login the grok CLI keeps in ~/.grok/auth.json.
// Same route as Pulse's Providers/GrokUsageService.swift (Apache-2.0). DESIGN.md「用量（wayne-usage）」
// Checked 2026-12-06 against SuperGrok: a weekly period. Without `x-xai-token-auth: xai-grok-cli` the
// proxy answers 401 (or the enterprise shape).
import { failed, getJson, loginError, readJsonFile, toMs } from './answer.js';
import { kindOf } from '../../shared/usage-windows.js';

const BASE = 'https://cli-chat-proxy.grok.com/v1';
const RENEW = 'Login expired. Run grok once to renew it';

/** The unexpired login with the latest expiry; one with no expiry only as a last resort. */
export function pickKey(auth, now) {
  const entries = Object.values(auth ?? {}).filter((e) => typeof e?.key === 'string' && e.key);
  const dated = entries.filter((e) => toMs(e.expires_at) != null).sort((a, b) => toMs(b.expires_at) - toMs(a.expires_at));
  if (dated.length && toMs(dated[0].expires_at) > now) return dated[0].key;
  return entries.find((e) => toMs(e.expires_at) == null)?.key ?? null;
}

/** The current billing period as { start, end } in ms; `currentPeriod` says which one is current. */
function period(config) {
  const now = config?.currentPeriod ?? { start: config?.billingPeriodStart, end: config?.billingPeriodEnd };
  const start = toMs(now.start), end = toMs(now.end);
  return start != null && end != null && end > start ? { start, end } : null;
}

/** The billing answer's config → the pool's window, or null when no period is stated. */
export function poolWindow(config, now) {
  const p = period(config);
  if (!p) return null;
  const { start, end } = p;
  // An omitted percentage is a dropped zero (proto3), but only inside a running period.
  const percent = config.creditUsagePercent ?? (now >= start && now <= end ? 0 : null);
  if (percent == null) return null;
  const seconds = Math.round((end - start) / 1000);
  return { id: 'grok-pool', kind: kindOf(seconds), scope: null, used: Math.min(Math.max(percent / 100, 0), 1), seconds, reportsLength: true, resetsAt: end, exhausted: percent >= 100 };
}

export const grok = {
  id: 'grok',
  label: 'Grok',
  async read(io) {
    const auth = await readJsonFile(io, `${io.home}/.grok/auth.json`, '~/.grok/auth.json is not readable');
    if (!auth || !Object.keys(auth).length) return null; // never signed in, or signed out
    const key = pickKey(auth, io.now());
    if (!key) throw loginError(RENEW);
    const headers = { Authorization: `Bearer ${key}`, 'x-xai-token-auth': 'xai-grok-cli', Accept: 'application/json' };
    const body = await getJson(io, `${BASE}/billing?format=credits`, { headers, refused: RENEW, timeoutMs: 15_000 });
    const w = poolWindow(body.config, io.now());
    if (!w) throw failed('No billing period in the answer');
    // The plan is a second, optional call on a short budget: it must not hold back the figure.
    const settings = await getJson(io, `${BASE}/settings`, { headers, refused: RENEW, timeoutMs: 4_000 }).catch(() => null);
    return { plan: settings?.subscription_tier_display?.trim() || null, credit: null, windows: [w] };
  },
};
