import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { runIndexNow, parseArgs } from '../indexnow.mjs';
import { INDEXNOW_ENDPOINT, INDEXNOW_KEY, INDEXNOW_STATE_FILE, KEY_LOCATION, changedUrls, parseUrlset, submissionBody } from '../lib/indexnow.mjs';

const S = 'https://childsavingslab.com';
const A = `${S}/`;
const B = `${S}/guides/b/`;
const C = `${S}/guides/c/`;
const T0 = '2026-12-16T02:58:28.000Z';
const T1 = '2026-12-30T08:00:00.000Z';

const page = (url, extra = '') => `<!doctype html><html><head><link rel="canonical" href="${url}">${extra}</head><body><main>x</main></body></html>`;

/** Mocked network: a map of URL -> response (or function), plus a log of every request. */
function mockSite({ lastmods = { [A]: T0, [B]: T0 }, pages = {}, keyBody = INDEXNOW_KEY, keyType = 'text/plain', post = { status: 200 } } = {}) {
  const calls = [];
  const urlset = `<?xml version="1.0"?><urlset>${Object.entries(lastmods).map(([loc, lm]) => `<url><loc>${loc}</loc><lastmod>${lm}</lastmod></url>`).join('')}</urlset>`;
  const routes = {
    [KEY_LOCATION]: { status: 200, body: keyBody, headers: { 'content-type': keyType } },
    [`${S}/sitemap-index.xml`]: { status: 200, body: `<sitemapindex><sitemap><loc>${S}/sitemap-0.xml</loc></sitemap></sitemapindex>` },
    [`${S}/sitemap-0.xml`]: { status: 200, body: urlset },
    ...Object.fromEntries(Object.keys(lastmods).map((url) => [url, { status: 200, body: page(url), headers: { 'content-type': 'text/html' } }])),
    ...pages
  };
  async function fetchImpl(url, init) {
    calls.push({ url, method: init.method, body: init.body, headers: init.headers, redirect: init.redirect });
    let route = url === INDEXNOW_ENDPOINT ? post : routes[url];
    if (typeof route === 'function') route = route();
    if (!route) return new Response('missing', { status: 404 });
    if (route.throws) throw route.throws;
    return new Response(route.body ?? '', { status: route.status, headers: route.headers ?? {} });
  }
  return { fetchImpl, calls, posts: () => calls.filter((c) => c.url === INDEXNOW_ENDPOINT) };
}

