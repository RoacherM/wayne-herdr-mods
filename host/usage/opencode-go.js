// OpenCode Go: the plan's rolling 5-hour, weekly and monthly limits.
// Same route as Pulse's Providers/OpenCodeGoUsageService.swift (Apache-2.0). DESIGN.md「用量（wayne-usage）」
// Key: `wayne-herdr-mods usage key opencode-go` (keychain), else OpenCode's own auth.json.
// Not checked live on this Mac (no key here on 2026-12-06): shapes from Pulse v1.19.0's parser.
import { failed, getJson, loginError, readJsonFile, toMs } from './answer.js';

const URL = 'https://opencode.ai/zen/go/v1/usage';
// A month is not thirty days (no start is reported): its length only orders the row, so no clock.
const SHAPES = [['rolling', 'fiveHour', 18_000, true], ['weekly', 'weekly', 604_800, true], ['monthly', 'monthly', 2_592_000, false]];

export function windowsFrom(body) {
  return SHAPES.flatMap(([key, kind, seconds, reportsLength]) => {
    const w = body?.usage?.[key];
    if (typeof w?.percent !== 'number') return [];
    return [{
      id: key, kind, scope: null, used: Math.min(Math.max(w.percent / 100, 0), 1), seconds, reportsLength,
      resetsAt: toMs(w.resetsAt), exhausted: String(w.status ?? 'ok').toLowerCase() !== 'ok',
    }];
  });
}

export const openCodeGo = {
  id: 'openCodeGo',
  label: 'OpenCode Go',
  async read(io) {
    const key = (await io.secret('opencode-go'))
      ?? (await readJsonFile(io, `${io.home}/.local/share/opencode/auth.json`, 'OpenCode auth.json is not readable'))?.['opencode-go']?.key;
    if (!key) return null;
    let body;
    try {
      body = await getJson(io, URL, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, refused: 'Key refused. Set it again: wayne-herdr-mods usage key opencode-go' });
    } catch (error) {
      // 403 EntitlementError: the key is fine, there is no Go plan on it.
      if (error.kind === 'login' && /EntitlementError/.test(error.body ?? '')) throw loginError('No OpenCode Go plan on this key');
      throw error;
    }
    const windows = windowsFrom(body);
    if (!windows.length) throw failed('No limits in the answer');
    return { plan: 'Go', credit: null, windows };
  },
};
