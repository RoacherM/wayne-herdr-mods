// The iOS Usage tab's words and rows (ios/src/usage.ts, DESIGN.md「手机上的用量（2026-12-06）」).
import assert from 'node:assert/strict';
import test from 'node:test';
import { accountNote, asOf, planText, providerIcon, STALE_SECONDS, usageBanner, usageEmpty, windowRow } from '../ios/src/usage.ts';

const NOW = Date.parse('2026-12-06T10:00:00Z');
const H = 3_600_000;
const w = (over) => ({ id: 'w', kind: 'weekly', scope: null, used: 0.74, seconds: 604_800, resetsAt: NOW + 73 * H, percent: 74, spent: false, elapsed: 0.566, forecast: { runsOut: true, inMs: null }, ...over });
const account = (over) => ({ id: 'claudeCode', label: 'Claude Code', plan: 'Max 5x', credit: null, observedAt: NOW, ageSeconds: 3, error: null, windows: [w()], ...over });

test('a window row: name, figure, fill, clock, the Mac\'s wording, and one VoiceOver label with all of it', () => {
  const r = windowRow(w({ scope: 'Fable' }), NOW);
  assert.deepEqual([r.name, r.percent, r.fill, r.elapsed, r.tone], ['Weekly · Fable', '74%', 0.74, 0.566, 'hot']);
  assert.equal(r.note, 'Runs out before reset · resets in 3d 1h');
  assert.equal(r.label, 'Weekly · Fable, 74% used, 57% of its time gone, Runs out before reset · resets in 3d 1h');
});

test('a window row: no clock, no clock words; used up and all well have their tones; the fill stays in 0…1', () => {
  const r = windowRow(w({ kind: 'monthly', elapsed: null, resetsAt: null, forecast: null, used: 0.44, percent: 44 }), NOW);
  assert.deepEqual([r.elapsed, r.note, r.tone, r.label], [null, '', 'ok', 'Monthly, 44% used']);
  assert.equal(windowRow(w({ used: 1.2, percent: 100, spent: true }), NOW).tone, 'spent');
  assert.equal(windowRow(w({ used: 1.2, percent: 100, spent: true }), NOW).fill, 1);
  assert.equal(windowRow(w({ used: 0.2, forecast: { runsOut: false, inMs: null } }), NOW).tone, 'ok');
});

test('a card\'s last line: a login to renew (amber, alone); a failure, with the age when figures are kept; or the age when old', () => {
  assert.deepEqual(accountNote(account({ windows: [], error: { kind: 'login', message: 'Login expired. Run claude once to renew it' } })),
    { text: 'Login expired. Run claude once to renew it', tone: 'warn' });
  assert.deepEqual(accountNote(account({ ageSeconds: 1500, error: { kind: 'failed', message: 'Rate limited' } })), { text: 'Rate limited · Updated 25m ago', tone: 'muted' });
  assert.deepEqual(accountNote(account({ ageSeconds: 5, error: { kind: 'failed', message: 'Rate limited' } })), { text: 'Rate limited', tone: 'muted' });
  assert.deepEqual(accountNote(account({ windows: [], ageSeconds: null, error: { kind: 'failed', message: 'HTTP 503' } })), { text: 'HTTP 503', tone: 'muted' });
  assert.deepEqual(accountNote(account({ ageSeconds: STALE_SECONDS })), { text: 'Updated 10m ago', tone: 'muted' });
  assert.equal(accountNote(account({ ageSeconds: STALE_SECONDS - 1 })), null);
  assert.equal(accountNote(account({ ageSeconds: null })), null);
});

test('plan and icon per provider', () => {
  assert.equal(planText(account({ plan: 'Pro 5x', credit: '12.5 credits' })), 'Pro 5x · 12.5 credits');
  assert.equal(planText(account({ plan: null })), '');
  assert.deepEqual(['claudeCode', 'codex', 'antigravity', 'grok', 'openCodeGo', 'factory', 'next'].map(providerIcon),
    ['claude', 'codex', 'antigravity', 'grok', 'opencode', 'droid', 'agent']);
});

