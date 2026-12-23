import { generateKeyPairSync, createVerify } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CORE_WATCHED_PAGES,
  DEC8_PAGES,
  ROUTE_B_PAGES,
  addDays,
  buildSearchAnalyticsBody,
  buildWeeklyDigest,
  computeDateWindow,
  evaluateGscAlerts,
  mergeHistory,
  mergeOverallAndAiData,
  normalizePagePath,
  readFirstIncompleteDate,
  resolveLatestCompleteDate,
  shiftWindow,
  trailingDates
} from '../lib/gsc-analytics.mjs';
import { createServiceAccountJwt, fetchAccessToken, parseServiceAccountJson } from '../lib/gsc-auth.mjs';
import { SETUP_HINT, runGscAiMonitor } from '../gsc-ai-monitor.mjs';

const MAIN = '/forms/form-4547-guide/';
const NOW = new Date('2026-12-23T20:00:00Z'); // 12:00 PT, Wednesday → T-2 = 2026-12-21
const WINDOW = computeDateWindow(NOW);

/** Build merged data: spec(date) → { total, ai, pageAi, pages } */
function buildMerged(spec, from = '2026-12-01', to = WINDOW.latestCompleteDate) {
  const byDate = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const { total = 5000, ai = 1000, pageAi = 400, pages = {} } = spec(d) ?? {};
    const allPages = { [MAIN]: { overall: Math.max(pageAi * 2, pageAi), ai: pageAi }, ...pages };
    const pageMetrics = {};
    for (const [page, { overall, ai: pAi }] of Object.entries(allPages)) {
      pageMetrics[page] = { overallClicks: 0, overallImpressions: overall, aiClicks: 0, aiImpressions: pAi, classicClicks: 0, classicImpressions: Math.max(0, overall - pAi) };
    }
    byDate[d] = { sitewide: { overallClicks: 50, overallImpressions: total, aiClicks: 10, aiImpressions: ai, classicClicks: 40, classicImpressions: Math.max(0, total - ai) }, pages: pageMetrics };
  }
  return { byDate };
}

const codes = (alerts) => alerts.map((a) => a.code);

