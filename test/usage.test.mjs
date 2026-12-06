import assert from 'node:assert/strict';
import test from 'node:test';
import { toMs } from '../host/usage/answer.js';
import { antigravity, windowsFrom as agyWindows } from '../host/usage/antigravity.js';
import { claude, planName, windowsFrom as claudeWindows } from '../host/usage/claude.js';
import { codex, windowsFrom as codexWindows } from '../host/usage/codex.js';
import { factory, windowsFrom as factoryWindows } from '../host/usage/factory.js';
import { grok, pickKey, poolWindow } from '../host/usage/grok.js';
import { openCodeGo, windowsFrom as openCodeWindows } from '../host/usage/opencode-go.js';
import { REFRESH_MS, refresh, report } from '../host/usage/report.js';
import { approximate, current, elapsedFraction, figure, forecast, headline, isSpent, kindOf, MAX_AGE_MS } from '../shared/usage-windows.js';
import { ago, note, span, state, windowName } from '../shared/usage-words.js';

const NOW = Date.parse('2026-12-06T10:00:00Z');
const H = 3_600_000;
const win = (over) => ({ id: 'w', kind: 'fiveHour', scope: null, used: 0.5, seconds: 18_000, reportsLength: true, resetsAt: NOW + 2.5 * H, exhausted: false, ...over });

/** A machine with nothing on it; tests add the files, programs and answers a case needs. */
function fakeIo({ files = {}, secrets = {}, answers = {}, run } = {}) {
  const asked = [];
  return {
    asked, home: '/h', dataDir: '/d', tmpDir: '/t', path: '/usr/bin', now: () => NOW,
    readFile: async (p) => files[p] ?? null,
    writeFile: async () => {},
    secret: async (name) => secrets[name] ?? null,
    run: run ?? (async () => ({ code: 44, stdout: '', stderr: '' })),
    http: async (url, opts) => {
      asked.push({ url, headers: opts.headers });
      const a = answers[url.split('?')[0]];
      if (!a) throw new Error(`unexpected ${url}`);
      return { status: a.status ?? 200, text: typeof a.body === 'string' ? a.body : JSON.stringify(a.body) };
    },
  };
}

// --- windows.js -------------------------------------------------------------------------------

test('figure never rounds away some or not-all, and survives NaN', () => {
  assert.deepEqual([0, 0.001, 0.004, 0.526, 0.996, 1, 1.4, -1, NaN].map(figure), [0, 1, 1, 53, 99, 100, 100, 0, 0]);
});

test('kindOf names windows from their measured length', () => {
  assert.deepEqual([18_000, 86_400, 604_800, 7 * 86_400 + 3600, 2_592_000, 3 * 86_400].map(kindOf), ['fiveHour', 'daily', 'weekly', 'weekly', 'monthly', 'other']);
});

test('elapsedFraction needs a reported length and a reset', () => {
  assert.equal(elapsedFraction(win(), NOW), 0.5);
  assert.equal(elapsedFraction(win({ reportsLength: false }), NOW), null);
  assert.equal(elapsedFraction(win({ resetsAt: null }), NOW), null);
  assert.equal(elapsedFraction(win({ resetsAt: NOW + 10 * H }), NOW), 0);
});

test('forecast: half used at half time lasts; ahead of pace runs out, with a time only inside 2 h', () => {
  assert.deepEqual(forecast(win({ used: 0.5 }), NOW), { runsOut: false, inMs: null });
  // 80% in 2.5 h → 0.32/h → the last 20% goes in 37.5 min, before the reset in 2.5 h.
  const f = forecast(win({ used: 0.8 }), NOW);
  assert.equal(f.runsOut, true);
  assert.ok(Math.abs(f.inMs - 0.625 * H) < 1);
  // 60% of a week in 3 days: runs out after ~2 days, before the reset, but outside the horizon.
  assert.deepEqual(forecast(win({ kind: 'weekly', seconds: 604_800, used: 0.6, resetsAt: NOW + 4 * 24 * H }), NOW), { runsOut: true, inMs: null });
});

test('forecast says nothing about a window barely open, without a clock, or already reset', () => {
  assert.equal(forecast(win({ used: 0.3, resetsAt: NOW + 4.9 * H }), NOW), null); // 2% elapsed
  assert.equal(forecast(win({ resetsAt: null }), NOW), null);
  assert.equal(forecast(win({ reportsLength: false }), NOW), null);
  assert.equal(forecast(win({ resetsAt: NOW - 1 }), NOW), null);
});

test('forecast: a full window has run out now; an unused one lasts', () => {
  assert.deepEqual(forecast(win({ used: 1 }), NOW), { runsOut: true, inMs: 0 });
  assert.deepEqual(forecast(win({ used: 0 }), NOW), { runsOut: false, inMs: null });
});

test('edges: lengths named exactly at 6, 8, 27 and 32 days; nothing outside', () => {
  const d = 86_400;
  assert.deepEqual([6 * d, 8 * d, 6 * d - 1, 8 * d + 1, 27 * d, 32 * d, 27 * d - 1, 32 * d + 1].map(kindOf),
    ['weekly', 'weekly', 'other', 'other', 'monthly', 'monthly', 'other', 'other']);
});

test('edges: a window with no length, or one second long', () => {
  assert.equal(elapsedFraction(win({ seconds: 0 }), NOW), null);
  assert.equal(elapsedFraction(win({ seconds: 1, resetsAt: NOW + 500 }), NOW), 0.5);
});