const tmp = () => mkdtempSync(join(tmpdir(), 'indexnow-'));
const readState = (dir) => JSON.parse(readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8'));
const seed = (dir, submitted) => writeFileSync(join(dir, INDEXNOW_STATE_FILE), JSON.stringify({ schemaVersion: 1, initializedAt: T0, lastSubmittedAt: null, submitted }));
const quiet = () => {};
const run = (dir, site, opts = {}) => runIndexNow({ stateDir: dir, fetchImpl: site.fetchImpl, now: new Date(T1), log: quiet, ...opts });

describe('IndexNow key file', () => {
  it('hosts exactly the key at public/<key>.txt, with a valid key format', () => {
    expect(INDEXNOW_KEY).toMatch(/^[0-9a-f]{32}$/);
    expect(readFileSync(`public/${INDEXNOW_KEY}.txt`, 'utf8')).toBe(INDEXNOW_KEY);
    expect(KEY_LOCATION).toBe(`${S}/${INDEXNOW_KEY}.txt`);
    const keyFiles = readdirSync('public').filter((name) => /^[0-9a-f]{8,128}\.txt$/.test(name));
    expect(keyFiles).toEqual([`${INDEXNOW_KEY}.txt`]);
    expect(readFileSync('public/robots.txt', 'utf8')).not.toMatch(/Disallow:\s*\/\S/);
  });
  it('sends the documented JSON batch body', () => {
    expect(JSON.parse(submissionBody([B]))).toEqual({ host: 'childsavingslab.com', key: INDEXNOW_KEY, keyLocation: KEY_LOCATION, urlList: [B] });
  });
});

describe('runIndexNow', () => {
  it('first run records a baseline and submits nothing', async () => {
    const dir = tmp();
    const site = mockSite();
    const result = await run(dir, site);
    expect(result.outcome).toBe('baseline');
    expect(site.posts()).toEqual([]);
    expect(readState(dir)).toMatchObject({ initializedAt: T1, submitted: { [A]: T0, [B]: T0 } });
  });

  it('first run as a dry run writes nothing', async () => {
    const dir = tmp();
    await run(dir, mockSite(), { dryRun: true });
    expect(existsSync(join(dir, INDEXNOW_STATE_FILE))).toBe(false);
  });

  it('sends nothing and leaves state untouched when nothing changed', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0, [B]: T0 });
    const before = readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8');
    const site = mockSite();
    expect((await run(dir, site)).outcome).toBe('nothing');
    expect(site.posts()).toEqual([]);
    expect(readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8')).toBe(before);
  });

  it('submits only new and changed URLs, then records them after 200', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0, [B]: T0 });
    const site = mockSite({ lastmods: { [A]: T0, [B]: T1, [C]: T1 } });
    const result = await run(dir, site);
    expect(result).toMatchObject({ outcome: 'submitted', status: 200, submitted: [B, C] });
    const [post] = site.posts();
    expect(post.method).toBe('POST');
    expect(post.headers['Content-Type']).toBe('application/json; charset=utf-8');
    expect(JSON.parse(post.body).urlList).toEqual([B, C]);
    expect(readState(dir)).toMatchObject({ lastSubmittedAt: T1, submitted: { [A]: T0, [B]: T1, [C]: T1 } });
  });

  it('treats 202 as accepted', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0 });
    const site = mockSite({ post: { status: 202 } });
    expect((await run(dir, site)).status).toBe(202);
    expect(readState(dir).submitted[B]).toBe(T0);
  });

  it.each([400, 403, 422, 429, 500])('keeps every URL pending and records nothing on HTTP %i', async (status) => {
    const dir = tmp();
    seed(dir, { [A]: T0, [B]: T0 });
    const before = readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8');
    const site = mockSite({ lastmods: { [A]: T1, [B]: T0 }, post: { status, headers: status === 429 ? { 'retry-after': '3600' } : {} } });
    await expect(run(dir, site)).rejects.toThrow(status === 429 ? /429.*Retry-After: 3600/ : new RegExp(String(status)));
    expect(readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8')).toBe(before);
    // The next run, once IndexNow accepts, still sends the pending URL.
    const retry = mockSite({ lastmods: { [A]: T1, [B]: T0 } });
    expect((await run(dir, retry)).submitted).toEqual([A]);
  });

  it('keeps URLs pending on a timeout', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0 });
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    await expect(run(dir, mockSite({ post: { throws: timeout } }))).rejects.toThrow(/timeout.*pending/);
    expect(readState(dir).submitted[B]).toBeUndefined();
  });

  it('skips changed URLs that are not 200, redirect, are noindex or not self-canonical, and leaves them pending', async () => {
    const dir = tmp();
    const D = `${S}/guides/d/`;
    const E = `${S}/guides/e/`;
    seed(dir, {});
    const site = mockSite({
      lastmods: { [A]: T1, [B]: T1, [C]: T1, [D]: T1, [E]: T1 },
      pages: {
        [B]: { status: 301, headers: { location: A } },
        [C]: { status: 200, body: page(C, '<meta name="robots" content="noindex,nofollow">') },
        [D]: { status: 200, body: page(A) },
        [E]: { status: 200, body: page(E), headers: { 'x-robots-tag': 'noindex' } }
      }
    });
    const result = await run(dir, site);
    expect(result.submitted).toEqual([A]);
    expect(result.skipped.map((s) => [s.url, s.reason])).toEqual([
      [B, 'HTTP 301'], [C, 'meta robots noindex'], [D, `canonical points to ${A}`], [E, 'X-Robots-Tag noindex']
    ]);
    expect(Object.keys(readState(dir).submitted)).toEqual([A]);
    expect(site.calls.filter((c) => c.url === B)[0].redirect).toBe('manual');
  });

  it('never submits off-site sitemap URLs', async () => {
    const dir = tmp();
    seed(dir, {});
    const site = mockSite({ lastmods: { [A]: T1, 'https://example.com/x/': T1, 'http://childsavingslab.com/': T1 } });
    const result = await run(dir, site);
    expect(result.submitted).toEqual([A]);
    expect(result.skipped).toHaveLength(2);
  });

  it('refuses to submit when the live key file is missing or wrong', async () => {
    for (const site of [mockSite({ keyBody: 'wrong' }), mockSite({ keyType: 'text/html' }), mockSite({ pages: { [KEY_LOCATION]: { status: 404 } } })]) {
      const dir = tmp();
      seed(dir, {});
      await expect(run(dir, site)).rejects.toThrow(/key file/);
      expect(site.posts()).toEqual([]);
    }
  });

  it('dry run lists what would be sent but sends and writes nothing', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0, [B]: T0 });
    const before = readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8');
    const lines = [];
    const site = mockSite({ lastmods: { [A]: T0, [B]: T1 } });
    const result = await run(dir, site, { dryRun: true, log: (line) => lines.push(line) });
    expect(result).toMatchObject({ outcome: 'dry-run', pending: [B] });
    expect(site.posts()).toEqual([]);
    expect(lines.join('\n')).toContain(`Would submit: ${B}`);
    expect(readFileSync(join(dir, INDEXNOW_STATE_FILE), 'utf8')).toBe(before);
  });

  it('drops removed URLs from state without submitting them', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0, [B]: T0, [C]: T0 });
    const site = mockSite();
    expect((await run(dir, site)).outcome).toBe('nothing');
    expect(site.posts()).toEqual([]);
    expect(Object.keys(readState(dir).submitted)).toEqual([A, B]);
  });

  it('never prints the request body or anything secret-like', async () => {
    const dir = tmp();
    seed(dir, { [A]: T0 });
    const lines = [];
    await run(dir, mockSite(), { log: (line) => lines.push(line) });
    expect(lines.join('\n')).not.toContain('"urlList"');
  });
});

