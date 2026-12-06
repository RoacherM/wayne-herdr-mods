// Codex: the ChatGPT plan's limits from the login Codex keeps in ~/.codex/auth.json.
// Same route as Pulse's Providers/CodexUsageService.swift (Apache-2.0). DESIGN.md「用量（wayne-usage）」
// Checked 2026-12-06 against a Pro 5x ("prolite") account: one weekly primary_window, no secondary.
import { failed, getJson, readJsonFile, toMs } from './answer.js';
import { kindOf } from '../../shared/usage-windows.js';

const URL = 'https://chatgpt.com/backend-api/wham/usage';
const PLANS = { free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', prolite: 'Pro 5x', team: 'Team', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' };
const SLOTS = ['primary_window', 'secondary_window'];

/** One rate-limit group → its windows. When the group is spent, only its fullest window is marked so. */
function group(limit, idOf, scope, spent) {
  const windows = SLOTS.flatMap((slot) => {
    const w = limit?.[slot];
    if (typeof w?.used_percent !== 'number' || !(w.limit_window_seconds > 0)) return [];
    return [{
      id: idOf(slot), kind: kindOf(w.limit_window_seconds), scope, used: w.used_percent / 100,
      seconds: w.limit_window_seconds, reportsLength: true, resetsAt: toMs(w.reset_at), exhausted: false,
    }];
  });
  if (spent && windows.length) windows.reduce((a, b) => (b.used > a.used ? b : a)).exhausted = true;
  return windows;
}

const groupSpent = (limit) => limit?.limit_reached === true || limit?.allowed === false;

/** The usage answer → windows, the main group first, then per-model limits. */
export function windowsFrom(body) {
  const main = group(body.rate_limit, (slot) => `codex.${slot}`, null,
    groupSpent(body.rate_limit) || body.rate_limit_reached_type != null || body.spend_control?.reached === true);
  const extra = (body.additional_rate_limits ?? []).flatMap((x) =>
    group(x.rate_limit, (slot) => `${x.metered_feature}.${slot}`, x.limit_name ?? null, groupSpent(x.rate_limit)));
  return [...main, ...extra];
}

/** Credits left, when there are any to show: "12.5 credits". */
function credit(c) {
  const n = Number(c?.balance);
  return c && !c.unlimited && n > 0 ? `${Math.round(n * 100) / 100} credits` : null;
}

export const codex = {
  id: 'codex',
  label: 'Codex',
  async read(io) {
    const auth = await readJsonFile(io, `${io.home}/.codex/auth.json`, '~/.codex/auth.json is not readable');
    const token = auth?.tokens?.access_token;
    if (!token) return null; // not signed in with ChatGPT (an API key has no plan limits)
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    if (auth.tokens.account_id) headers['ChatGPT-Account-Id'] = auth.tokens.account_id;
    const body = await getJson(io, URL, { headers, refused: 'Login expired. Run codex once to renew it' });
    const windows = windowsFrom(body);
    if (!windows.length) throw failed('No limits in the answer');
    return { plan: PLANS[body.plan_type] ?? body.plan_type ?? null, credit: credit(body.credits), windows };
  },
};