test('edges: forecast at the reset itself is nothing; a run-out exactly 2 h away still has its time', () => {
  assert.equal(forecast(win({ resetsAt: NOW }), NOW), null);
  // An 8-hour window, 2 h open, half used: the other half goes in exactly 2 h, before the reset in 6 h.
  assert.deepEqual(forecast(win({ seconds: 8 * 3600, used: 0.5, resetsAt: NOW + 6 * H }), NOW), { runsOut: true, inMs: 2 * H });
});

test('edges: isSpent by the provider\'s word or at exactly 100%', () => {
  assert.equal(isSpent(win({ used: 0.5, exhausted: true })), true);
  assert.equal(isSpent(win({ used: 1 })), true);
  assert.equal(isSpent(win({ used: 0.999 })), false);
});

test('edges: current keeps a reading exactly a day old, and drops a window resetting right now', () => {
  const reading = { observedAt: NOW - MAX_AGE_MS, windows: [win({ id: 'now', resetsAt: NOW }), win({ id: 'later' })] };
  assert.deepEqual(current(reading, NOW).windows.map((w) => w.id), ['later']);
});

test('headline is the fullest window, the first on a tie; null for none', () => {
  const a = win({ id: 'a', used: 0.7 }), b = win({ id: 'b', used: 0.9 }), c = win({ id: 'c', used: 0.9 });
  assert.equal(headline([a, b, c]).id, 'b');
  assert.equal(headline([]), null);
});

test('approximate rounds to quarters under an hour and halves above', () => {
  assert.deepEqual([5, 14, 15, 20, 37, 58, 67, 68, 80, 100].map((m) => approximate(m * 60_000)),
    ['under 15 min', 'under 15 min', 'about 15 min', 'about 15 min', 'about 30 min', 'about 1 h', 'about 1 h', 'about 1 h', 'about 1.5 h', 'about 1.5 h']);
});

test('current drops windows whose reset passed and readings older than a day', () => {
  const reading = { observedAt: NOW - H, windows: [win({ id: 'gone', resetsAt: NOW - 1 }), win({ id: 'open' }), win({ id: 'no-clock', resetsAt: null })] };
  assert.deepEqual(current(reading, NOW).windows.map((w) => w.id), ['open', 'no-clock']);
  assert.equal(current({ ...reading, observedAt: NOW - MAX_AGE_MS - 1 }, NOW), null);
});

test('toMs reads ISO, epoch seconds and milliseconds; the 1970 placeholder is no time', () => {
  assert.equal(toMs('2026-12-06T13:09:59.833931+00:00'), Date.parse('2026-12-06T13:09:59.833Z'));
  assert.equal(toMs(1796888984), 1796888984000);
  assert.equal(toMs('1796888984000'), 1796888984000);
  assert.equal(toMs('1970-01-01T00:00:00Z'), null);
  assert.equal(toMs(null), null);
  assert.equal(toMs('soon'), null);
});

// --- providers --------------------------------------------------------------------------------

const CLAUDE_USAGE = { // trimmed from the real answer, 2026-12-06
  five_hour: { utilization: 53.0, resets_at: '2026-12-06T13:09:59.833931+00:00' },
  limits: [
    { kind: 'session', group: 'session', percent: 53, severity: 'normal', resets_at: '2026-12-06T13:09:59.833931+00:00', scope: null, percent_precise: 52.7 },
    { kind: 'weekly_all', group: 'weekly', percent: 74, severity: 'normal', resets_at: '2026-12-09T12:59:59.833954+00:00', scope: null },
    { kind: 'weekly_scoped', group: 'weekly', percent: 88, severity: 'warning', resets_at: '2026-12-09T12:59:59.834117+00:00', scope: { model: { id: null, display_name: 'Fable' } } },
    { kind: 'mystery', group: 'other', percent: 5 },
  ],
};

test('claude: limits[] become windows; warning is not exhausted, a lock or a hard severity is', () => {
  const ws = claudeWindows(CLAUDE_USAGE);
  assert.deepEqual(ws.map((w) => [w.id, w.kind, w.scope, w.used, w.exhausted]), [
    ['claudeCode.session.all', 'fiveHour', null, 0.527, false],
    ['claudeCode.weekly_all.all', 'weekly', null, 0.74, false],
    ['claudeCode.weekly_scoped.Fable', 'weekly', 'Fable', 0.88, false],
  ]);
  assert.ok(ws.every((w) => w.reportsLength && w.seconds > 0));
  const odd = claudeWindows({ limits: [{ kind: 'seven_day_new', group: 'weekly', percent: 1 }, { kind: 'weekly_new', percent: 2 }] });
  assert.deepEqual(odd.map((w) => [w.kind, w.used]), [['weekly', 0.01], ['weekly', 0.02]]);
  const [locked] = claudeWindows({ limits: [{ ...CLAUDE_USAGE.limits[0], locked_reason: 'rate_limited' }] });
  assert.equal(locked.exhausted, true);
});

test('claude: severity is how close the limit is, not whether it is gone (live 2026-12-06: critical at 89.4%, no lock)', () => {
  const [critical] = claudeWindows({ limits: [{ kind: 'weekly_scoped', group: 'weekly', percent: 89, percent_precise: 89.4, severity: 'critical', locked_reason: null, resets_at: '2026-12-09T12:59:59Z', scope: { model: { display_name: 'Fable' } } }] });
  assert.equal(critical.exhausted, false);
});

