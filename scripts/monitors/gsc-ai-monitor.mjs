#!/usr/bin/env node
/**
 * Layer 2 — GSC Generative AI + Classic Search Traffic Monitor CLI
 *
 * Usage:
 *   node scripts/monitors/gsc-ai-monitor.mjs [--state-dir .monitor-state/state] [--dry-run] [--force-digest]
 *
 * Graceful degradation:
 *   If GSC_SERVICE_ACCOUNT_JSON is unset or empty, prints a concise setup hint and exits 0.
 *
 * Alerts (label `monitor:gsc-alert`): CRITICAL sitewide zero (T-2), HIGH 2-consecutive-day AI drop
 * (form-4547 page ≥ 40% with baseline ≥ 100, or sitewide ≥ 45%). INFO breakouts are stored in state and
 * listed in the Monday digest (label `monitor:weekly-digest`) — no Issue/webhook of their own.
 */

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deliverAlerts } from './lib/deliver.mjs';
import { computeFingerprint } from './lib/fingerprint.mjs';
import {
  DEFAULT_SITE_URL,
  GSC_API_BASE,
  addDays,
  buildSearchAnalyticsBody,
  buildWeeklyDigest,
  computeDateWindow,
  evaluateGscAlerts,
  mergeHistory,
  mergeOverallAndAiData,
  readFirstIncompleteDate,
  resolveLatestCompleteDate,
  shiftWindow
} from './lib/gsc-analytics.mjs';
import { fetchAccessToken, parseServiceAccountJson } from './lib/gsc-auth.mjs';
import { fetchWithRetry } from './lib/http.mjs';
import { GSC_STATE_FILE, createEmptyGscState, readStateFile, writeStateFile } from './lib/state-store.mjs';

export const ROW_LIMIT = 5000;
export const MAX_PAGES_PER_QUERY = 10;
export const BREAKOUT_RETENTION_DAYS = 35;

export const SETUP_HINT = [
  'GSC AI monitor: GSC_SERVICE_ACCOUNT_JSON is not configured — skipping (exit 0).',
  'To enable Layer 2:',
  '  1. Create a Google Cloud service account with a JSON key and enable the Search Console API.',
  '  2. Add its client_email as a Restricted user on the sc-domain:childsavingslab.com Search Console property.',
  '  3. Add the repository secret GSC_SERVICE_ACCOUNT_JSON (whole key file) and optionally GSC_SITE_URL.',
  'Full steps: docs/monitors.md'
].join('\n');

/**
 * @param {string[]} argv
 * @returns {{ stateDir: string, dryRun: boolean, forceDigest: boolean }}
 */
export function parseArgs(argv) {
  const out = { stateDir: '.monitor-state/state', dryRun: false, forceDigest: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--force-digest') out.forceDigest = true;
    else if (arg === '--state-dir') out.stateDir = argv[++i];
    else if (arg.startsWith('--state-dir=')) out.stateDir = arg.slice('--state-dir='.length);
  }
  return out;
}

/**
 * Run one Search Analytics query with startRow pagination. Missing/empty `rows` → [].
 * @returns {Promise<{ rows: Array<object> }>}
 */
export async function querySearchAnalytics({ siteUrl, accessToken, window, scope, fetchImpl, sleepImpl }) {
  const url = `${GSC_API_BASE}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const rows = [];
  for (let page = 0; page < MAX_PAGES_PER_QUERY; page += 1) {
    const body = buildSearchAnalyticsBody({
      startDate: window.startDate,
      endDate: window.endDate,
      scope,
      dimensions: ['date', 'page'],
      rowLimit: ROW_LIMIT,
      startRow: page * ROW_LIMIT,
      dataState: 'final'
    });
    const res = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: 30_000,
      fetchImpl,
      sleepImpl
    });
    let json = {};
    try {
      json = res.text ? JSON.parse(res.text) : {};
    } catch {
      /* handled below */
    }
    if (!res.ok) {
      const reason = typeof json?.error?.status === 'string' ? json.error.status : res.error ?? 'error';
      throw new Error(`Search Analytics query (scope=${scope}) failed: HTTP ${res.status} ${reason}`);
    }
    const batch = Array.isArray(json.rows) ? json.rows : [];
    // Defensive: never carry `position` from generativeAi rows (unsupported metric for that scope).
    rows.push(...batch.map(({ keys, clicks, impressions }) => ({ keys, clicks, impressions })));
    if (batch.length < ROW_LIMIT) break;
  }
  return { rows };
}

/**
 * Cheap freshness probe: `dataState: "all"`, `dimensions: ["date"]`, calendar start..today (PT).
 * Returns the documented `metadata.first_incomplete_date` (if present) and fresh impressions per date.
 * Failures are non-fatal (null → caller falls back to final-data availability).
 * @returns {Promise<{ firstIncompleteDate: string | null, impressionsByDate: Record<string, number> } | null>}
 */
export async function probeFreshness({ siteUrl, accessToken, window, fetchImpl, sleepImpl }) {
  const url = `${GSC_API_BASE}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const body = buildSearchAnalyticsBody({ startDate: window.startDate, endDate: window.todayPt, scope: 'overall', dimensions: ['date'], rowLimit: 100, dataState: 'all' });
  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    timeoutMs: 30_000,
    fetchImpl,
    sleepImpl
  });
  if (!res.ok) return null;
  try {
    const json = JSON.parse(res.text || '{}');
    const impressionsByDate = {};
    for (const row of Array.isArray(json.rows) ? json.rows : []) {
      const date = row?.keys?.[0];
      if (date) impressionsByDate[date] = (impressionsByDate[date] ?? 0) + (Number(row.impressions) || 0);
    }
    return { firstIncompleteDate: readFirstIncompleteDate(json), impressionsByDate };
  } catch {
    return null;
  }
}