describe('helpers', () => {
  it('parses sitemap entries and compares on lastmod', () => {
    expect(parseUrlset(`<urlset><url><loc>${A}</loc><lastmod>${T0}</lastmod></url><url><loc>${B}</loc></url></urlset>`)).toEqual([{ loc: A, lastmod: T0 }, { loc: B, lastmod: null }]);
    expect(changedUrls(new Map([[A, T0], [B, T1]]), { submitted: { [A]: T0, [B]: T0 } })).toEqual([B]);
  });
  it('parses CLI arguments', () => {
    expect(parseArgs(['--state-dir', 'x', '--dry-run'])).toEqual({ stateDir: 'x', dryRun: true });
    expect(() => parseArgs(['--submit-all'])).toThrow();
  });
});

describe('IndexNow workflow', () => {
  const wf = parse(readFileSync('.github/workflows/monitor-indexnow.yml', 'utf8'), { uniqueKeys: true });
  const steps = wf.jobs.indexnow.steps;
  it('runs weekly, defaults manual runs to dry run, and shares the monitor-state queue', () => {
    expect(wf.on.schedule).toEqual([{ cron: '0 6 * * 1' }]);
    expect(wf.on.workflow_dispatch.inputs.dry_run).toMatchObject({ type: 'boolean', default: true });
    expect(wf.jobs.indexnow.env.INDEXNOW_DRY_RUN).toBe("${{ github.event_name == 'workflow_dispatch' && inputs.dry_run != false && 'true' || 'false' }}");
    expect(wf.concurrency).toEqual({ group: 'monitor-state', 'cancel-in-progress': false });
  });
  it('has least-privilege permissions, no secrets, pinned actions as elsewhere, and only pushes monitor-state', () => {
    expect(wf.permissions).toEqual({ contents: 'write' });
    const raw = JSON.stringify(wf);
    expect(raw).not.toMatch(/secrets\./);
    expect(raw).not.toContain('refs/heads/main');
    expect(raw).not.toContain('CLOUDFLARE');
    expect(raw).not.toMatch(/googleapis|indexing\.googleapis/);
    expect(steps.filter((s) => s.uses).map((s) => s.uses)).toEqual(['actions/checkout@v6', 'actions/setup-node@v6']);
    expect(steps[0].with['persist-credentials']).toBe(false);
    const push = steps.find((s) => s.name.startsWith('Commit and push'));
    expect(push.if).toBe("env.INDEXNOW_DRY_RUN != 'true'");
    expect(push.env.STATE_FILE).toBe('state/indexnow-state.json');
    const pushes = steps.map((s) => s.run ?? '').join('\n').match(/git[^\n]*\bpush\b[^\n]*/g);
    for (const line of pushes) expect(line).toMatch(/push origin HEAD:refs\/heads\/monitor-state(?:; then)?$/);
  });
});