test('claude: without limits[], the five_hour / seven_day pair', () => {
  const ws = claudeWindows({ five_hour: { utilization: 10, resets_at: '2026-12-06T13:00:00Z' }, seven_day: { utilization: 40, resets_at: null }, limits: [] });
  assert.deepEqual(ws.map((w) => [w.id, w.used, w.resetsAt, w.reportsLength, w.exhausted]),
    [['claudeCode.five_hour', 0.1, Date.parse('2026-12-06T13:00:00Z'), true, false], ['claudeCode.seven_day', 0.4, null, true, false]]);
  assert.equal(claudeWindows({ five_hour: { utilization: 100, locked_reason: 'limit' } })[0].exhausted, true);
});

test('claude: plan from the rate-limit tier', () => {
  assert.equal(planName('default_claude_max_5x', 'max'), 'Max 5x');
  assert.equal(planName('default_claude_max_20x'), 'Max 20x');
  assert.equal(planName('default_claude_pro'), 'Pro');
  assert.equal(planName(null, 'team_premium'), 'Team Premium');
  assert.equal(planName(null, null), null);
});

const claudeLogin = (expiresAt) => ({ claudeAiOauth: { accessToken: 'tok', expiresAt, rateLimitTier: 'default_claude_max_5x' } });
const keychainRun = (creds) => async (cmd) => (cmd === '/usr/bin/security' ? { code: 0, stdout: JSON.stringify(creds), stderr: '' } : { code: 1, stdout: '', stderr: '' });
const CLAUDE_URL = 'https://api.anthropic.com/api/oauth/usage';

test('claude.read: keychain login, the OAuth headers, plan and windows', async () => {
  const io = fakeIo({ run: keychainRun(claudeLogin(NOW + H)), answers: { [CLAUDE_URL]: { body: CLAUDE_USAGE } } });
  const r = await claude.read(io);
  assert.equal(r.plan, 'Max 5x');
  assert.equal(r.windows.length, 3);
  assert.equal(io.asked[0].headers.Authorization, 'Bearer tok');
  assert.equal(io.asked[0].headers['anthropic-beta'], 'oauth-2025-04-20');
});

test('claude.read: no login anywhere is "not set up"; an expired or refused one is a login error', async () => {
  assert.equal(await claude.read(fakeIo()), null);
  await assert.rejects(claude.read(fakeIo({ run: keychainRun(claudeLogin(NOW - 1)) })), { kind: 'login' });
  const refused = fakeIo({ run: keychainRun(claudeLogin(NOW + H)), answers: { [CLAUDE_URL]: { status: 401, body: '{}' } } });
  await assert.rejects(claude.read(refused), { kind: 'login', message: /Run claude/ });
  const limited = fakeIo({ run: keychainRun(claudeLogin(NOW + H)), answers: { [CLAUDE_URL]: { status: 429, body: '{}' } } });
  await assert.rejects(claude.read(limited), { kind: 'failed', message: 'Rate limited' });
});

test('claude.read: a locked, refusing or silent keychain is a failure (figures kept), not "not set up"', async () => {
  for (const code of [36, 51, 128]) {
    await assert.rejects(claude.read(fakeIo({ run: async () => ({ code, stdout: '', stderr: '' }) })), { kind: 'failed', message: new RegExp(`exit ${code}`) });
  }
  const silent = fakeIo({ run: async () => { throw Object.assign(new Error('timed out'), { killed: true }); } });
  await assert.rejects(claude.read(silent), { kind: 'failed', message: /did not answer/ });
});

test('claude.read: a keychain item printed as hex is read; a login without claudeAiOauth is not set up', async () => {
  const hex = Buffer.from(JSON.stringify(claudeLogin(NOW + H))).toString('hex');
  const io = fakeIo({ run: async () => ({ code: 0, stdout: `${hex}\n`, stderr: '' }), answers: { [CLAUDE_URL]: { body: CLAUDE_USAGE } } });
  assert.equal((await claude.read(io)).plan, 'Max 5x');
  assert.equal(await claude.read(fakeIo({ run: keychainRun({ mcpOAuth: {} }) })), null);
  await assert.rejects(claude.read(fakeIo({ run: async () => ({ code: 0, stdout: 'not json', stderr: '' }) })), { kind: 'login' });
});

test('claude.read: falls back to ~/.claude/.credentials.json', async () => {
  const io = fakeIo({ files: { '/h/.claude/.credentials.json': JSON.stringify(claudeLogin(NOW + H)) }, answers: { [CLAUDE_URL]: { body: CLAUDE_USAGE } } });
  assert.equal((await claude.read(io)).windows.length, 3);
});

const CODEX_USAGE = { // the real answer's shape, 2026-12-06
  plan_type: 'prolite',
  rate_limit: { allowed: true, limit_reached: false, primary_window: { used_percent: 70, limit_window_seconds: 604800, reset_after_seconds: 335601, reset_at: 1796888984 }, secondary_window: null },
  additional_rate_limits: null,
  credits: { has_credits: false, unlimited: false, balance: '0' },
  spend_control: { reached: false },
  rate_limit_reached_type: null,
};

