// Antigravity: the Gemini (and third-party model) quota groups, from `agy -p /usage`.
// Same route as Pulse's AntigravityCLIUsage.swift (Apache-2.0). DESIGN.md「用量（wayne-usage）」
// Checked 2026-12-06 with agy 1.5.25: ~7 s, no model call (num_turns 0). An unused bucket reports
// reset_time 1970-01-01, which means "no clock yet", not "reset long ago".
// Not used, on purpose: the ~/.gemini OAuth token (Pulse's docs: using it breaks Antigravity's terms).
import { failed, loginError, toMs } from './answer.js';

const WINDOWS = { '5h': ['fiveHour', 18_000], daily: ['daily', 86_400], weekly: ['weekly', 604_800], monthly: ['monthly', 2_592_000] };

/** "5h" | "weekly" | "<n>h" | "<n>d" → [kind, seconds]; null when unknown. */
function windowOf(name) {
  if (WINDOWS[name]) return WINDOWS[name];
  const m = /^(\d+)([hd])$/.exec(String(name));
  return m ? ['other', Number(m[1]) * (m[2] === 'h' ? 3600 : 86_400)] : null;
}

/** agy's JSON answer → windows; one scope per model group ("Gemini Models" → "Gemini"). */
export function windowsFrom(answer) {
  const groups = answer?.command?.data?.groups ?? [];
  return groups.flatMap((g) => (g.buckets ?? []).flatMap((b) => {
    const shape = windowOf(b.window);
    if (!shape || typeof b.remaining_fraction !== 'number') return [];
    const left = Math.min(Math.max(b.remaining_fraction, 0), 1);
    return [{
      id: b.id ?? `${g.name}.${b.window}`, kind: shape[0], scope: String(g.name ?? '').replace(/\s*models$/i, '') || null,
      used: 1 - left, seconds: shape[1], reportsLength: true, resetsAt: toMs(b.reset_time), exhausted: left <= 0,
    }];
  }));
}

export const antigravity = {
  id: 'antigravity',
  label: 'Antigravity',
  async read(io) {
    // A do-nothing `open` first on PATH: a signed-out agy must not open a browser from a background check.
    const shim = `${io.dataDir}/usage-bin`;
    await io.writeFile(`${shim}/open`, '#!/bin/sh\nexit 0\n', 0o755);
    let r;
    try {
      r = await io.run('agy', ['-p', '/usage', '--output-format', 'json', '--log-file', '/dev/null'],
        { timeoutMs: 30_000, cwd: io.tmpDir, env: { PATH: `${shim}:${io.path}` } });
    } catch (error) {
      if (error.code === 'ENOENT') return null; // agy not installed
      throw failed(`agy: ${error.message}`);
    }
    let answer;
    try { answer = JSON.parse(r.stdout); } catch { answer = null; }
    if (r.code !== 0 || answer?.status !== 'SUCCESS') {
      const said = `${r.stderr}\n${r.stdout}`;
      // Only words about the person's login: "auth" alone also appears in offline errors (oauth2 hosts, TLS authorities).
      if (/not (signed|logged) in|sign.?in (first|required|again)|log.?in (first|required|again)|unauthenticated/i.test(said)) throw loginError('Not signed in. Run agy once to sign in');
      throw failed(`agy exited ${r.code}`);
    }
    const windows = windowsFrom(answer);
    if (!windows.length) throw failed('No quota in the answer');
    return { plan: null, credit: null, windows };
  },
};