test('the empty tab says the link first, then an older Mac, then the Mac\'s error, then nothing signed in; "" while loading', () => {
  const report = { generatedAt: NOW, accounts: [] };
  assert.equal(usageEmpty({ status: 'offline', report: null, error: '' }), 'Offline');
  assert.equal(usageEmpty({ status: 'error', problem: 'Mac removed this phone', report: null, error: '' }), 'Mac removed this phone');
  assert.equal(usageEmpty({ status: 'error', report: null, error: '' }), "Can't connect");
  assert.equal(usageEmpty({ status: 'connecting', report: null, error: '' }), 'Connecting…');
  assert.equal(usageEmpty({ status: 'ready', report: null, error: '未知方法 usage.cached' }), 'Update wayne-herdr-mods on this Mac');
  assert.equal(usageEmpty({ status: 'ready', report: null, error: 'Timed out' }), 'Timed out');
  assert.equal(usageEmpty({ status: 'ready', report, error: '' }), 'No coding plans signed in on this Mac');
  assert.equal(usageEmpty({ status: 'ready', report: null, error: '' }), '');
  assert.equal(usageEmpty({ status: 'offline', report: { generatedAt: NOW, accounts: [account()] }, error: '' }), '');
});

// --- the phone's own clock (the review's two blockers, 2026-12-06) ---------------------------------

const raw = (over) => ({ id: 'w', kind: 'fiveHour', scope: null, used: 0.85, seconds: 18_000, reportsLength: true, resetsAt: NOW + H, exhausted: false, ...over });
const saved = (over) => ({ generatedAt: NOW, accounts: [account({ observedAt: NOW - 2000, ageSeconds: 2, windows: [raw()], ...over })] });

test('a saved report read hours later: a window that has reset is gone, the age grows, the clock and verdict are worked out again', () => {
  const later = asOf(saved(), NOW + 4 * H);
  assert.deepEqual(later.accounts[0].windows, []);
  assert.equal(later.accounts[0].ageSeconds, 4 * 3600 + 2);
  assert.deepEqual(accountNote(later.accounts[0]), { text: 'Updated 4h ago', tone: 'muted' });
  const soon = asOf(saved({ windows: [raw({ resetsAt: NOW + 3 * H, seconds: 18_000 })] }), NOW + H);
  const [w] = soon.accounts[0].windows;
  assert.deepEqual([w.percent, w.elapsed, w.spent], [85, 0.6, false]);
  assert.equal(soon.accounts[0].ageSeconds, 3602);
});

test('a saved report over a day old shows no figures; an account with only an error stays as it was', () => {
  assert.deepEqual(asOf(saved(), NOW + 25 * H).accounts[0].windows, []);
  assert.equal(asOf(saved(), NOW + 25 * H).accounts[0].ageSeconds, null);
  const onlyError = saved({ observedAt: null, ageSeconds: null, windows: [], error: { kind: 'login', message: 'Run claude' } });
  assert.deepEqual(asOf(onlyError, NOW + H).accounts[0], onlyError.accounts[0]);
});

test('with figures on screen, the top line still says offline, no connection, or why the last refresh failed', () => {
  assert.equal(usageBanner({ status: 'offline', error: '', hasFigures: true }), 'Offline');
  assert.equal(usageBanner({ status: 'error', problem: 'Mac removed this phone', error: '', hasFigures: true }), 'Mac removed this phone');
  assert.equal(usageBanner({ status: 'ready', error: 'Timed out', hasFigures: true }), "Couldn't refresh: Timed out");
  assert.equal(usageBanner({ status: 'ready', error: '', hasFigures: true }), '');
  assert.equal(usageBanner({ status: 'connecting', error: '', hasFigures: true }), '');
  assert.equal(usageBanner({ status: 'offline', error: '', hasFigures: false }), ''); // the empty state says it
});

test('an account with nothing to show says so, instead of an empty card', () => {
  assert.deepEqual(accountNote(account({ windows: [], observedAt: NOW, ageSeconds: 3 })), { text: 'Nothing used yet', tone: 'muted' });
  assert.deepEqual(accountNote(asOf(saved(), NOW + 25 * H).accounts[0]), { text: 'No recent figures', tone: 'muted' });
});