test('codex: windows by measured length; a spent group marks only its fullest window', () => {
  assert.deepEqual(codexWindows(CODEX_USAGE).map((w) => [w.id, w.kind, w.used, w.resetsAt, w.reportsLength, w.exhausted]),
    [['codex.primary_window', 'weekly', 0.7, 1796888984000, true, false]]);
  const full = { used_percent: 100, limit_window_seconds: 18000, reset_at: 1796800000 };
  const tie = codexWindows({ rate_limit: { limit_reached: true, primary_window: full, secondary_window: full } });
  assert.deepEqual(tie.map((w) => w.exhausted), [true, false]);
  assert.deepEqual(codexWindows({ rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 0 } } }), []);
  assert.equal(codexWindows({ ...CODEX_USAGE, spend_control: { reached: true } })[0].exhausted, true);
  assert.equal(codexWindows({ ...CODEX_USAGE, rate_limit_reached_type: 'primary' })[0].exhausted, true);
  assert.equal(codexWindows({ ...CODEX_USAGE, rate_limit: { ...CODEX_USAGE.rate_limit, allowed: false } })[0].exhausted, true);
  const spent = codexWindows({
    ...CODEX_USAGE,
    rate_limit: { ...CODEX_USAGE.rate_limit, limit_reached: true, secondary_window: { used_percent: 100, limit_window_seconds: 18000, reset_at: 1796800000 } },
    additional_rate_limits: [{ limit_name: 'GPT-6', metered_feature: 'gpt6', rate_limit: { allowed: true, primary_window: { used_percent: 12, limit_window_seconds: 18000, reset_at: 1796800000 } } }],
  });
  assert.deepEqual(spent.map((w) => [w.id, w.scope, w.exhausted]), [
    ['codex.primary_window', null, false], ['codex.secondary_window', null, true], ['gpt6.primary_window', 'GPT-6', false],
  ]);
});

test('codex.read: account header, plan name, credits only when there are some; no ChatGPT login is not set up', async () => {
  const URL = 'https://chatgpt.com/backend-api/wham/usage';
  const files = { '/h/.codex/auth.json': JSON.stringify({ tokens: { access_token: 'a', account_id: 'acc' } }) };
  const io = fakeIo({ files, answers: { [URL]: { body: CODEX_USAGE } } });
  const r = await codex.read(io);
  assert.deepEqual([r.plan, r.credit], ['Pro 5x', null]);
  assert.equal(io.asked[0].headers['ChatGPT-Account-Id'], 'acc');
  const rich = await codex.read(fakeIo({ files, answers: { [URL]: { body: { ...CODEX_USAGE, credits: { balance: '2500.0000000000' } } } } }));
  assert.equal(rich.credit, '2500 credits');
  const half = await codex.read(fakeIo({ files, answers: { [URL]: { body: { ...CODEX_USAGE, credits: { balance: '0.5' } } } } }));
  assert.equal(half.credit, '0.5 credits');
  assert.equal((await codex.read(fakeIo({ files, answers: { [URL]: { body: { ...CODEX_USAGE, credits: undefined } } } }))).credit, null);
  const unlimited = await codex.read(fakeIo({ files, answers: { [URL]: { body: { ...CODEX_USAGE, credits: { balance: '9', unlimited: true } } } } }));
  assert.equal(unlimited.credit, null);
  assert.equal(await codex.read(fakeIo({ files: { '/h/.codex/auth.json': JSON.stringify({ OPENAI_API_KEY: 'sk' }) } })), null);
  await assert.rejects(codex.read(fakeIo({ files: { '/h/.codex/auth.json': '{' } })), { kind: 'login' });
});

test('grok: the unexpired login with the latest expiry', () => {
  const at = (h) => new Date(NOW + h * H).toISOString().replace('Z', '+00:00');
  assert.equal(pickKey({ a: { key: 'old', expires_at: at(1) }, b: { key: 'new', expires_at: at(3) } }, NOW), 'new');
  assert.equal(pickKey({ a: { key: 'gone', expires_at: at(-1) } }, NOW), null);
  assert.equal(pickKey({ a: { key: 'gone', expires_at: at(-1) }, b: { key: 'undated' } }, NOW), 'undated');
  assert.equal(pickKey({ a: { key: 'ending', expires_at: new Date(NOW).toISOString() } }, NOW), null);
  assert.equal(pickKey({ a: { key: '' }, b: { key: 7 } }, NOW), null);
  assert.equal(pickKey(null, NOW), null);
});

test('grok: the pool window; a dropped zero only inside the running period', () => {
  const config = { currentPeriod: { start: '2026-12-03T03:16:21.403+00:00', end: '2026-12-10T03:16:21.403+00:00' }, creditUsagePercent: 20.0 };
  const w = poolWindow(config, NOW);
  assert.deepEqual([w.kind, w.used, w.seconds, w.resetsAt, w.reportsLength], ['weekly', 0.2, 604_800, Date.parse('2026-12-10T03:16:21.403Z'), true]);
  const p = { currentPeriod: { start: '2026-12-03T00:00:00Z', end: '2026-12-10T00:00:00Z' } };
  assert.equal(poolWindow(p, Date.parse('2026-12-03T00:00:00Z')).used, 0);
  assert.equal(poolWindow(p, Date.parse('2026-12-10T00:00:00Z')).used, 0);
  assert.equal(poolWindow({ currentPeriod: { start: '2026-12-03T00:00:00Z', end: '2026-12-03T00:00:00Z' }, creditUsagePercent: 1 }, NOW), null);
  assert.equal(poolWindow({ currentPeriod: { start: '2026-12-03T00:00:00Z' }, creditUsagePercent: 1 }, NOW), null);
  assert.equal(poolWindow({ currentPeriod: { end: '2026-12-10T00:00:00Z' }, creditUsagePercent: 1 }, NOW), null);
  assert.equal(poolWindow({ ...config, creditUsagePercent: undefined }, NOW).used, 0);
  assert.equal(poolWindow({ ...config, creditUsagePercent: undefined }, Date.parse('2026-12-11T00:00:00Z')), null);
  assert.equal(poolWindow({ billingPeriodStart: '2026-12-03T00:00:00Z', billingPeriodEnd: '2027-01-02T00:00:00Z', creditUsagePercent: 100 }, NOW).exhausted, true);
  assert.equal(poolWindow({}, NOW), null);
});

