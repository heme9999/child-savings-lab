/**
 * Pure Google Search Console Search Analytics (overall + generativeAi) math,
 * date windowing (Pacific Time), alert rule evaluation, and weekly digest formatting.
 *
 * Verified against Google Search Console API Discovery & reference docs (2026-12-23):
 * - Endpoint: POST https://searchconsole.googleapis.com/webmasters/v3/sites/{encodeURIComponent(siteUrl)}/searchAnalytics/query
 * - `scope`: "overall" (includes generative AI) | "generativeAi" (AI Overviews + AI Mode only)
 * - Allowed dimensions for generativeAi: ["date", "page"] (NO "query", NO "searchAppearance", NO position metric)
 * - Dates are in Pacific Time (America/Los_Angeles); empty/missing `rows` means 0 traffic, not an error.
 * - classic = Math.max(0, overall - generativeAi) (never double-count).
 */

export const GSC_API_BASE = 'https://searchconsole.googleapis.com/webmasters/v3/sites';
export const DEFAULT_SITE_URL = 'sc-domain:childsavingslab.com';
export const GSC_TIME_ZONE = 'America/Los_Angeles';
export const QUERY_DAYS = 16;
export const HISTORY_RETENTION_DAYS = 90;

export const MAIN_PAGE = '/forms/form-4547-guide/';
export const MAIN_PAGE_DROP_THRESHOLD = 0.4;
export const MAIN_PAGE_MIN_BASELINE = 100;
export const SITEWIDE_DROP_THRESHOLD = 0.45;
export const BREAKOUT_MIN_IMPRESSIONS = 100;
export const BREAKOUT_MULTIPLIER = 2;
export const GENERATIVE_AI_DISALLOWED_DIMENSIONS = ['query', 'searchAppearance', 'brandedClassification'];

export const CORE_WATCHED_PAGES = [
  '/forms/form-4547-guide/',
  '/guides/trump-account-claim-troubleshooting/',
  '/tools/trump-account-eligibility-checker/'
];

export const ROUTE_B_PAGES = [
  '/guides/529-state-tax-deductions-and-tax-parity-states/',
  '/guides/529-unused-funds-options-and-penalty-rules/',
  '/guides/first-year-baby-savings-account-order/',
  '/guides/kiddie-tax-rules-form-8615-vs-8814/',
  '/guides/section-127-vs-section-128-employer-benefits/',
  '/guides/ugma-utma-age-of-majority-by-state/'
];

export const DEC8_PAGES = [
  '/guides/able-accounts-for-children/',
  '/guides/529-to-roth-ira-rollover-rules/',
  '/guides/fafsa-impact-child-savings-accounts/',
  '/guides/gift-tax-and-grandparent-savings-for-kids/'
];

export const BREAKOUT_WATCHED_PAGES = [...ROUTE_B_PAGES, ...DEC8_PAGES];

// ---------- dates ----------

/**
 * Calendar date (YYYY-MM-DD) of `now` in Pacific Time.
 * @param {Date} now
 * @returns {string}
 */
