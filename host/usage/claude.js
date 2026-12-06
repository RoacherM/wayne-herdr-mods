// Claude Code: the subscription's limits from the OAuth login Claude Code keeps in the keychain.
// Same route as Pulse's Providers/ClaudeCodeUsageService.swift (Apache-2.0). DESIGN.md「用量（wayne-usage）」
// Checked 2026-12-06 against a Max 5x account: `limits[]` carries session / weekly_all / weekly_scoped.
// The token is never refreshed here: refreshing rotates it under Claude Code, which keeps the only copy.
import { failed, getJson, loginError, readJsonFile, toMs } from './answer.js';
import { readKeychain } from './io.js';

const URL = 'https://api.anthropic.com/api/oauth/usage';
const KEYCHAIN = 'Claude Code-credentials';
/** A limit's window: session is the 5-hour one, weekly_all / weekly_scoped (group "weekly") the 7-day ones. */
const limitWindow = (l) => (l.kind === 'session' ? ['fiveHour', 18_000]
  : l.group === 'weekly' || String(l.kind).startsWith('weekly') ? ['weekly', 604_800] : []);
const RENEW = 'Login expired. Run claude once to renew it';

/**
 * Claude Code's saved login: the keychain item, else ~/.claude/.credentials.json; null when neither
 * exists. A locked or refusing keychain is a failure (the last figures stay), not "not set up".
 */
async function login(io) {
  let text;
  try { text = await readKeychain(io, ['-s', KEYCHAIN]); }
  catch (error) { throw failed(error.message); }
  if (text == null) return readJsonFile(io, `${io.home}/.claude/.credentials.json`, '~/.claude/.credentials.json is not readable');
  // security -w prints the item as hex when it is not all printable text; JSON never starts with a hex digit.
  if (/^([0-9a-f]{2})+$/.test(text)) text = Buffer.from(text, 'hex').toString('utf8');
  try { return JSON.parse(text); } catch { throw loginError('Keychain login is not readable'); }
}

/** "default_claude_max_5x" → "Max 5x"; else the subscription type, capitalised. */
export function planName(tier, subscription) {
  const t = String(tier ?? '').toLowerCase();
  const base = ['enterprise', 'team', 'max', 'pro', 'free'].find((p) => t.includes(p));
  if (base) {
    const times = t.match(/_(\d+)x\b/)?.[1];
    return `${base[0].toUpperCase()}${base.slice(1)}${times ? ` ${times}x` : ''}`;
  }
  return subscription ? String(subscription).replace(/(^|_)(\w)/g, (_, s, c) => `${s ? ' ' : ''}${c.toUpperCase()}`) : null;
}

/** One entry of `limits[]` → its window; [] for a kind not known here. */
function limitEntry(l) {
  const [kind, seconds] = limitWindow(l);
  const percent = l.percent_precise ?? l.percent;
  if (!kind || typeof percent !== 'number') return [];
  const scope = l.scope?.model?.display_name ?? null;
  return [{
    id: `claudeCode.${l.kind}.${scope ?? 'all'}`, kind, scope, used: percent / 100, seconds, reportsLength: true,
    resetsAt: toMs(l.resets_at),
    // Only a lock says it is gone. `severity` (normal → warning → critical) is how close it is: live on
    // 2026-12-06 a window read critical at 89.4% with no lock. Pulse reads any severity past warning as gone.
    // At 100% it counts as gone anyway (isSpent).
    exhausted: l.locked_reason != null,
  }];
}

/** The usage answer → windows. `limits[]` when present, else the older five_hour / seven_day pair. */
export function windowsFrom(body) {
  if (Array.isArray(body.limits) && body.limits.length) return body.limits.flatMap(limitEntry);
  return [['five_hour', 'fiveHour', 18_000], ['seven_day', 'weekly', 604_800]].flatMap(([key, kind, seconds]) => {
    const w = body[key];
    if (typeof w?.utilization !== 'number') return [];
    return [{ id: `claudeCode.${key}`, kind, scope: null, used: w.utilization / 100, seconds, reportsLength: true, resetsAt: toMs(w.resets_at), exhausted: w.locked_reason != null }];
  });
}

export const claude = {
  id: 'claudeCode',
  label: 'Claude Code',
  async read(io) {
    const creds = await login(io);
    if (!creds) return null;
    const oauth = creds.claudeAiOauth;
    if (!oauth) return null; // an API-key or MCP-only setup: no subscription to show
    if (!oauth.accessToken) throw loginError('No Claude login. Run claude and sign in');
    if (oauth.expiresAt && oauth.expiresAt <= io.now()) throw loginError(RENEW);
    const body = await getJson(io, URL, {
      refused: RENEW,
      headers: { Authorization: `Bearer ${oauth.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'claude-cli (external, cli)', Accept: 'application/json' },
    });
    const windows = windowsFrom(body);
    if (!windows.length) throw failed('No limits in the answer');
    return { plan: planName(oauth.rateLimitTier, oauth.subscriptionType), credit: null, windows };
  },
};
