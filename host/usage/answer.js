// How a provider's answer becomes a reading or one of two errors. DESIGN.md「用量（wayne-usage）」
//
// 'login': the credentials are missing, expired or refused. Old figures are not shown (they would
//   read as current while nothing can update them); the message says what to do.
// 'failed': the network, a rate limit or the server. The last good reading stays on screen.

export class UsageError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

export const loginError = (message) => new UsageError('login', message);
export const failed = (message) => new UsageError('failed', message);

/**
 * GET (or POST) a JSON endpoint through io.http. 401/403 → login error with `refused` (the answer's
 * text on `.body`); 429 and other non-200 → failed. Returns the parsed body.
 */
export async function getJson(io, url, { headers, refused, timeoutMs = 20_000, method = 'GET', body } = {}) {
  let res;
  try { res = await io.http(url, { method, headers, body, timeoutMs }); }
  catch (error) { throw failed(`Network: ${error.message}`); }
  if (res.status === 401 || res.status === 403) throw Object.assign(loginError(refused), { body: res.text });
  if (res.status === 429) throw failed('Rate limited');
  if (res.status !== 200) throw failed(`HTTP ${res.status}`);
  try { return JSON.parse(res.text); }
  catch { throw failed('Answer is not JSON'); }
}

/** A JSON file's contents, or null when there is no such file. A broken file is a login problem. */
export async function readJsonFile(io, path, broken) {
  const text = await io.readFile(path);
  if (text == null) return null;
  try { return JSON.parse(text); }
  catch { throw loginError(broken); }
}

/** An ISO date or epoch seconds/milliseconds → epoch ms; null for missing, unreadable or the 1970 placeholder. */
export function toMs(value) {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
  const ms = Number.isFinite(n) ? (n > 1e12 ? n : n * 1000) : Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