export function pacificDate(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: GSC_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Add whole days to a YYYY-MM-DD date string (calendar arithmetic, timezone independent).
 * @param {string} date
 * @param {number} days
 * @returns {string}
 */
export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The `count` dates immediately before `date` (oldest first).
 * @param {string} date
 * @param {number} [count=7]
 * @returns {string[]}
 */
export function trailingDates(date, count = 7) {
  return Array.from({ length: count }, (_, i) => addDays(date, i - count));
}

/**
 * Compute the 16-day query range and T-2 / T-3 / baseline (T-9..T-3) dates in Pacific Time.
 * @param {Date} [now=new Date()]
 * @returns {{ todayPt: string, startDate: string, endDate: string, latestCompleteDate: string, priorCompleteDate: string, baselineDates: string[], isMonday: boolean }}
 */
export function computeDateWindow(now = new Date()) {
  const todayPt = pacificDate(now);
  const latestCompleteDate = addDays(todayPt, -2);
  return {
    todayPt,
    startDate: addDays(latestCompleteDate, -(QUERY_DAYS - 1)),
    endDate: latestCompleteDate,
    latestCompleteDate,
    priorCompleteDate: addDays(todayPt, -3),
    baselineDates: trailingDates(latestCompleteDate, 7),
    isMonday: new Date(`${todayPt}T12:00:00Z`).getUTCDay() === 1
  };
}

// ---------- request ----------

/**
 * Build a validated GSC Search Analytics query request body.
 * Throws if `scope === 'generativeAi'` attempts to include disallowed dimensions (`query`, `searchAppearance`, `brandedClassification`).
 * @param {{ startDate: string, endDate: string, scope: 'overall' | 'generativeAi', dimensions?: string[], rowLimit?: number, startRow?: number, dataState?: 'final' | 'all' }} params
 * @returns {object}
 */
export function buildSearchAnalyticsBody(params) {
  const { startDate, endDate, scope, dimensions = ['date', 'page'], rowLimit = 5000, startRow = 0, dataState = 'final' } = params;
  if (scope !== 'overall' && scope !== 'generativeAi') throw new Error(`Unsupported scope: ${scope}`);
  if (scope === 'generativeAi') {
    const bad = dimensions.filter((d) => GENERATIVE_AI_DISALLOWED_DIMENSIONS.includes(d));
    if (bad.length) throw new Error(`scope "generativeAi" does not support dimension(s): ${bad.join(', ')}`);
  }
  return { startDate, endDate, type: 'web', scope, dimensions: [...dimensions], dataState, rowLimit, startRow };
}

/**
 * Normalize a full URL returned by GSC into a canonical site pathname (e.g. "/forms/form-4547-guide/").
 * @param {string} pageUrl
 * @returns {string}
 */
export function normalizePagePath(pageUrl) {
  let path;
  try {
    path = new URL(pageUrl).pathname;
  } catch {
    path = String(pageUrl ?? '').split(/[?#]/)[0] || '/';
  }
  if (!path.startsWith('/')) path = `/${path}`;
  const last = path.split('/').pop();
  if (last && !last.includes('.')) path = `${path}/`;
  return path;
}

// ---------- merge ----------

/** @returns {{ overallClicks: number, overallImpressions: number, aiClicks: number, aiImpressions: number, classicClicks: number, classicImpressions: number }} */
export function emptyMetrics() {
  return { overallClicks: 0, overallImpressions: 0, aiClicks: 0, aiImpressions: 0, classicClicks: 0, classicImpressions: 0 };
}

function finalizeClassic(m) {
  m.classicClicks = Math.max(0, m.overallClicks - m.aiClicks);
  m.classicImpressions = Math.max(0, m.overallImpressions - m.aiImpressions);
  return m;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Merge `overall` and `generativeAi` API responses (handling missing/empty `rows`) into daily sitewide + per-page metrics.
 * Enforces `classic = Math.max(0, overall - generativeAi)` and never reads `position` from `generativeAi` rows.
 * @param {{ rows?: Array<object> }} overallResponse
 * @param {{ rows?: Array<object> }} aiResponse
 * @param {{ dates?: string[] }} [options] - dates to materialise as zero-traffic days even if absent from rows
 * @returns {{ byDate: Record<string, { sitewide: ReturnType<typeof emptyMetrics>, pages: Record<string, ReturnType<typeof emptyMetrics>> }> }}
 */
export function mergeOverallAndAiData(overallResponse, aiResponse, options = {}) {
  const byDate = {};
  const day = (date) => (byDate[date] ??= { sitewide: emptyMetrics(), pages: {} });
  for (const date of options.dates ?? []) day(date);

  const apply = (rows, prefix) => {
    for (const row of Array.isArray(rows) ? rows : []) {
      const [date, pageUrl] = Array.isArray(row?.keys) ? row.keys : [];
      if (!date || !pageUrl) continue;
      const entry = day(date);
      const page = (entry.pages[normalizePagePath(pageUrl)] ??= emptyMetrics());
      const clicks = num(row.clicks);
      const impressions = num(row.impressions);
      page[`${prefix}Clicks`] += clicks;
      page[`${prefix}Impressions`] += impressions;
      entry.sitewide[`${prefix}Clicks`] += clicks;
      entry.sitewide[`${prefix}Impressions`] += impressions;
    }
  };
  apply(overallResponse?.rows, 'overall');
  apply(aiResponse?.rows, 'ai');

  for (const entry of Object.values(byDate)) {
    finalizeClassic(entry.sitewide);
    for (const page of Object.values(entry.pages)) finalizeClassic(page);
  }
  return { byDate };
}

/**
 * Merge fresh API days into stored history (fresh wins) and prune to the retention window.
 * @param {Record<string, object>} history
 * @param {Record<string, object>} fresh
 * @param {string} latestDate
 * @param {number} [retentionDays=90]
 * @returns {Record<string, object>}
 */
export function mergeHistory(history, fresh, latestDate, retentionDays = HISTORY_RETENTION_DAYS) {
  const cutoff = addDays(latestDate, -(retentionDays - 1));
  const out = {};
  for (const [date, value] of Object.entries({ ...(history ?? {}), ...(fresh ?? {}) })) {
    if (date >= cutoff && date <= latestDate) out[date] = value;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

// ---------- alerts ----------

function metricOn(merged, date, page, field) {
  const entry = merged.byDate?.[date];
  if (!entry) return 0;
  const m = page ? entry.pages?.[page] : entry.sitewide;
  return m?.[field] ?? 0;
}

function avg(values) {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
}

/**
 * Day-level drop vs an explicit baseline date set (default: that day's own trailing 7 days — for T-2 exactly T-9..T-3).
 * @param {string[]} [baselineDates]
 * @returns {{ date: string, value: number, baseline: number, drop: number }}
 */
export function dayDrop(merged, date, page, field = 'aiImpressions', baselineDates = trailingDates(date, 7)) {
  const value = metricOn(merged, date, page, field);
  const baseline = avg(baselineDates.map((d) => metricOn(merged, d, page, field)));
  const drop = baseline > 0 ? Math.max(0, 1 - value / baseline) : 0;
  return { date, value, baseline, drop };
}

/**
 * Both consecutive alert days measured against the SAME uncontaminated 7-day baseline before day 1
 * (trailingDates(t3, 7)), so day 1's drop never dilutes day 2's baseline.
 */
export function consecutiveDrops(merged, t3, t2, page, field = 'aiImpressions') {
  const baselineDates = trailingDates(t3, 7);
  return [dayDrop(merged, t3, page, field, baselineDates), dayDrop(merged, t2, page, field, baselineDates)];
}

/** Threshold test tolerant of floating-point error (1 - 550/1000 = 0.44999999999999996). */
const meets = (drop, threshold) => drop >= threshold - 1e-9;

const pct = (x) => `${Math.round(x * 100)}%`;
const fmt = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

// ---------- data completeness ----------

/** Max days the comparison window may be shifted back for late data before we stop stepping. */
export const MAX_COMPLETENESS_SHIFT_DAYS = 7;
/** Calendar days (T-2..T-5) that must all lack overall rows before "no data" counts as an outage. */
export const STALE_GAP_DAYS = 4;

/**
 * Read the documented `metadata.first_incomplete_date` from a `dataState: "all"` + `dimensions: ["date"]`
 * response (JSON wire name `firstIncompleteDate`; the reference table spells it snake_case — accept both).
 * @param {object} response
 * @returns {string | null}
 */
export function readFirstIncompleteDate(response) {
  const meta = response?.metadata;
  const value = meta?.firstIncompleteDate ?? meta?.first_incomplete_date ?? null;
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/**
 * Decide the latest complete day from data availability instead of the calendar alone.
 * - With `firstIncompleteDate` (fresh-data probe): latest = min(T-2, firstIncompleteDate − 1); then, while the final
 *   data has no rows for that day, step back (final data can lag the fresh data) — unless the probe explicitly reported
 *   that date with 0 impressions, which is a genuine "complete day reports 0".
 * - Without it: latest = newest date that has any final overall rows, capped at T-2 (T-2 if there are none at all).
 * A single missing day therefore never counts as zero traffic; `knownComplete` is true only when the latest day has
 * final rows or an explicit 0 from the probe (for those days, empty AI rows still mean 0).
 * `staleGap` is true when T-2..T-5 have no overall impressions while earlier window days had some — 4 days is beyond
 * normal Search Console delay, so it is treated as outage evidence.
 * @param {object} params
 * @param {ReturnType<typeof computeDateWindow>} params.window - calendar window
 * @param {Array<{ keys?: string[], impressions?: number }>} params.overallRows - final overall rows (date first key)
 * @param {{ firstIncompleteDate?: string | null, impressionsByDate?: Record<string, number> } | null} [params.probe]
 * @returns {{ latestCompleteDate: string, source: 'metadata' | 'data' | 'calendar', knownComplete: boolean, shiftDays: number, staleGap: boolean, missingDates: string[] }}
 */
export function resolveLatestCompleteDate({ window, overallRows, probe = null }) {
  const t2 = window.latestCompleteDate;
  const impressionsByDate = {};
  for (const row of overallRows ?? []) {
    const date = row?.keys?.[0];
    if (date) impressionsByDate[date] = (impressionsByDate[date] ?? 0) + num(row.impressions);
  }
  const hasFinal = (d) => (impressionsByDate[d] ?? 0) > 0;

  const recent = Array.from({ length: STALE_GAP_DAYS }, (_, i) => addDays(t2, -i));
  const earlierWithData = Object.keys(impressionsByDate).some((d) => d < recent[recent.length - 1] && d >= window.startDate && hasFinal(d));
  const staleGap = earlierWithData && recent.every((d) => !hasFinal(d));

  let latest;
  let source;
  let knownComplete;
  const fid = probe?.firstIncompleteDate ?? null;
  if (fid) {
    source = 'metadata';
    latest = addDays(fid, -1) < t2 ? addDays(fid, -1) : t2;
    const fresh = probe?.impressionsByDate ?? {};
    const explicitZero = (d) => Object.hasOwn(fresh, d) && fresh[d] === 0;
    for (let i = 0; i < MAX_COMPLETENESS_SHIFT_DAYS && !hasFinal(latest) && !explicitZero(latest); i += 1) latest = addDays(latest, -1);
    knownComplete = hasFinal(latest) || explicitZero(latest);
  } else {
    const withData = Object.keys(impressionsByDate).filter((d) => d <= t2 && hasFinal(d)).sort();
    latest = withData.length ? withData[withData.length - 1] : t2;
    source = withData.length ? 'data' : 'calendar';
    knownComplete = withData.length > 0;
  }
  const missingDates = [];
  for (let d = addDays(latest, 1); d <= t2; d = addDays(d, 1)) missingDates.push(d);
  return { latestCompleteDate: latest, source, knownComplete, shiftDays: missingDates.length, staleGap, missingDates };
}

/**
 * Re-anchor the comparison window (2 alert days + 7 baseline days) to `latestCompleteDate`.
 * @param {ReturnType<typeof computeDateWindow>} window
 * @param {string} latestCompleteDate
 * @returns {ReturnType<typeof computeDateWindow>}
 */
export function shiftWindow(window, latestCompleteDate) {
  return {
    ...window,
    endDate: latestCompleteDate,
    latestCompleteDate,
    priorCompleteDate: addDays(latestCompleteDate, -1),
    baselineDates: trailingDates(latestCompleteDate, 7)
  };
}

/**
 * Evaluate HIGH / CRITICAL / INFO alert rules over merged daily metrics and a (possibly shifted) date window.
 * Here "T-2"/"T-3" mean window.latestCompleteDate / priorCompleteDate (the latest complete days).
 * - CRITICAL: real evidence of a sitewide zero — the latest day is known complete and reports 0 total impressions,
 *   or `completeness.staleGap` (no overall rows for calendar T-2..T-5 while earlier days had impressions).
 * - HIGH: main page AI impressions down ≥ 40% on BOTH latest complete days vs the same 7-day avg before day 1
 *         (trailingDates(T-3, 7); baseline ≥ 100),
 *         or sitewide AI impressions down ≥ 45% on both.
 * - INFO: Route B / Dec 8 page with latest-day AI impressions ≥ 100 and ≥ 2× its previous-7-day average.
 * Fingerprint keys for drops/zero are incident-level (not dated) so an ongoing incident maps to one Issue.
 * @param {ReturnType<typeof mergeOverallAndAiData>} merged
 * @param {ReturnType<typeof computeDateWindow>} window
 * @param {{ knownComplete?: boolean, staleGap?: boolean, missingDates?: string[] }} [completeness] - default: latest day known complete
 * @returns {Array<{ severity: 'CRITICAL' | 'HIGH' | 'INFO', code: string, title: string, summary: string, fingerprintKey: string, details: object }>}
 */
export function evaluateGscAlerts(merged, window, completeness = {}) {
  const { knownComplete = true, staleGap = false, missingDates = [] } = completeness;
  const alerts = [];
  const t2 = window.latestCompleteDate;
  const t3 = window.priorCompleteDate;

  const total = metricOn(merged, t2, null, 'overallImpressions');
  if (staleGap) {
    const gap = missingDates.length ? `${missingDates[0]}..${missingDates[missingDates.length - 1]}` : `the last ${STALE_GAP_DAYS} days`;
    alerts.push({
      severity: 'CRITICAL',
      code: 'sitewide-zero',
      title: `No Search impressions reported for ${gap}`,
      summary: `Search Console has returned no impressions for ${gap} (Pacific Time) although earlier days in the 16-day window had traffic — longer than normal reporting delay. Check for an accidental noindex, robots.txt block, DNS/hosting outage, or Search Console property/permission problem.`,
      fingerprintKey: 'gsc-zero|sitewide',
      details: { missingDates, staleGap: true }
    });
  } else if (knownComplete && total === 0) {
    alerts.push({
      severity: 'CRITICAL',
      code: 'sitewide-zero',
      title: `Sitewide Search impressions are 0 on ${t2}`,
      summary: `Search Console reports 0 total impressions for ${t2} (Pacific Time), a day it reports as complete. Check for an accidental noindex, robots.txt block, DNS/hosting outage, or Search Console property/permission problem.`,
      fingerprintKey: 'gsc-zero|sitewide',
      details: { date: t2, totalImpressions: 0 }
    });
  }

  const pageDays = consecutiveDrops(merged, t3, t2, MAIN_PAGE);
  if (pageDays.every((d) => d.baseline >= MAIN_PAGE_MIN_BASELINE && meets(d.drop, MAIN_PAGE_DROP_THRESHOLD))) {
    alerts.push({
      severity: 'HIGH',
      code: 'main-page-ai-drop',
      title: `${MAIN_PAGE} lost AI-feature impressions 2 days running (−${pct(pageDays[1].drop)} on ${t2})`,
      summary: pageDays
        .map((d) => `${d.date}: ${fmt(d.value)} AI impressions vs ${fmt(d.baseline)}/day 7-day avg before the drop (−${pct(d.drop)})`)
        .join('\n'),
      fingerprintKey: `gsc-drop|${MAIN_PAGE}`,
      details: { page: MAIN_PAGE, days: pageDays }
    });
  }

  const siteDays = consecutiveDrops(merged, t3, t2, null);
  if (siteDays.every((d) => d.baseline > 0 && meets(d.drop, SITEWIDE_DROP_THRESHOLD))) {
    alerts.push({
      severity: 'HIGH',
      code: 'sitewide-ai-drop',
      title: `Sitewide AI-feature impressions down 2 days running (−${pct(siteDays[1].drop)} on ${t2})`,
      summary: siteDays
        .map((d) => `${d.date}: ${fmt(d.value)} AI impressions vs ${fmt(d.baseline)}/day 7-day avg before the drop (−${pct(d.drop)})`)
        .join('\n'),
      fingerprintKey: 'gsc-drop|sitewide',
      details: { days: siteDays }
    });
  }

  for (const page of BREAKOUT_WATCHED_PAGES) {
    const d = dayDrop(merged, t2, page);
    if (d.value >= BREAKOUT_MIN_IMPRESSIONS && d.value >= BREAKOUT_MULTIPLIER * d.baseline) {
      alerts.push({
        severity: 'INFO',
        code: 'breakout',
        title: `Breakout: ${page} got ${fmt(d.value)} AI impressions on ${t2}`,
        summary: `${fmt(d.value)} AI-feature impressions vs ${fmt(d.baseline)}/day previous 7-day avg.`,
        fingerprintKey: `gsc-breakout|${page}|${t2}`,
        details: { page, date: t2, value: d.value, baseline: d.baseline }
      });
    }
  }
  return alerts;
}

// ---------- digest ----------

function sumRange(merged, dates, page) {
  const out = emptyMetrics();
  for (const date of dates) {
    const entry = merged.byDate?.[date];
    const m = entry ? (page ? entry.pages?.[page] : entry.sitewide) : null;
    if (!m) continue;
    out.overallClicks += m.overallClicks ?? 0;
    out.overallImpressions += m.overallImpressions ?? 0;
    out.aiClicks += m.aiClicks ?? 0;
    out.aiImpressions += m.aiImpressions ?? 0;
  }
  return finalizeClassic(out);
}

const share = (m) => (m.overallImpressions > 0 ? m.aiImpressions / m.overallImpressions : 0);
const sharePct = (x) => `${(x * 100).toFixed(1)}%`;
const signedPp = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} pp`;
const delta = (now, before) => {
  if (before === 0) return now === 0 ? '0' : 'new';
  const change = (now - before) / before;
  return `${change >= 0 ? '+' : '−'}${Math.abs(Math.round(change * 100))}%`;
};

/**
 * Render the Monday weekly digest Markdown body (7-day sitewide + Top 10 pages Total / AI / Classic + AI share delta + Route B progress).
 * @param {ReturnType<typeof mergeOverallAndAiData>} merged
 * @param {ReturnType<typeof computeDateWindow>} window
 * @param {Array<{ title?: string, summary?: string, details?: object }>} [breakoutAlerts=[]]
 * @returns {{ title: string, body: string, fingerprintKey: string, summary: string }}
 */
export function buildWeeklyDigest(merged, window, breakoutAlerts = []) {
  const end = window.latestCompleteDate;
  const last7 = [...trailingDates(end, 6), end];
  const prev7 = trailingDates(last7[0], 7);
  const cur = sumRange(merged, last7, null);
  const prev = sumRange(merged, prev7, null);

  const lines = [];
  lines.push(`## Weekly Search Console digest — ${last7[0]} to ${end} (Pacific Time)`);
  lines.push('');
  lines.push('AI = generative AI features (AI Overviews + AI Mode, `scope: "generativeAi"`); Classic = max(0, Total − AI).');
  lines.push('');
  lines.push('### Sitewide (last 7 days vs previous 7 days)');
  lines.push('');
  lines.push('| Metric | Total | AI features | Classic |');
  lines.push('| --- | ---: | ---: | ---: |');
  lines.push(`| Impressions | ${cur.overallImpressions} (${delta(cur.overallImpressions, prev.overallImpressions)}) | ${cur.aiImpressions} (${delta(cur.aiImpressions, prev.aiImpressions)}) | ${cur.classicImpressions} (${delta(cur.classicImpressions, prev.classicImpressions)}) |`);
  lines.push(`| Clicks | ${cur.overallClicks} (${delta(cur.overallClicks, prev.overallClicks)}) | ${cur.aiClicks} (${delta(cur.aiClicks, prev.aiClicks)}) | ${cur.classicClicks} (${delta(cur.classicClicks, prev.classicClicks)}) |`);
  lines.push('');
  const shareNow = share(cur);
  const sharePrev = share(prev);
  lines.push(`AI share of impressions: **${sharePct(shareNow)}** (previous week ${sharePct(sharePrev)}, ${signedPp(shareNow - sharePrev)}).`);
  lines.push('');

  const pageSet = new Set();
  for (const date of last7) for (const page of Object.keys(merged.byDate?.[date]?.pages ?? {})) pageSet.add(page);
  const top = [...pageSet]
    .map((page) => ({ page, m: sumRange(merged, last7, page) }))
    .sort((a, b) => b.m.overallImpressions - a.m.overallImpressions || a.page.localeCompare(b.page))
    .slice(0, 10);
  lines.push('### Top 10 pages by total impressions (last 7 days)');
  lines.push('');
  if (top.length) {
    lines.push('| Page | Total impr. | AI impr. | Classic impr. | Total clicks | AI clicks | AI share |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const { page, m } of top) {
      lines.push(`| \`${page}\` | ${m.overallImpressions} | ${m.aiImpressions} | ${m.classicImpressions} | ${m.overallClicks} | ${m.aiClicks} | ${sharePct(share(m))} |`);
    }
  } else {
    lines.push('_No page-level data for this period._');
  }
  lines.push('');

  lines.push('### Route B guides (6 new pages) — last 7 days vs previous 7 days');
  lines.push('');
  lines.push('| Page | Total impr. | AI impr. | Classic impr. | Clicks | Δ total impr. |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const page of ROUTE_B_PAGES) {
    const m = sumRange(merged, last7, page);
    const p = sumRange(merged, prev7, page);
    lines.push(`| \`${page}\` | ${m.overallImpressions} | ${m.aiImpressions} | ${m.classicImpressions} | ${m.overallClicks} | ${delta(m.overallImpressions, p.overallImpressions)} |`);
  }
  lines.push('');

  lines.push('### Breakouts this week (Route B / Dec 8 pages, ≥ 100 AI impressions and ≥ 2× 7-day avg)');
  lines.push('');
  if (breakoutAlerts.length) for (const a of breakoutAlerts) lines.push(`- ${a.title}${a.summary ? ` — ${a.summary}` : ''}`);
  else lines.push('_None._');

  const summary = `Last 7 days: ${cur.overallImpressions} impressions (${delta(cur.overallImpressions, prev.overallImpressions)}), AI share ${sharePct(shareNow)} (${signedPp(shareNow - sharePrev)}), ${cur.overallClicks} clicks.`;
  return {
    title: `[GSC digest] Week ending ${end}: ${cur.overallImpressions} impressions, AI share ${sharePct(shareNow)}`,
    body: lines.join('\n'),
    summary,
    fingerprintKey: `gsc-weekly-digest|${end}`
  };
}