describe('gsc-analytics', () => {
  it('tracks the exact core, 6 Route B, and 4 Dec 8 watched pages', () => {
    expect(CORE_WATCHED_PAGES).toHaveLength(3);
    expect(ROUTE_B_PAGES).toHaveLength(6);
    expect(DEC8_PAGES).toHaveLength(4);
  });

  it('computes 16-day range, T-2 latest complete date, and T-9..T-3 baseline in Pacific Time', () => {
    expect(WINDOW).toEqual({
      todayPt: '2026-12-23',
      startDate: '2026-12-06',
      endDate: '2026-12-21',
      latestCompleteDate: '2026-12-21',
      priorCompleteDate: '2026-12-20',
      baselineDates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'],
      isMonday: false
    });
    // 05:00 UTC on Dec 24 is still Dec 23 in Pacific Time
    expect(computeDateWindow(new Date('2026-12-24T05:00:00Z')).todayPt).toBe('2026-12-23');
    expect(computeDateWindow(new Date('2026-12-21T15:00:00Z')).isMonday).toBe(true);
    expect(trailingDates('2027-01-02', 3)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  });

  it('rejects disallowed query/searchAppearance dimensions when scope is generativeAi', () => {
    const base = { startDate: '2026-12-06', endDate: '2026-12-21' };
    expect(buildSearchAnalyticsBody({ ...base, scope: 'generativeAi' })).toEqual({
      ...base,
      type: 'web',
      scope: 'generativeAi',
      dimensions: ['date', 'page'],
      dataState: 'final',
      rowLimit: 5000,
      startRow: 0
    });
    expect(() => buildSearchAnalyticsBody({ ...base, scope: 'generativeAi', dimensions: ['date', 'query'] })).toThrow(/query/);
    expect(() => buildSearchAnalyticsBody({ ...base, scope: 'generativeAi', dimensions: ['searchAppearance'] })).toThrow(/searchAppearance/);
    expect(() => buildSearchAnalyticsBody({ ...base, scope: 'generativeAi', dimensions: ['brandedClassification'] })).toThrow();
    expect(buildSearchAnalyticsBody({ ...base, scope: 'overall', dimensions: ['query'] }).dimensions).toEqual(['query']);
    expect(() => buildSearchAnalyticsBody({ ...base, scope: 'discover' })).toThrow();
  });

  it('normalizes GSC page URLs to site paths', () => {
    expect(normalizePagePath('https://childsavingslab.com/forms/form-4547-guide/')).toBe(MAIN);
    expect(normalizePagePath('https://childsavingslab.com/forms/form-4547-guide')).toBe(MAIN);
    expect(normalizePagePath('https://childsavingslab.com/forms/form-4547-guide/?utm=x#top')).toBe(MAIN);
    expect(normalizePagePath('https://childsavingslab.com/')).toBe('/');
    expect(normalizePagePath('https://childsavingslab.com/sitemap-index.xml')).toBe('/sitemap-index.xml');
  });

  it('computes classic = Math.max(0, overall - generativeAi) without double-counting or reading position', () => {
    const overall = {
      rows: [
        { keys: ['2026-12-21', 'https://childsavingslab.com/forms/form-4547-guide/'], clicks: 30, impressions: 1000, ctr: 0.03, position: 4.2 },
        { keys: ['2026-12-21', 'https://childsavingslab.com/trump-accounts/'], clicks: 5, impressions: 200, position: 9 },
        { keys: ['2026-12-21', 'https://childsavingslab.com/guides/able-accounts-for-children/'], clicks: 1, impressions: 10, position: 9 }
      ]
    };
    const positionGetter = vi.fn(() => 1);
    const aiRow = { keys: ['2026-12-21', 'https://childsavingslab.com/forms/form-4547-guide/'], clicks: 12, impressions: 600 };
    Object.defineProperty(aiRow, 'position', { get: positionGetter, enumerable: false });
    const ai = {
      rows: [
        aiRow,
        // AI rows can exceed overall due to sampling/rounding: classic must clamp to 0
        { keys: ['2026-12-21', 'https://childsavingslab.com/guides/able-accounts-for-children/'], clicks: 2, impressions: 15 }
      ]
    };
    const { byDate } = mergeOverallAndAiData(overall, ai);
    const day = byDate['2026-12-21'];
    expect(day.pages[MAIN]).toEqual({ overallClicks: 30, overallImpressions: 1000, aiClicks: 12, aiImpressions: 600, classicClicks: 18, classicImpressions: 400 });
    expect(day.pages['/guides/able-accounts-for-children/']).toMatchObject({ classicClicks: 0, classicImpressions: 0 });
    expect(day.sitewide).toEqual({ overallClicks: 36, overallImpressions: 1210, aiClicks: 14, aiImpressions: 615, classicClicks: 22, classicImpressions: 595 });
    // classic + ai === overall at sitewide level (no double counting)
    expect(day.sitewide.classicImpressions + day.sitewide.aiImpressions).toBe(day.sitewide.overallImpressions);
    expect(positionGetter).not.toHaveBeenCalled();
  });

  it('treats missing or empty rows[] responses as zero traffic without throwing', () => {
    expect(mergeOverallAndAiData({}, {})).toEqual({ byDate: {} });
    expect(mergeOverallAndAiData({ rows: [] }, undefined)).toEqual({ byDate: {} });
    const overallOnly = mergeOverallAndAiData({ rows: [{ keys: ['2026-12-21', 'https://childsavingslab.com/'], clicks: 1, impressions: 50 }] }, { rows: [] });
    expect(overallOnly.byDate['2026-12-21'].sitewide).toMatchObject({ overallImpressions: 50, aiImpressions: 0, classicImpressions: 50 });
    const filled = mergeOverallAndAiData({}, {}, { dates: ['2026-12-20', '2026-12-21'] });
    expect(filled.byDate['2026-12-21'].sitewide.overallImpressions).toBe(0);
    expect(Object.keys(filled.byDate)).toEqual(['2026-12-20', '2026-12-21']);
  });

  it('merges history (fresh wins) and prunes to 90 days', () => {
    const history = { '2026-08-01': { old: true }, '2026-12-20': { v: 'stale' } };
    const out = mergeHistory(history, { '2026-12-20': { v: 'fresh' }, '2026-12-21': { v: 'new' } }, '2026-12-21');
    expect(Object.keys(out)).toEqual(['2026-12-20', '2026-12-21']);
    expect(out['2026-12-20']).toEqual({ v: 'fresh' });
  });

  it('fires HIGH alert when /forms/form-4547-guide/ AI impressions drop >= 40% on 2 consecutive complete days with baseline >= 100', () => {
    const merged = buildMerged((d) => (d >= WINDOW.priorCompleteDate ? { pageAi: 200 } : { pageAi: 400 }));
    const alerts = evaluateGscAlerts(merged, WINDOW);
    const high = alerts.find((a) => a.code === 'main-page-ai-drop');
    expect(high).toBeDefined();
    expect(high.severity).toBe('HIGH');
    expect(high.fingerprintKey).toBe(`gsc-drop|${MAIN}`);
    expect(high.details.days.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-21']);
    expect(high.details.days[0].drop).toBeCloseTo(0.5);
    expect(codes(alerts)).not.toContain('sitewide-ai-drop');
  });

  it('does NOT fire HIGH alert on a single-day or non-consecutive >= 40% drop', () => {
    const singleDay = buildMerged((d) => (d === WINDOW.latestCompleteDate ? { pageAi: 100 } : { pageAi: 400 }));
    expect(codes(evaluateGscAlerts(singleDay, WINDOW))).not.toContain('main-page-ai-drop');
    const onlyT3 = buildMerged((d) => (d === WINDOW.priorCompleteDate ? { pageAi: 100 } : { pageAi: 400 }));
    expect(codes(evaluateGscAlerts(onlyT3, WINDOW))).not.toContain('main-page-ai-drop');
    // T-2 and T-4 down, T-3 normal → not consecutive
    const nonConsecutive = buildMerged((d) => (d === '2026-12-21' || d === '2026-12-19' ? { pageAi: 100 } : { pageAi: 400 }));
    expect(codes(evaluateGscAlerts(nonConsecutive, WINDOW))).not.toContain('main-page-ai-drop');
    // 39% drop on both days → below threshold
    const shallow = buildMerged((d) => (d >= WINDOW.priorCompleteDate ? { pageAi: 250 } : { pageAi: 400 }));
    expect(codes(evaluateGscAlerts(shallow, WINDOW))).not.toContain('main-page-ai-drop');
  });

  it('measures both alert days against the same pre-drop baseline (T-10..T-4), so day 1 never dilutes day 2', () => {
    const drop2 = (base, low, field) => buildMerged((d) => (d >= WINDOW.priorCompleteDate ? { [field]: low } : { [field]: base }));
    // baseline 110 → 0 for 2 days: contaminated day-2 baseline would be 94.3 < 100
    const zeroed = evaluateGscAlerts(drop2(110, 0, 'pageAi'), WINDOW).find((a) => a.code === 'main-page-ai-drop');
    expect(zeroed).toBeDefined();
    expect(zeroed.details.days.map((d) => d.baseline)).toEqual([110, 110]);
    // exactly 40% (400 → 240) fires; 39% (400 → 244) doesn't; 42% (contaminated would read 38.3%) fires
    expect(codes(evaluateGscAlerts(drop2(400, 240, 'pageAi'), WINDOW))).toContain('main-page-ai-drop');
    expect(codes(evaluateGscAlerts(drop2(400, 232, 'pageAi'), WINDOW))).toContain('main-page-ai-drop');
    expect(codes(evaluateGscAlerts(drop2(400, 244, 'pageAi'), WINDOW))).not.toContain('main-page-ai-drop');
    // sitewide: exactly 45% (1000 → 550) fires despite float error; 47% fires; 44% (1000 → 560) doesn't
    expect(codes(evaluateGscAlerts(drop2(1000, 550, 'ai'), WINDOW))).toContain('sitewide-ai-drop');
    expect(codes(evaluateGscAlerts(drop2(1000, 530, 'ai'), WINDOW))).toContain('sitewide-ai-drop');
    expect(codes(evaluateGscAlerts(drop2(1000, 560, 'ai'), WINDOW))).not.toContain('sitewide-ai-drop');
    // baseline 99 → 0 stays below the main-page floor
    expect(codes(evaluateGscAlerts(drop2(99, 0, 'pageAi'), WINDOW))).not.toContain('main-page-ai-drop');
  });

  it('requires baseline daily AI impressions >= 100 for the main-page rule', () => {
    const small = buildMerged((d) => (d >= WINDOW.priorCompleteDate ? { pageAi: 10 } : { pageAi: 90 }));
    expect(codes(evaluateGscAlerts(small, WINDOW))).not.toContain('main-page-ai-drop');
  });

  it('fires HIGH alert when sitewide AI impressions drop >= 45% on 2 consecutive complete days', () => {
    const drop = buildMerged((d) => (d >= WINDOW.priorCompleteDate ? { ai: 500, pageAi: 400 } : { ai: 1000, pageAi: 400 }));
    const alert = evaluateGscAlerts(drop, WINDOW).find((a) => a.code === 'sitewide-ai-drop');
    expect(alert).toMatchObject({ severity: 'HIGH', fingerprintKey: 'gsc-drop|sitewide' });
    const notEnough = buildMerged((d) => (d >= WINDOW.priorCompleteDate ? { ai: 600 } : { ai: 1000 }));
    expect(codes(evaluateGscAlerts(notEnough, WINDOW))).not.toContain('sitewide-ai-drop');
    const oneDay = buildMerged((d) => (d === WINDOW.latestCompleteDate ? { ai: 100 } : { ai: 1000 }));
    expect(codes(evaluateGscAlerts(oneDay, WINDOW))).not.toContain('sitewide-ai-drop');
  });

  it('fires CRITICAL alert when latest complete day T-2 sitewide total impressions equal 0', () => {
    const zero = buildMerged((d) => (d === WINDOW.latestCompleteDate ? { total: 0, ai: 0, pageAi: 0 } : {}));
    const alert = evaluateGscAlerts(zero, WINDOW).find((a) => a.code === 'sitewide-zero');
    expect(alert).toMatchObject({ severity: 'CRITICAL', fingerprintKey: 'gsc-zero|sitewide' });
    // A missing T-2 that is NOT known complete never fires
    const missing = buildMerged(() => ({}), '2026-12-01', '2026-12-20');
    expect(codes(evaluateGscAlerts(missing, WINDOW, { knownComplete: false }))).not.toContain('sitewide-zero');
    // stale gap evidence fires even when the shifted latest day itself has traffic
    const gap = evaluateGscAlerts(buildMerged(() => ({})), WINDOW, { knownComplete: true, staleGap: true, missingDates: ['2026-12-18', '2026-12-21'] });
    expect(gap.find((a) => a.code === 'sitewide-zero')).toMatchObject({ severity: 'CRITICAL', title: 'No Search impressions reported for 2026-12-18..2026-12-21' });
    expect(codes(evaluateGscAlerts(buildMerged(() => ({})), WINDOW))).toEqual([]);
  });

  it('fires INFO breakout alert for Route B / Dec 8 page with >= 100 AI impressions and >= 2x 7-day baseline', () => {
    const routeB = ROUTE_B_PAGES[0];
    const dec8 = DEC8_PAGES[0];
    const merged = buildMerged((d) => ({
      pages: {
        [routeB]: { overall: 400, ai: d === WINDOW.latestCompleteDate ? 150 : 50 },
        [dec8]: { overall: 400, ai: d === WINDOW.latestCompleteDate ? 150 : 80 }, // 150 < 2×80
        '/trump-accounts/': { overall: 900, ai: d === WINDOW.latestCompleteDate ? 500 : 10 } // not a breakout page
      }
    }));
    const info = evaluateGscAlerts(merged, WINDOW).filter((a) => a.severity === 'INFO');
    expect(info).toHaveLength(1);
    expect(info[0]).toMatchObject({ code: 'breakout', details: { page: routeB, value: 150, baseline: 50 } });
    const below100 = buildMerged((d) => ({ pages: { [routeB]: { overall: 400, ai: d === WINDOW.latestCompleteDate ? 99 : 0 } } }));
    expect(evaluateGscAlerts(below100, WINDOW).filter((a) => a.severity === 'INFO')).toEqual([]);
  });

  it('formats Monday weekly digest table with sitewide totals, Top 10 pages, AI-share delta, and Route B progress', () => {
    const merged = buildMerged((d) => ({
      total: d >= '2026-12-15' ? 6000 : 5000,
      ai: d >= '2026-12-15' ? 1500 : 1000,
      pages: Object.fromEntries(
        [...ROUTE_B_PAGES, ...DEC8_PAGES, '/a/', '/b/'].map((p, i) => [p, { overall: 10 * (i + 1), ai: i }])
      )
    }));
    const digest = buildWeeklyDigest(merged, WINDOW, [{ title: 'Breakout: X', summary: 'y' }]);
    expect(digest.fingerprintKey).toBe('gsc-weekly-digest|2026-12-21');
    expect(digest.body).toContain('2026-12-15 to 2026-12-21');
    expect(digest.body).toContain('| Impressions | 42000 (+20%) | 10500 (+50%) | 31500 (+13%) |');
    expect(digest.body).toMatch(/AI share of impressions: \*\*25\.0%\*\* \(previous week 20\.0%, \+5\.0 pp\)/);
    const topSection = digest.body.split('### Top 10 pages')[1].split('###')[0];
    expect(topSection.split('\n').filter((l) => l.startsWith('| `'))).toHaveLength(10);
    expect(topSection.indexOf(MAIN)).toBeGreaterThan(-1);
    for (const page of ROUTE_B_PAGES) expect(digest.body.split('### Route B')[1]).toContain(page);
    expect(digest.body).toContain('- Breakout: X — y');
    expect(digest.title).toContain('AI share 25.0%');
  });

  it('resolves the latest complete day from data availability and re-anchors the window', () => {
    const rows = (from, to) => {
      const out = [];
      for (let d = from; d <= to; d = addDays(d, 1)) out.push({ keys: [d, 'https://childsavingslab.com/'], impressions: 10 });
      return out;
    };
    expect(resolveLatestCompleteDate({ window: WINDOW, overallRows: rows('2026-12-06', '2026-12-21') })).toMatchObject({ latestCompleteDate: '2026-12-21', source: 'data', shiftDays: 0, staleGap: false });
    expect(resolveLatestCompleteDate({ window: WINDOW, overallRows: rows('2026-12-06', '2026-12-20') })).toMatchObject({ latestCompleteDate: '2026-12-20', shiftDays: 1, staleGap: false });
    expect(resolveLatestCompleteDate({ window: WINDOW, overallRows: rows('2026-12-06', '2026-12-17') })).toMatchObject({ latestCompleteDate: '2026-12-17', staleGap: true });
    expect(resolveLatestCompleteDate({ window: WINDOW, overallRows: [] })).toMatchObject({ latestCompleteDate: '2026-12-21', source: 'calendar', knownComplete: false, staleGap: false });
    expect(resolveLatestCompleteDate({ window: WINDOW, overallRows: rows('2026-12-06', '2026-12-21'), probe: { firstIncompleteDate: '2026-12-21', impressionsByDate: {} } })).toMatchObject({ latestCompleteDate: '2026-12-20', source: 'metadata' });
    expect(readFirstIncompleteDate({ metadata: { firstIncompleteDate: '2026-12-22' } })).toBe('2026-12-22');
    expect(readFirstIncompleteDate({ metadata: { first_incomplete_date: '2026-12-22' } })).toBe('2026-12-22');
    expect(readFirstIncompleteDate({})).toBeNull();
    expect(shiftWindow(WINDOW, '2026-12-19')).toMatchObject({ latestCompleteDate: '2026-12-19', priorCompleteDate: '2026-12-18', endDate: '2026-12-19', baselineDates: trailingDates('2026-12-19', 7), todayPt: '2026-12-23' });
  });

  it('builds a verifiable RS256 service-account JWT and parses credentials without leaking secrets', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const creds = parseServiceAccountJson(JSON.stringify({ client_email: 'svc@proj.iam.gserviceaccount.com', private_key: pem.replace(/\n/g, '\\n') }));
    expect(creds.private_key).toBe(pem);
    const jwt = createServiceAccountJwt(creds, { nowSeconds: 1_800_000_000 });
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
      iss: 'svc@proj.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_800_000_000,
      exp: 1_800_003_600
    });
    expect(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);

    const secretish = '{"client_email": "x", "private_key": "-----BEGIN PRIVATE KEY-----SECRETSTUFF';
    expect(() => parseServiceAccountJson(secretish)).toThrow(/not valid JSON/);
    try {
      parseServiceAccountJson(secretish);
    } catch (error) {
      expect(String(error.message)).not.toContain('SECRETSTUFF');
    }
    expect(() => parseServiceAccountJson('{"client_email":"a@b"}')).toThrow(/private_key/);
  });

  it('exchanges the JWT for an access token and reports failures without echoing the response body', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const creds = { client_email: 'svc@x', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), token_uri: 'https://oauth2.googleapis.com/token' };
    const ok = vi.fn(async (_url, init) => {
      expect(init.body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
      return new Response(JSON.stringify({ access_token: 'ya29.token', expires_in: 3599 }), { status: 200 });
    });
    await expect(fetchAccessToken(creds, { fetchImpl: ok })).resolves.toEqual({ accessToken: 'ya29.token', expiresIn: 3599 });
    const bad = async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'secret-ish detail' }), { status: 400 });
    await expect(fetchAccessToken(creds, { fetchImpl: bad })).rejects.toThrow('HTTP 400 (invalid_grant)');
  });
});

