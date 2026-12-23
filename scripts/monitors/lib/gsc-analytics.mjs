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

/**
 * Compute the 16-day query range and T-2 / T-3 / baseline (T-9..T-3) dates in Pacific Time.
 * @param {Date} [now=new Date()]
 * @returns {{ startDate: string, endDate: string, latestCompleteDate: string, priorCompleteDate: string, baselineDates: string[], isMondayUtc: boolean }}
 */
export function computeDateWindow(now = new Date()) {
  void now;
  throw new Error('TODO(phase-2): implement computeDateWindow');
}

/**
 * Build a validated GSC Search Analytics query request body.
 * Throws if `scope === 'generativeAi'` attempts to include disallowed dimensions (`query`, `searchAppearance`, `brandedClassification`).
 * @param {{ startDate: string, endDate: string, scope: 'overall' | 'generativeAi', rowLimit?: number, dataState?: 'final' | 'all' }} params
 * @returns {object}
 */
export function buildSearchAnalyticsBody(params) {
  void params;
  throw new Error('TODO(phase-2): implement buildSearchAnalyticsBody');
}

/**
 * Normalize a full URL returned by GSC into a canonical site pathname (e.g. "/forms/form-4547-guide/").
 * @param {string} pageUrl
 * @returns {string}
 */
export function normalizePagePath(pageUrl) {
  void pageUrl;
  throw new Error('TODO(phase-2): implement normalizePagePath');
}

/**
 * Merge `overall` and `generativeAi` API responses (handling missing/empty `rows`) into daily sitewide + per-page metrics.
 * Enforces `classic = Math.max(0, overall - generativeAi)` and never reads `position` from `generativeAi` rows.
 * @param {{ rows?: Array<object> }} overallResponse
 * @param {{ rows?: Array<object> }} aiResponse
 * @returns {{ byDate: Record<string, { sitewide: { overallClicks: number, overallImpressions: number, aiClicks: number, aiImpressions: number, classicClicks: number, classicImpressions: number }, pages: Record<string, { overallClicks: number, overallImpressions: number, aiClicks: number, aiImpressions: number, classicClicks: number, classicImpressions: number }> }> }}
 */
export function mergeOverallAndAiData(overallResponse, aiResponse) {
  void overallResponse;
  void aiResponse;
  throw new Error('TODO(phase-2): implement mergeOverallAndAiData');
}

/**
 * Evaluate HIGH / CRITICAL / INFO alert rules over merged daily metrics and date window.
 * @param {ReturnType<typeof mergeOverallAndAiData>} merged
 * @param {ReturnType<typeof computeDateWindow>} window
 * @returns {Array<{ severity: 'CRITICAL' | 'HIGH' | 'INFO', code: string, title: string, summary: string, fingerprintKey: string, details: object }>}
 */
export function evaluateGscAlerts(merged, window) {
  void merged;
  void window;
  throw new Error('TODO(phase-2): implement evaluateGscAlerts');
}

/**
 * Render the Monday weekly digest Markdown body (7-day sitewide + Top 10 pages Total / AI / Classic + AI share delta + Route B progress).
 * @param {ReturnType<typeof mergeOverallAndAiData>} merged
 * @param {ReturnType<typeof computeDateWindow>} window
 * @param {Array<object>} [breakoutAlerts=[]]
 * @returns {{ title: string, body: string, fingerprintKey: string }}
 */
export function buildWeeklyDigest(merged, window, breakoutAlerts = []) {
  void merged;
  void window;
  void breakoutAlerts;
  throw new Error('TODO(phase-2): implement buildWeeklyDigest');
}