test('grok.read: an empty auth.json (signed out) is not set up; only expired logins are a login error', async () => {
  assert.equal(await grok.read(fakeIo({ files: { '/h/.grok/auth.json': '{}' } })), null);
  const expired = { '/h/.grok/auth.json': JSON.stringify({ x: { key: 'k', expires_at: new Date(NOW - H).toISOString() } }) };
  await assert.rejects(grok.read(fakeIo({ files: expired })), { kind: 'login' });
});

test('grok.read: the CLI token header; the plan is optional', async () => {
  const BASE = 'https://cli-chat-proxy.grok.com/v1';
  const files = { '/h/.grok/auth.json': JSON.stringify({ x: { key: 'k', expires_at: new Date(NOW + H).toISOString() } }) };
  const io = fakeIo({ files, answers: { [`${BASE}/billing`]: { body: { config: { currentPeriod: { start: '2026-12-03T00:00:00Z', end: '2026-12-10T00:00:00Z' }, creditUsagePercent: 20 } } }, [`${BASE}/settings`]: { status: 500, body: '' } } });
  const r = await grok.read(io);
  assert.equal(r.plan, null);
  assert.equal(r.windows[0].used, 0.2);
  assert.equal(io.asked[0].headers['x-xai-token-auth'], 'xai-grok-cli');
});