describe('gsc-ai-monitor CLI', () => {
  let dir;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it('exits 0 gracefully with setup hint when GSC_SERVICE_ACCOUNT_JSON is unset', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    for (const value of [undefined, '', '   ']) {
      const logs = [];
      const fetchImpl = vi.fn();
      const result = await runGscAiMonitor({ stateDir: dir, env: { GSC_SERVICE_ACCOUNT_JSON: value }, fetchImpl, log: (m) => logs.push(m) });
      expect(result).toEqual({ status: 'skipped-no-credentials', exitCode: 0 });
      expect(logs.join('\n')).toBe(SETUP_HINT);
      expect(logs.join('\n')).toContain('docs/monitors.md');
      expect(fetchImpl).not.toHaveBeenCalled();
    }
    expect(existsSync(join(dir, 'gsc-history.json'))).toBe(false);
  });

  /**
   * Mock Google + GitHub. Final rows exist for [start, lastFinal]; the freshness probe (dataState "all")
   * returns `metadata.firstIncompleteDate` when given and fresh rows through `freshThrough`.
   */
  function gscWorld({ lastFinal, firstIncompleteDate = null, freshThrough = lastFinal, pageAi = () => 300 }) {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = JSON.stringify({ client_email: 'svc@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });
    const world = { bodies: [], issues: [], comments: [], sa };
    world.fetchImpl = vi.fn(async (url, init = {}) => {
      if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'tok', expires_in: 3600 });
      if (url.includes('searchconsole.googleapis.com')) {
        expect(url).toBe('https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Achildsavingslab.com/searchAnalytics/query');
        expect(init.headers.Authorization).toBe('Bearer tok');
        const body = JSON.parse(init.body);
        world.bodies.push(body);
        const rows = [];
        if (body.dataState === 'all') {
          for (let d = body.startDate; d <= freshThrough && d <= body.endDate; d = addDays(d, 1)) rows.push({ keys: [d], clicks: 5, impressions: 800 });
          return Response.json(firstIncompleteDate ? { rows, metadata: { firstIncompleteDate } } : { rows });
        }
        for (let d = body.startDate; d <= lastFinal && d <= body.endDate; d = addDays(d, 1)) {
          rows.push({ keys: [d, `https://childsavingslab.com${MAIN}`], clicks: 5, impressions: body.scope === 'overall' ? 800 : pageAi(d) });
        }
        return Response.json({ rows });
      }
      if (url.startsWith('https://api.github.com')) {
        if (url.endsWith('/labels')) return Response.json({}, { status: 422 });
        if (init.method === 'GET') return Response.json(world.issues);
        if (url.endsWith('/comments')) {
          world.comments.push(JSON.parse(init.body).body);
          return Response.json({ id: 1 }, { status: 201 });
        }
        const payload = JSON.parse(init.body);
        const created = { number: world.issues.length + 1, html_url: `https://github.com/o/r/issues/${world.issues.length + 1}`, body: payload.body, title: payload.title };
        world.issues.push(created);
        return Response.json(created, { status: 201 });
      }
      throw new Error(`unexpected ${url}`);
    });
    world.env = { GSC_SERVICE_ACCOUNT_JSON: sa, GITHUB_TOKEN: 'ghs_test', GITHUB_REPOSITORY: 'o/r' };
    return world;
  }

  it('runs end-to-end: queries both scopes + freshness probe, persists only complete days, never logs secrets', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const world = gscWorld({ lastFinal: '2026-12-21', firstIncompleteDate: '2026-12-22', freshThrough: '2026-12-22' });
    const logs = [];
    const result = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: NOW, log: (m) => logs.push(m) });
    expect(result.status).toBe('ok');
    const finals = world.bodies.filter((b) => b.dataState === 'final');
    expect(finals.map((b) => b.scope).sort()).toEqual(['generativeAi', 'overall']);
    for (const b of finals) expect(b).toMatchObject({ type: 'web', dimensions: ['date', 'page'], startDate: '2026-12-06', endDate: '2026-12-21' });
    const probe = world.bodies.find((b) => b.dataState === 'all');
    expect(probe).toMatchObject({ type: 'web', scope: 'overall', dimensions: ['date'], startDate: '2026-12-06', endDate: '2026-12-23' });
    expect(result.completeness).toMatchObject({ latestCompleteDate: '2026-12-21', source: 'metadata', shiftDays: 0, staleGap: false });
    expect(result.deliveries).toEqual([]);
    const state = JSON.parse(readFileSync(join(dir, 'gsc-history.json'), 'utf8'));
    expect(state.siteUrl).toBe('sc-domain:childsavingslab.com');
    expect(state.daily['2026-12-21'].pages[MAIN]).toMatchObject({ overallImpressions: 800, aiImpressions: 300, classicImpressions: 500 });
    expect(logs.join('\n')).not.toContain('ghs_test');
    expect(logs.join('\n')).not.toContain('PRIVATE KEY');
  });

  it('T-2 missing but T-3..T-16 present → window shifts back, no CRITICAL/HIGH, incomplete day not stored', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const world = gscWorld({ lastFinal: '2026-12-20' });
    const logs = [];
    const result = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: NOW, log: (m) => logs.push(m) });
    expect(result.completeness).toMatchObject({ latestCompleteDate: '2026-12-20', source: 'data', shiftDays: 1, missingDates: ['2026-12-21'], staleGap: false });
    expect(result.alerts).toEqual([]);
    expect(world.issues).toEqual([]);
    expect(logs.join('\n')).toMatch(/window shifted back 1 day\(s\), not yet complete: 2026-12-21/);
    const state = JSON.parse(readFileSync(join(dir, 'gsc-history.json'), 'utf8'));
    expect(state.daily).not.toHaveProperty('2026-12-21');
  });

  it('with metadata, final data lagging fresh data steps back instead of reading T-2 as zero', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const world = gscWorld({ lastFinal: '2026-12-20', firstIncompleteDate: '2026-12-22', freshThrough: '2026-12-22' });
    const result = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: NOW, log: () => {} });
    expect(result.completeness).toMatchObject({ latestCompleteDate: '2026-12-20', source: 'metadata', shiftDays: 1, knownComplete: true });
    expect(result.alerts).toEqual([]);
    // firstIncompleteDate earlier than T-1 caps the window too
    const capped = gscWorld({ lastFinal: '2026-12-21', firstIncompleteDate: '2026-12-20', freshThrough: '2026-12-22' });
    const r2 = await runGscAiMonitor({ stateDir: dir, env: capped.env, fetchImpl: capped.fetchImpl, now: NOW, dryRun: true, log: () => {} });
    expect(r2.completeness.latestCompleteDate).toBe('2026-12-19');
  });

  it('T-2..T-5 all missing while earlier days had data → CRITICAL once, then comments (no duplicate, no HIGH)', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const world = gscWorld({ lastFinal: '2026-12-17' });
    const result = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: NOW, log: () => {} });
    expect(result.completeness).toMatchObject({ latestCompleteDate: '2026-12-17', staleGap: true, missingDates: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'] });
    expect(result.deliveries).toEqual([expect.objectContaining({ severity: 'CRITICAL', action: 'created', label: 'monitor:gsc-alert' })]);
    expect(world.issues[0].title).toBe('[GSC CRITICAL] No Search impressions reported for 2026-12-18..2026-12-21');
    // Only 3 days missing → not enough evidence
    const three = gscWorld({ lastFinal: '2026-12-18' });
    const r3 = await runGscAiMonitor({ stateDir: mkdtempSync(join(tmpdir(), 'gsc-')), env: three.env, fetchImpl: three.fetchImpl, now: NOW, log: () => {} });
    expect(r3.alerts).toEqual([]);
    // Next day, still no data → comment on the open Issue
    const second = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: new Date('2026-12-24T20:00:00Z'), log: () => {} });
    expect(second.deliveries.map((d) => [d.severity, d.action])).toEqual([['CRITICAL', 'commented']]);
    expect(world.issues).toHaveLength(1);
    expect(world.comments).toHaveLength(1);
  });

  it('a known-complete day explicitly reported as 0 by the fresh probe fires CRITICAL', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const world = gscWorld({ lastFinal: '2026-12-20', firstIncompleteDate: '2026-12-22', freshThrough: '2026-12-20' });
    const base = world.fetchImpl.getMockImplementation();
    world.fetchImpl.mockImplementation(async (url, init = {}) => {
      if (url.includes('searchconsole') && JSON.parse(init.body).dataState === 'all') {
        return Response.json({ rows: [{ keys: ['2026-12-20'], impressions: 800 }, { keys: ['2026-12-21'], impressions: 0 }], metadata: { first_incomplete_date: '2026-12-22' } });
      }
      return base(url, init);
    });
    const result = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: NOW, dryRun: true, log: () => {} });
    expect(result.completeness).toMatchObject({ latestCompleteDate: '2026-12-21', knownComplete: true, staleGap: false });
    expect(result.alerts.map((a) => a.code)).toContain('sitewide-zero');
  });

  it('a genuine 2-day >= 40% drop on known-complete days still fires HIGH', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const world = gscWorld({ lastFinal: '2026-12-21', firstIncompleteDate: '2026-12-22', freshThrough: '2026-12-22', pageAi: (d) => (d >= '2026-12-20' ? 200 : 400) });
    const result = await runGscAiMonitor({ stateDir: dir, env: world.env, fetchImpl: world.fetchImpl, now: NOW, log: () => {} });
    expect(result.completeness.shiftDays).toBe(0);
    // the mock site only has the main page, so the sitewide ≥ 45% rule fires as well
    expect(result.alerts.map((a) => a.code)).toEqual(['main-page-ai-drop', 'sitewide-ai-drop']);
    expect(result.deliveries.map((d) => [d.severity, d.action])).toEqual([['HIGH', 'created'], ['HIGH', 'created']]);
    expect(world.issues[0].title).toContain(MAIN);
    // Same drop but final data one day late (no metadata) → evaluated on the shifted days 12-19/12-20: only 12-20 is down → quiet
    const late = gscWorld({ lastFinal: '2026-12-20', pageAi: (d) => (d >= '2026-12-20' ? 200 : 400) });
    const r2 = await runGscAiMonitor({ stateDir: mkdtempSync(join(tmpdir(), 'gsc-')), env: late.env, fetchImpl: late.fetchImpl, now: NOW, log: () => {} });
    expect(r2.completeness.latestCompleteDate).toBe('2026-12-20');
    expect(r2.alerts).toEqual([]);
  });

  it('creates the weekly digest on Mondays (or when forced) exactly once per day', async () => {
    dir = mkdtempSync(join(tmpdir(), 'gsc-'));
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = JSON.stringify({ client_email: 'svc@x', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });
    const fetchImpl = async (url, init = {}) => {
      if (url.includes('oauth2')) return Response.json({ access_token: 't' });
      const body = JSON.parse(init.body);
      const rows = [];
      for (let d = body.startDate; d <= body.endDate; d = addDays(d, 1)) rows.push({ keys: [d, `https://childsavingslab.com${MAIN}`], clicks: 1, impressions: 500 });
      return Response.json({ rows });
    };
    const monday = new Date('2026-12-21T15:00:00Z');
    const env = { GSC_SERVICE_ACCOUNT_JSON: sa };
    const first = await runGscAiMonitor({ stateDir: dir, env, fetchImpl, now: monday, dryRun: true, log: () => {} });
    expect(first.digest).toBe(true);
    expect(first.deliveries).toEqual([expect.objectContaining({ severity: 'DIGEST', label: 'monitor:weekly-digest', action: 'dry-run' })]);
    const again = await runGscAiMonitor({ stateDir: dir, env, fetchImpl, now: monday, dryRun: true, log: () => {} });
    expect(again.digest).toBe(false);
    const tuesday = await runGscAiMonitor({ stateDir: dir, env: { ...env, FORCE_DIGEST: 'true' }, fetchImpl, now: new Date('2026-12-22T15:00:00Z'), dryRun: true, log: () => {} });
    expect(tuesday.digest).toBe(true);
  });
});