function datesBetween(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

function gscAlertToDelivery(alert, window, siteUrl) {
  const body = [
    `**Severity:** ${alert.severity}`,
    `**Property:** \`${siteUrl}\``,
    `**Latest complete day (PT):** ${window.latestCompleteDate}`,
    '',
    alert.summary,
    '',
    'Source: Search Console Search Analytics API, `type: "web"`, `dataState: "final"`, scopes `overall` and `generativeAi`. Close this Issue when the incident is over; while it stays open, later runs add a dated comment instead of opening a duplicate.'
  ].join('\n');
  return {
    severity: alert.severity,
    label: 'monitor:gsc-alert',
    title: `[GSC ${alert.severity}] ${alert.title}`,
    summary: alert.summary,
    body,
    fingerprint: computeFingerprint(alert.fingerprintKey.split('|')),
    onDuplicate: 'comment',
    duplicateComment: `Still active on ${window.latestCompleteDate} (PT):\n\n${alert.summary}`
  };
}

/**
 * Run the GSC monitor once.
 * @param {object} [options]
 * @param {string} [options.stateDir]
 * @param {boolean} [options.dryRun]
 * @param {boolean} [options.forceDigest]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {(ms: number) => Promise<void>} [options.sleepImpl]
 * @param {Date} [options.now]
 * @param {(msg: string) => void} [options.log]
 * @returns {Promise<{ status: 'skipped-no-credentials' | 'ok', exitCode: number, alerts?: Array<object>, deliveries?: Array<object>, digest?: boolean }>}
 */
export async function runGscAiMonitor(options = {}) {
  const { stateDir = '.monitor-state/state', dryRun = false, env = process.env, fetchImpl = globalThis.fetch, sleepImpl, now = new Date(), log = console.log } = options;
  const forceDigest = Boolean(options.forceDigest) || env.FORCE_DIGEST === 'true';

  if (!env.GSC_SERVICE_ACCOUNT_JSON?.trim()) {
    log(SETUP_HINT);
    return { status: 'skipped-no-credentials', exitCode: 0 };
  }

  const siteUrl = env.GSC_SITE_URL?.trim() || DEFAULT_SITE_URL;
  const credentials = parseServiceAccountJson(env.GSC_SERVICE_ACCOUNT_JSON);
  const { accessToken } = await fetchAccessToken(credentials, { fetchImpl });
  const calendarWindow = computeDateWindow(now);
  log(`GSC AI monitor${dryRun ? ' [dry-run]' : ''}: ${calendarWindow.startDate}..${calendarWindow.endDate} (PT), calendar T-2 ${calendarWindow.latestCompleteDate}`);

  const [overall, ai, probe] = await Promise.all([
    querySearchAnalytics({ siteUrl, accessToken, window: calendarWindow, scope: 'overall', fetchImpl, sleepImpl }),
    querySearchAnalytics({ siteUrl, accessToken, window: calendarWindow, scope: 'generativeAi', fetchImpl, sleepImpl }),
    probeFreshness({ siteUrl, accessToken, window: calendarWindow, fetchImpl, sleepImpl })
  ]);
  log(`  rows: overall=${overall.rows.length}, generativeAi=${ai.rows.length}; freshness probe: ${probe ? `first incomplete date ${probe.firstIncompleteDate ?? 'not reported'}` : 'unavailable'}`);

  // Quiet by default: anchor the comparison window to the latest day whose data is actually complete.
  const completeness = resolveLatestCompleteDate({ window: calendarWindow, overallRows: overall.rows, probe });
  const window = shiftWindow(calendarWindow, completeness.latestCompleteDate);
  if (completeness.shiftDays > 0) {
    log(`  latest complete day ${window.latestCompleteDate} (source: ${completeness.source}); window shifted back ${completeness.shiftDays} day(s), not yet complete: ${completeness.missingDates.join(', ')}`);
  } else {
    log(`  latest complete day ${window.latestCompleteDate} (source: ${completeness.source})`);
  }
  // Only days up to the latest complete day are materialised/stored; empty rows there mean 0 traffic.
  const fresh = mergeOverallAndAiData(overall, ai, { dates: datesBetween(window.startDate, window.latestCompleteDate) });
  for (const date of Object.keys(fresh.byDate)) if (date > window.latestCompleteDate) delete fresh.byDate[date];

  const state = readStateFile(stateDir, GSC_STATE_FILE, createEmptyGscState);
  if (state.siteUrl && state.siteUrl !== siteUrl) {
    log(`  site URL changed (${state.siteUrl} → ${siteUrl}); resetting stored history`);
    state.daily = {};
    state.breakouts = [];
  }
  state.daily = mergeHistory(state.daily, fresh.byDate, window.latestCompleteDate);
  const merged = { byDate: state.daily };
  const t2 = merged.byDate[window.latestCompleteDate]?.sitewide;
  log(`  ${window.latestCompleteDate}: total impressions ${t2?.overallImpressions ?? 0}, AI ${t2?.aiImpressions ?? 0}, classic ${t2?.classicImpressions ?? 0}`);

  const evaluated = evaluateGscAlerts(merged, window, completeness);
  const breakouts = evaluated.filter((a) => a.severity === 'INFO');
  const incidents = evaluated.filter((a) => a.severity !== 'INFO');

  const breakoutCutoff = addDays(window.latestCompleteDate, -BREAKOUT_RETENTION_DAYS);
  const stored = (state.breakouts ?? []).filter((b) => b.date >= breakoutCutoff);
  for (const b of breakouts) {
    log(`  · INFO ${b.title}`);
    if (!stored.some((s) => s.page === b.details.page && s.date === b.details.date)) {
      stored.push({ page: b.details.page, date: b.details.date, value: b.details.value, baseline: b.details.baseline, title: b.title, summary: b.summary });
    }
  }
  state.breakouts = stored;

  const deliveriesIn = incidents.map((a) => gscAlertToDelivery(a, window, siteUrl));

  const digestDue = forceDigest || (window.isMonday && state.lastWeeklyDigestDate !== window.todayPt);
  if (digestDue) {
    const weekStart = addDays(window.latestCompleteDate, -6);
    const digest = buildWeeklyDigest(merged, window, stored.filter((b) => b.date >= weekStart));
    deliveriesIn.push({
      severity: 'DIGEST',
      notify: true,
      label: 'monitor:weekly-digest',
      title: digest.title,
      summary: digest.summary,
      body: digest.body,
      fingerprint: computeFingerprint(digest.fingerprintKey.split('|')),
      onDuplicate: 'skip'
    });
  }

  const token = env.GITHUB_TOKEN?.trim();
  const repo = env.GITHUB_REPOSITORY?.trim();
  let deliveryDryRun = dryRun;
  if (!dryRun && (!token || !repo)) {
    log('GITHUB_TOKEN / GITHUB_REPOSITORY not set — alerts will be printed only (dry-run delivery).');
    deliveryDryRun = true;
  }
  log(deliveriesIn.length ? `Alerts/digest (${deliveriesIn.length}):` : 'No anomalies.');
  const deliveries = await deliverAlerts(deliveriesIn, { repo, token, deliveryDryRun, env, fetchImpl, log });

  if (digestDue) state.lastWeeklyDigestDate = window.todayPt;
  state.initializedAt ??= now.toISOString();
  state.lastRunAt = now.toISOString();
  state.siteUrl = siteUrl;
  writeStateFile(stateDir, GSC_STATE_FILE, state);
  log(`State written: ${join(stateDir, GSC_STATE_FILE)} (${Object.keys(state.daily).length} days stored)`);
  return { status: 'ok', exitCode: 0, alerts: evaluated, deliveries, digest: digestDue, completeness };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = args.dryRun || process.env.MONITOR_DRY_RUN === 'true';
  runGscAiMonitor({ stateDir: args.stateDir, dryRun, forceDigest: args.forceDigest }).then(
    (result) => process.exit(result.exitCode),
    (error) => {
      console.error(`gsc-ai-monitor failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  );
}