const AGY = { // the real answer, 2026-12-06 (agy 1.5.25)
  status: 'SUCCESS',
  command: { name: 'usage', data: { groups: [
    { name: 'Gemini Models', buckets: [
      { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.8352819085121155, reset_time: '2026-12-13T03:23:54Z' },
      { id: 'gemini-5h', window: '5h', remaining_fraction: 0.6940346360206604, reset_time: '2026-12-06T13:23:54Z' }] },
    { name: 'Claude and GPT models', buckets: [
      { id: '3p-weekly', window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
      { id: '3p-5h', window: '5h', remaining_fraction: 0, reset_time: '2026-12-06T12:00:00Z' },
      { id: 'odd', window: 'fortnight', remaining_fraction: 1 }] }] } },
};

test('antigravity: remaining becomes used, groups become scopes, the 1970 reset is no clock', () => {
  assert.ok(agyWindows(AGY).every((w) => w.reportsLength));
  assert.deepEqual(agyWindows(AGY).map((w) => [w.id, w.kind, w.scope, Math.round(w.used * 100), w.resetsAt, w.exhausted]), [
    ['gemini-weekly', 'weekly', 'Gemini', 16, Date.parse('2026-12-13T03:23:54Z'), false],
    ['gemini-5h', 'fiveHour', 'Gemini', 31, Date.parse('2026-12-06T13:23:54Z'), false],
    ['3p-weekly', 'weekly', 'Claude and GPT', 0, null, false],
    ['3p-5h', 'fiveHour', 'Claude and GPT', 100, Date.parse('2026-12-06T12:00:00Z'), true],
  ]);
});

test('antigravity: <n>h / <n>d windows, a bucket with no id, an answer with no groups', () => {
  const ws = agyWindows({ command: { data: { groups: [{ name: 'Pro', buckets: [{ window: '36h', remaining_fraction: 0.5 }, { id: 'd', window: '3d', remaining_fraction: 1.2 }] }] } } });
  assert.deepEqual(ws.map((w) => [w.id, w.kind, w.seconds, w.scope, w.used]), [['Pro.36h', 'other', 129_600, 'Pro', 0.5], ['d', 'other', 259_200, 'Pro', 0]]);
  assert.deepEqual(agyWindows({ status: 'SUCCESS' }), []);
  const odd = agyWindows({ command: { data: { groups: [{ buckets: [{ id: 'n', window: '5h' }, { id: 'u', window: '5h', remaining_fraction: 0.25 }] }, { name: 'Empty' }] } } });
  assert.deepEqual(odd.map((w) => [w.id, w.scope, w.used]), [['u', null, 0.75]]);
});

test('antigravity.read: a failed run that is not about signing in keeps the figures (failed, not login)', async () => {
  const io = fakeIo({ run: async () => ({ code: 0, stdout: '{"status":"ERROR"}', stderr: '' }) });
  await assert.rejects(antigravity.read(io), { kind: 'failed' });
  const timeout = fakeIo({ run: async () => { throw Object.assign(new Error('timed out'), { killed: true }); } });
  await assert.rejects(antigravity.read(timeout), { kind: 'failed', message: /timed out/ });
});

test('antigravity.read: agy with a do-nothing open on PATH; missing agy is not set up; signed out is a login error', async () => {
  let seen;
  const io = fakeIo({ run: async (cmd, args, opts) => { seen = { cmd, args, opts }; return { code: 0, stdout: JSON.stringify(AGY), stderr: '' }; } });
  assert.equal((await antigravity.read(io)).windows.length, 4);
  assert.deepEqual([seen.cmd, seen.args.slice(0, 2), seen.opts.env.PATH], ['agy', ['-p', '/usage'], '/d/usage-bin:/usr/bin']);
  const missing = fakeIo({ run: async () => { throw Object.assign(new Error('spawn agy ENOENT'), { code: 'ENOENT' }); } });
  assert.equal(await antigravity.read(missing), null);
  const out = fakeIo({ run: async () => ({ code: 1, stdout: '', stderr: 'Please sign in first' }) });
  await assert.rejects(antigravity.read(out), { kind: 'login' });
  const offline = fakeIo({ run: async () => ({ code: 1, stdout: '', stderr: 'dial tcp: lookup oauth2.googleapis.com: no such host (certificate authority)' }) });
  await assert.rejects(antigravity.read(offline), { kind: 'failed' });
});

test('opencode go: three windows; the month has no clock; any status but ok is spent', () => {
  const ws = openCodeWindows({ usage: { rolling: { status: 'ok', percent: 0, resetsAt: '2026-12-06T15:00:00.000Z' }, weekly: { status: 'ok', percent: 89 }, monthly: { status: 'limited', percent: 44 } } });
  assert.deepEqual(ws.map((w) => [w.id, w.kind, w.used, w.reportsLength, w.exhausted]),
    [['rolling', 'fiveHour', 0, true, false], ['weekly', 'weekly', 0.89, true, false], ['monthly', 'monthly', 0.44, false, true]]);
});

test('opencode go.read: keychain key first; a 403 EntitlementError means no plan', async () => {
  const URL = 'https://opencode.ai/zen/go/v1/usage';
  assert.equal(await openCodeGo.read(fakeIo()), null);
  const io = fakeIo({ secrets: { 'opencode-go': 'k' }, answers: { [URL]: { status: 403, body: { error: { type: 'EntitlementError' } } } } });
  await assert.rejects(openCodeGo.read(io), { kind: 'login', message: /No OpenCode Go plan/ });
  const fromFile = fakeIo({ files: { '/h/.local/share/opencode/auth.json': JSON.stringify({ 'opencode-go': { key: 'f' } }) }, answers: { [URL]: { body: { usage: { weekly: { status: 'ok', percent: 10 } } } } } });
  assert.equal((await openCodeGo.read(fromFile)).windows[0].used, 0.1);
  assert.equal(fromFile.asked[0].headers.Authorization, 'Bearer f');
});

test('factory: pools; Core only when used; a window whose end passed with no new one is gone', () => {
  const body = { usesTokenRateLimitsBilling: true, limits: {
    standard: { fiveHour: { usedPercent: 0, secondsRemaining: 3600 }, weekly: { usedPercent: 5, windowEnd: Math.round((NOW + 24 * H) / 1000) }, monthly: { usedPercent: 100, windowEnd: NOW - 1 } },
    core: { fiveHour: { usedPercent: 0 }, weekly: { usedPercent: 0 } },
  } };
  assert.deepEqual(factoryWindows(body, NOW).map((w) => [w.id, w.used, w.resetsAt, w.reportsLength, w.exhausted]),
    [['factory.fiveHour', 0, NOW + H, true, false], ['factory.weekly', 0.05, NOW + 24 * H, true, false]]);
  const edge = factoryWindows({ usesTokenRateLimitsBilling: true, limits: { standard: {
    fiveHour: { usedPercent: 100, secondsRemaining: 0, windowEnd: NOW + H }, weekly: { usedPercent: 1, windowEnd: NOW }, monthly: { usedPercent: 3 },
  } } }, NOW);
  assert.deepEqual(edge.map((w) => [w.id, w.resetsAt, w.exhausted, w.reportsLength]), [['factory.fiveHour', NOW + H, true, true], ['factory.monthly', null, false, false]]);
  assert.equal(factoryWindows({ usesTokenRateLimitsBilling: true }, NOW), null);
  body.limits.core.weekly.usedPercent = 20;
  assert.deepEqual(factoryWindows(body, NOW).slice(2).map((w) => [w.id, w.scope]), [['factory.core.fiveHour', 'Core'], ['factory.core.weekly', 'Core']]);
  assert.equal(factoryWindows({ usesTokenRateLimitsBilling: false }, NOW), null);
});

test('factory.read: key from the keychain, web-app headers, plan from auth/me', async () => {
  const BASE = 'https://api.factory.ai/api';
  assert.equal(await factory.read(fakeIo()), null);
  const io = fakeIo({ secrets: { factory: 'fk-1' }, answers: {
    [`${BASE}/app/auth/me`]: { body: { organization: { subscription: { factoryTier: 'max', orbSubscription: { plan: { name: 'Factory Max Plan' } } } } } },
    [`${BASE}/billing/limits`]: { body: { usesTokenRateLimitsBilling: true, extraUsageBalanceCents: 0, extraUsageAllowed: true, limits: { standard: { weekly: { usedPercent: 5, secondsRemaining: 60 } } } } },
  } });
  const r = await factory.read(io);
  assert.deepEqual([r.plan, r.credit, r.windows.length], ['Factory Max Plan', '$0.00', 1]);
  const limits = { usesTokenRateLimitsBilling: true, limits: { standard: { weekly: { usedPercent: 5, secondsRemaining: 60 } } } };
  const credits = async (extra) => (await factory.read(fakeIo({ secrets: { factory: 'fk-1' }, answers: {
    [`${BASE}/app/auth/me`]: { body: { organization: { subscription: { factoryTier: 'pro' } } } },
    [`${BASE}/billing/limits`]: { body: { ...limits, ...extra } },
  } })));
  assert.deepEqual([(await credits({})).credit, (await credits({})).plan], [null, 'Pro']);
  assert.equal((await credits({ extraUsageBalanceCents: 1250 })).credit, '$12.50');
  assert.equal((await credits({ extraUsageBalanceCents: 0, extraUsageAllowed: false })).credit, null);
  assert.equal((await credits({ extraUsageBalanceCents: 1 })).credit, '$0.01');
  const meDown = fakeIo({ secrets: { factory: 'fk-1' }, answers: { [`${BASE}/app/auth/me`]: { status: 500, body: '' }, [`${BASE}/billing/limits`]: { body: limits } } });
  assert.deepEqual([(await factory.read(meDown)).plan, (await factory.read(meDown)).windows.length], [null, 1]);
  const refused = fakeIo({ secrets: { factory: 'fk-1' }, answers: { [`${BASE}/app/auth/me`]: { status: 401, body: '' } } });
  await assert.rejects(factory.read(refused), { kind: 'login' });
  const oddTier = fakeIo({ secrets: { factory: 'fk-1' }, answers: { [`${BASE}/app/auth/me`]: { body: { organization: { subscription: { factoryTier: 3 } } } }, [`${BASE}/billing/limits`]: { body: limits } } });
  assert.equal((await factory.read(oddTier)).plan, null);
  assert.equal(io.asked[0].headers['x-factory-client'], 'web-app');
});

test('answers missing their parts give no windows, never a crash', () => {
  assert.deepEqual(codexWindows({}), []);
  assert.deepEqual(codexWindows({ rate_limit: { primary_window: null }, additional_rate_limits: [{ metered_feature: 'm' }] }), []);
  assert.equal(poolWindow(undefined, NOW), null);
  assert.equal(pickKey({ a: null }, NOW), null);
  assert.deepEqual(agyWindows(null), []);
  assert.deepEqual(openCodeWindows(null), []);
  assert.deepEqual(openCodeWindows({ usage: { rolling: null } }), []);
  assert.equal(factoryWindows(null, NOW), null);
  const [noModel] = claudeWindows({ limits: [{ kind: 'weekly_scoped', group: 'weekly', percent: 9, scope: { model: null } }] });
  assert.deepEqual([noModel.id, noModel.scope], ['claudeCode.weekly_scoped.all', null]);
});

// --- report.js --------------------------------------------------------------------------------

const provider = (id, read) => ({ id, label: id.toUpperCase(), read });
const READING = { plan: 'P', credit: null, windows: [win({ id: 'a', used: 0.2 }), win({ id: 'b', used: 0.45 })] };

test('refresh asks each provider once per REFRESH_MS and leaves out the ones not set up', async () => {
  let calls = 0;
  const ps = [provider('one', async () => { calls++; return READING; }), provider('none', async () => null)];
  const io = fakeIo();
  const first = await refresh(io, { accounts: {} }, ps);
  assert.deepEqual(Object.keys(first.accounts), ['one']);
  assert.equal(first.accounts.one.observedAt, NOW);
  await refresh(io, first, ps);
  assert.equal(calls, 1);
  const later = { ...io, now: () => NOW + REFRESH_MS };
  await refresh(later, first, ps);
  assert.equal(calls, 2);
});

test('refresh asks again inside REFRESH_MS once a window in the last reading has reset', async () => {
  let calls = 0;
  const ps = [provider('one', async () => { calls++; return { ...READING, windows: [win({ resetsAt: NOW + 30_000 })] }; })];
  const first = await refresh(fakeIo(), { accounts: {} }, ps);
  await refresh({ ...fakeIo(), now: () => NOW + 20_000 }, first, ps);
  assert.equal(calls, 1);
  await refresh({ ...fakeIo(), now: () => NOW + 30_000 }, first, ps);
  assert.equal(calls, 2);
});

test('refresh: a keychain that will not answer keeps the last figures', async () => {
  const ok = await refresh(fakeIo(), { accounts: {} }, [openCodeGo].map((p) => ({ ...p, read: async () => READING })));
  const locked = { ...fakeIo(), now: () => NOW + REFRESH_MS, secret: async () => { throw new Error('Keychain not readable now (security exit 36)'); } };
  const next = await refresh(locked, ok, [openCodeGo]);
  assert.equal(next.accounts.openCodeGo.windows.length, 2);
  assert.deepEqual(next.accounts.openCodeGo.error, { kind: 'failed', message: 'Keychain not readable now (security exit 36)' });
});

test('refresh keeps the last figures through a failure, and drops them on a login error', async () => {
  const ok = await refresh(fakeIo(), { accounts: {} }, [provider('x', async () => READING)]);
  const io = { ...fakeIo(), now: () => NOW + REFRESH_MS };
  const failedOnce = await refresh(io, ok, [provider('x', async () => { throw Object.assign(new Error('HTTP 503'), { kind: 'failed' }); })]);
  assert.equal(failedOnce.accounts.x.windows.length, 2);
  assert.equal(failedOnce.accounts.x.observedAt, NOW);
  assert.deepEqual(failedOnce.accounts.x.error, { kind: 'failed', message: 'HTTP 503' });
  const loggedOut = await refresh(io, ok, [provider('x', async () => { throw Object.assign(new Error('Run claude'), { kind: 'login' }); })]);
  assert.deepEqual([loggedOut.accounts.x.windows, loggedOut.accounts.x.observedAt, loggedOut.accounts.x.plan], [[], null, 'P']);
  const bug = await refresh(io, ok, [provider('x', async () => { throw new TypeError('x is undefined'); })]);
  assert.deepEqual(bug.accounts.x.error, { kind: 'failed', message: 'x is undefined' });
});

test('report: fixed provider order, figure, clock, verdict and headline per account', async () => {
  const cache = await refresh(fakeIo(), { accounts: {} }, [provider('b', async () => READING), provider('a', async () => READING)]);
  const r = report(cache, NOW + 60_000, [provider('a'), provider('b'), provider('c')]);
  assert.deepEqual(r.accounts.map((a) => a.id), ['a', 'b']);
  const [a] = r.accounts;
  assert.deepEqual([a.label, a.plan, a.ageSeconds, a.headline, a.error], ['A', 'P', 60, 'b', null]);
  assert.deepEqual(a.windows.map((w) => [w.id, w.percent, w.spent, w.forecast.runsOut]), [['a', 20, false, false], ['b', 45, false, false]]);
  assert.ok(Math.abs(a.windows[0].elapsed - (0.5 + 1 / 300)) < 1e-9);
});

test('refresh and report start from a cache with nothing in it; a first login error keeps no plan', async () => {
  const loggedOut = await refresh(fakeIo(), {}, [provider('x', async () => { throw Object.assign(new Error('Run claude'), { kind: 'login' }); })]);
  assert.equal(loggedOut.version, 1);
  assert.equal(loggedOut.accounts.x.plan, null);
  assert.deepEqual(report({}, NOW, [provider('x')]), { generatedAt: NOW, accounts: [] });
});

test('report: a login error shows no figures and no age', () => {
  const cache = { accounts: { a: { plan: 'P', credit: null, windows: [], observedAt: null, askedAt: NOW, error: { kind: 'login', message: 'Run claude' } } } };
  const [a] = report(cache, NOW, [provider('a')]).accounts;
  assert.deepEqual([a.windows, a.observedAt, a.ageSeconds, a.headline, a.error.kind], [[], null, null, null, 'login']);
});

// --- words.js ---------------------------------------------------------------------------------

test('words: window names, spans and the line beside the figure', () => {
  assert.equal(windowName({ kind: 'weekly', scope: 'Fable' }), 'Weekly · Fable');
  assert.equal(windowName({ kind: 'other', seconds: 3 * 86_400 }), '3-day');
  assert.equal(windowName({ kind: 'other', seconds: 36 * 3600 }), '36-hour');
  assert.equal(windowName({ kind: 'other', seconds: 86_400 }), '1-day');
  assert.equal(windowName({ kind: 'other', seconds: 600 }), '1-hour');
  assert.deepEqual([0, 45_000, 60_000, 45 * 60_000, H, 2 * H, 151 * 60_000, 24 * H, 74 * H].map(span), ['<1m', '<1m', '1m', '45m', '1h', '2h', '2h 31m', '1d', '3d 2h']);
  const at = (over) => ({ resetsAt: NOW + 2 * H, spent: false, forecast: { runsOut: false, inMs: null }, ...over });
  assert.equal(note(at(), NOW), 'Resets in 2h');
  assert.equal(note(at({ forecast: { runsOut: true, inMs: 40 * 60_000 } }), NOW), 'Runs out in about 45 min');
  assert.equal(note(at({ forecast: { runsOut: true, inMs: null } }), NOW), 'Runs out before reset · resets in 2h');
  assert.equal(note(at({ spent: true }), NOW), 'Used up · resets in 2h');
  assert.equal(note(at({ resetsAt: null, forecast: null }), NOW), '');
  assert.deepEqual([state(at()), state(at({ forecast: { runsOut: true } })), state(at({ spent: true }))], ['ok', 'hot', 'spent']);
  assert.equal(note(at({ spent: true, resetsAt: NOW - 1 }), NOW), 'Used up');
  assert.equal(note(at({ resetsAt: NOW }), NOW), '');
});

test('words: how long ago a reading was taken', () => {
  assert.deepEqual([null, 0, 59, 60, 3599, 3600, 7300].map(ago), ['', 'just now', 'just now', '1m ago', '59m ago', '1h ago', '2h ago']);
});

test('report leaves out a window that has not started (nothing used, no clock)', () => {
  const cache = { accounts: { a: { plan: null, credit: null, observedAt: NOW, askedAt: NOW, error: null, windows: [
    win({ id: 'idle', used: 0, resetsAt: null }), win({ id: 'fresh', used: 0 }), win({ id: 'used', used: 0.1, resetsAt: null }),
  ] } } };
  assert.deepEqual(report(cache, NOW, [provider('a')]).accounts[0].windows.map((w) => w.id), ['fresh', 'used']);
});

test('report keeps a 0% window with no clock when the provider says it is locked', () => {
  const cache = { accounts: { a: { plan: null, credit: null, observedAt: NOW, askedAt: NOW, error: null, windows: [win({ id: 'locked', used: 0, resetsAt: null, exhausted: true })] } } };
  assert.deepEqual(report(cache, NOW, [provider('a')]).accounts[0].windows.map((w) => w.id), ['locked']);
});
