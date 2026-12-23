import { describe, expect, it } from 'vitest';
import { CORE_WATCHED_PAGES, DEC8_PAGES, ROUTE_B_PAGES } from '../lib/gsc-analytics.mjs';

describe('gsc-analytics', () => {
  it('tracks the exact core, 6 Route B, and 4 Dec 8 watched pages', () => {
    expect(CORE_WATCHED_PAGES).toHaveLength(3);
    expect(ROUTE_B_PAGES).toHaveLength(6);
    expect(DEC8_PAGES).toHaveLength(4);
  });

  it.todo('computes 16-day range, T-2 latest complete date, and T-9..T-3 baseline in Pacific Time');
  it.todo('rejects disallowed query/searchAppearance dimensions when scope is generativeAi');
  it.todo('computes classic = Math.max(0, overall - generativeAi) without double-counting or reading position');
  it.todo('treats missing or empty rows[] responses as zero traffic without throwing');
  it.todo('fires HIGH alert when /forms/form-4547-guide/ AI impressions drop >= 40% on 2 consecutive complete days with baseline >= 100');
  it.todo('does NOT fire HIGH alert on a single-day or non-consecutive >= 40% drop');
  it.todo('fires HIGH alert when sitewide AI impressions drop >= 45% on 2 consecutive complete days');
  it.todo('fires CRITICAL alert when latest complete day T-2 sitewide total impressions equal 0');
  it.todo('fires INFO breakout alert for Route B / Dec 8 page with >= 100 AI impressions and >= 2x 7-day baseline');
  it.todo('formats Monday weekly digest table with sitewide totals, Top 10 pages, AI-share delta, and Route B progress');
  it.todo('exits 0 gracefully with setup hint when GSC_SERVICE_ACCOUNT_JSON is unset');
});
