import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseArgs, runPolicyRadar } from '../policy-radar.mjs';

const FR_DOCS = 'https://www.federalregister.gov/api/v1/documents.json';
const FR_PI = 'https://www.federalregister.gov/api/v1/public-inspection-documents/current.json';

const sources = {
  federalRegister: {
    documentsEndpoint: FR_DOCS,
    publicInspectionEndpoint: FR_PI,
    agencies: ['internal-revenue-service', 'treasury-department'],
    lookbackDays: 30,
    perPage: 50,
    keywords: ['Trump Account', '530A', 'Section 128', 'TD 10056', 'Form 4547'],
    highPriorityTypes: ['Rule', 'Proposed Rule', 'Notice'],
    defaultImpactPages: ['/trump-accounts/', '/sources/']
  },
  targets: [
    {
      id: 'irs-form-4547-instructions',
      name: 'IRS Instructions for Form 4547',
      url: 'https://www.irs.gov/instructions/i4547',
      mode: 'page',
      selector: 'main#content',
      revisionSelector: 'p.pubdate',
      trackRevisionPattern: '(?:Revised:\\s*|\\()(\\d{2}/\\d{4})\\)?',
      stripSelectors: ['.pup-in-page-search'],
      severity: 'HIGH',
      impactPages: ['/forms/form-4547-guide/', '/sources/']
    },
    { id: 'irs-form-4547-pdf', name: 'IRS Form 4547 PDF', url: 'https://www.irs.gov/pub/irs-pdf/f4547.pdf', mode: 'pdf-meta', severity: 'HIGH', impactPages: ['/forms/form-4547-guide/'] },
    {
      id: 'whitehouse-releases',
      name: 'White House Releases',
      url: 'https://www.whitehouse.gov/releases/',
      mode: 'links',
      selector: 'main#wp--skip-link--target',
      includeKeywords: ['Trump Account', 'SpaceX'],
      severity: 'MEDIUM',
      impactPages: ['/trump-accounts/']
    }
  ]
};

const filler = Array.from({ length: 8 }, (_, i) => `<p>Paragraph ${i}: general instructions about who should file Form 4547 and how to elect.</p>`).join('');

/** Mutable fake world. */
function makeWorld() {
  const world = {
    frDocs: [{ document_number: '2026-25927', title: 'Trump Accounts', type: 'Proposed Rule', abstract: 'Proposed regs under 530A.', publication_date: '2026-12-18', html_url: 'https://www.federalregister.gov/d/2026-25927', agencies: [{ slug: 'internal-revenue-service' }] }],
    piDocs: [],
    revision: '12/2025',
    limit: '$5,000',
    nonce: 'n0nce12345678',
    pdf: { 'last-modified': 'Thu, 08 Jan 2026 18:10:41 GMT', 'content-length': '79983' },
    releases: [{ href: '/releases/2026/12/trump-accounts-launch/', title: 'Trump Accounts launch' }],
    fail: new Set(),
    issues: [],
    comments: [],
    webhooks: [],
    githubDown: false
  };
  world.fetchImpl = vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const bare = url.split('?')[0];
    if (world.fail.has(bare)) return new Response('', { status: 503 });
    if (bare === FR_DOCS) return Response.json({ count: world.frDocs.length, results: world.frDocs });
    if (bare === FR_PI) return Response.json({ results: world.piDocs });
    if (bare === 'https://www.irs.gov/instructions/i4547') {
      return new Response(
        `<html><head><script>var csrf="${world.nonce}"</script></head><body><nav>Menu</nav><main id="content"><h1>Instructions for Form 4547 (${world.revision})</h1><p class="pubdate">Revised: ${world.revision}</p><div class="pup-in-page-search">Search ${world.nonce}</div><p>The annual contribution limit is ${world.limit}.</p>${filler}</main><footer>Generated 2026-12-23T01:00:00Z</footer></body></html>`,
        { status: 200 }
      );
    }
    if (bare === 'https://www.irs.gov/pub/irs-pdf/f4547.pdf') {
      expect(method).toBe('HEAD');
      return new Response(null, { status: 200, headers: world.pdf });
    }
    if (bare === 'https://www.whitehouse.gov/releases/') {
      const links = world.releases.map((l) => `<a href="${l.href}">${l.title}</a>`).join('');
      return new Response(`<body><main id="wp--skip-link--target">${links}<a href="/releases/other/">Tariff update</a></main></body>`, { status: 200 });
    }
    if (url.startsWith('https://api.github.com')) {
      if (world.githubDown) return Response.json({}, { status: 502 });
      if (bare.endsWith('/labels')) return Response.json({}, { status: 201 });
      if (method === 'GET') {
        const label = new URL(url).searchParams.get('labels');
        return Response.json(world.issues.filter((i) => i.state === 'open' && i.labels.includes(label)));
      }
      if (bare.endsWith('/comments')) {
        world.comments.push(JSON.parse(init.body));
        return Response.json({}, { status: 201 });
      }
      const payload = JSON.parse(init.body);
      const issue = { number: world.issues.length + 1, html_url: `https://github.com/o/r/issues/${world.issues.length + 1}`, state: 'open', ...payload };
      world.issues.push(issue);
      return Response.json(issue, { status: 201 });
    }
    if (bare === 'https://hooks.example.com/notify') {
      world.webhooks.push(JSON.parse(init.body));
      return new Response('ok', { status: 200 });
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  });
  return world;
}

const ENV = { GITHUB_TOKEN: 'ghs_secret_token', GITHUB_REPOSITORY: 'o/r', NOTIFY_WEBHOOK_URL: 'https://hooks.example.com/notify' };

describe('policy-radar', () => {
  let dir;
  let world;
  let logs;
  const run = (extra = {}) =>
    runPolicyRadar({ stateDir: dir, sources, env: ENV, fetchImpl: world.fetchImpl, sleepImpl: async () => {}, now: new Date('2026-12-23T01:00:00Z'), log: (m) => logs.push(m), ...extra });
  const statePath = () => join(dir, 'policy-snapshots.json');
  const readState = () => JSON.parse(readFileSync(statePath(), 'utf8'));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'radar-'));
    world = makeWorld();
    logs = [];
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('parses CLI args', () => {
    expect(parseArgs(['--state-dir', '/tmp/x', '--dry-run'])).toMatchObject({ stateDir: '/tmp/x', dryRun: true });
    expect(parseArgs(['--state-dir=/tmp/y'])).toMatchObject({ stateDir: '/tmp/y', dryRun: false });
  });

  it('first run with no prior state only seeds the baseline: no Issues, no webhook', async () => {
    const result = await run();
    expect(result.seeded).toBe(true);
    expect(result.alerts).toEqual([]);
    expect(world.issues).toEqual([]);
    expect(world.webhooks).toEqual([]);
    expect(world.fetchImpl.mock.calls.some(([url]) => url.startsWith('https://api.github.com'))).toBe(false);
    const state = readState();
    expect(state.initializedAt).toBe('2026-12-23T01:00:00.000Z');
    expect(state.federalRegister.seenDocumentNumbers).toEqual(['2026-25927']);
    expect(state.targets['irs-form-4547-instructions']).toMatchObject({ revision: '12/2025', consecutiveFailures: 0 });
    expect(state.targets['irs-form-4547-instructions'].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(state.targets['irs-form-4547-pdf'].pdfMeta).toEqual({ lastModified: 'Thu, 08 Jan 2026 18:10:41 GMT', contentLength: '79983' });
    expect(state.targets['whitehouse-releases'].seenLinkUrls).toEqual(['https://www.whitehouse.gov/releases/2026/12/trump-accounts-launch/']);
  });

  it('stays quiet when nothing (or only noise) changed', async () => {
    await run();
    world.nonce = 'differentNonce999';
    const result = await run();
    expect(result.seeded).toBe(false);
    expect(result.alerts).toEqual([]);
    expect(world.issues).toEqual([]);
    expect(logs).toContain('No changes detected.');
  });

  it('alerts on new FR documents, page/revision changes, PDF metadata changes and new links — webhook only for HIGH', async () => {
    await run();
    world.frDocs.push({ document_number: '2027-00011', title: 'Employer Contributions to Trump Accounts', type: 'Rule', abstract: 'Final regulations under section 128.', publication_date: '2027-01-05', html_url: 'https://www.federalregister.gov/d/2027-00011', agencies: [{ slug: 'internal-revenue-service' }] });
    world.piDocs.push({ document_number: '2027-00099', title: 'Form 4547 update', type: 'Notice', agencies: [{ slug: 'internal-revenue-service' }], html_url: 'https://www.federalregister.gov/public-inspection/2027-00099' });
    world.revision = '12/2026';
    world.limit = '$5,500';
    world.pdf = { 'last-modified': 'Fri, 01 Jan 2027 10:00:00 GMT', 'content-length': '81234' };
    world.releases.push({ href: '/releases/2027/01/spacex-share-deposit/', title: 'SpaceX share deposit for children' });

    const result = await run();
    const titles = world.issues.map((i) => i.title);
    expect(titles).toEqual([
      '[Policy radar] Federal Register 2027-00011 (Rule): Employer Contributions to Trump Accounts',
      '[Policy radar] Federal Register 2027-00099 (Notice): Form 4547 update',
      '[Policy radar] IRS Instructions for Form 4547: revision 12/2025 → 12/2026',
      '[Policy radar] IRS Form 4547 PDF: file metadata changed',
      '[Policy radar] White House Releases: 1 new matching item(s)'
    ]);
    expect(world.issues.every((i) => i.labels[0] === 'monitor:policy-change')).toBe(true);
    const fr = world.issues[0].body;
    for (const part of ['2027-00011', 'Employer Contributions to Trump Accounts', '2027-01-05', 'Final regulations under section 128.', 'https://www.federalregister.gov/d/2027-00011', '/employers/trump-account-benefit-guide/']) {
      expect(fr).toContain(part);
    }
    const page = world.issues[2].body;
    expect(page).toContain('- The annual contribution limit is $5,000.');
    expect(page).toContain('+ The annual contribution limit is $5,500.');
    expect(page).toContain('`12/2025` → `12/2026`');
    expect(page).toContain('https://childsavingslab.com/forms/form-4547-guide/');
    expect(page).toMatch(/<!-- monitor-fingerprint: [a-f0-9]{64} -->/);
    // 4 HIGH → 4 webhooks; MEDIUM link alert → none
    expect(world.webhooks).toHaveLength(4);
    expect(result.deliveries.map((d) => d.action)).toEqual(['created', 'created', 'created', 'created', 'created']);
    expect(logs.join('\n')).not.toContain('ghs_secret_token');
    expect(logs.join('\n')).not.toContain('hooks.example.com');

    // Next run: state already updated → nothing new
    const after = await run();
    expect(after.alerts).toEqual([]);
    expect(world.issues).toHaveLength(5);
  });

  it('dedups by fingerprint across runs when state was not persisted (no duplicate Issues or webhooks)', async () => {
    await run();
    const seeded = join(dir, 'seeded.json');
    copyFileSync(statePath(), seeded);
    world.frDocs.push({ document_number: '2027-00011', title: 'New rule', type: 'Rule', html_url: 'https://www.federalregister.gov/d/2027-00011', agencies: [] });
    world.limit = '$6,000';
    await run();
    expect(world.issues).toHaveLength(2);
    expect(world.webhooks).toHaveLength(2);
    copyFileSync(seeded, statePath()); // simulate the state commit having been lost
    const replay = await run();
    expect(replay.deliveries.map((d) => d.action)).toEqual(['skipped', 'skipped']);
    expect(world.issues).toHaveLength(2);
    expect(world.webhooks).toHaveLength(2);
  });

  it('raises monitor:health only after >= 4 consecutive failures, once, and resets on success', async () => {
    await run();
    world.fail.add('https://www.irs.gov/pub/irs-pdf/f4547.pdf');
    for (let i = 1; i <= 3; i += 1) {
      const r = await run();
      expect(r.alerts).toEqual([]);
      expect(readState().targets['irs-form-4547-pdf'].consecutiveFailures).toBe(i);
    }
    expect(world.issues).toEqual([]);
    // each failing run retried twice (3 attempts)
    expect(world.fetchImpl.mock.calls.filter(([url]) => url.endsWith('f4547.pdf')).length).toBe(1 + 3 * 3);

    const fourth = await run();
    expect(fourth.deliveries).toEqual([expect.objectContaining({ label: 'monitor:health', action: 'created' })]);
    expect(world.issues[0].title).toBe('[Monitor health] IRS Form 4547 PDF failing (4 consecutive runs)');
    expect(world.webhooks).toEqual([]);
    const fifth = await run();
    expect(fifth.deliveries.map((d) => d.action)).toEqual(['skipped']);
    expect(world.issues).toHaveLength(1);

    world.fail.clear();
    const healed = await run();
    expect(healed.alerts).toEqual([]);
    expect(readState().targets['irs-form-4547-pdf']).toMatchObject({ consecutiveFailures: 0, lastError: null, pdfMeta: { contentLength: '79983' } });
  });

  it('keeps the previous snapshot when a target fails, then detects changes against it', async () => {
    await run();
    const before = readState().targets['irs-form-4547-instructions'].sha256;
    world.fail.add('https://www.irs.gov/instructions/i4547');
    await run();
    expect(readState().targets['irs-form-4547-instructions'].sha256).toBe(before);
    world.fail.clear();
    world.limit = '$7,000';
    const r = await run();
    expect(r.alerts.map((a) => a.kind)).toEqual(['page']);
  });

  it('does not alert for Federal Register docs until both feeds have a baseline', async () => {
    world.fail.add(FR_PI);
    await run();
    world.fail.clear();
    world.piDocs.push({ document_number: '2027-00099', title: 'Trump Account notice', type: 'Notice', agencies: [{ slug: 'treasury-department' }] });
    const second = await run();
    expect(second.alerts).toEqual([]);
    world.piDocs.push({ document_number: '2027-00100', title: 'Another Trump Account notice', type: 'Notice', agencies: [{ slug: 'treasury-department' }] });
    const third = await run();
    expect(third.alerts.map((a) => a.title)).toEqual(['[Policy radar] Federal Register 2027-00100 (Notice): Another Trump Account notice']);
  });

  it('dry-run never calls GitHub or the webhook, and still writes state', async () => {
    await run();
    world.limit = '$9,999';
    const r = await run({ dryRun: true });
    expect(r.deliveries.map((d) => d.action)).toEqual(['dry-run']);
    expect(world.fetchImpl.mock.calls.some(([url]) => url.startsWith('https://api.github.com') || url.includes('hooks.example.com'))).toBe(false);
    expect(existsSync(statePath())).toBe(true);
  });

  it('fails the run without writing state when Issue delivery fails (so the next run retries)', async () => {
    await run();
    const seededState = readFileSync(statePath(), 'utf8');
    world.limit = '$1';
    world.githubDown = true;
    await expect(run()).rejects.toThrow(/HTTP 502/);
    expect(readFileSync(statePath(), 'utf8')).toBe(seededState);
  });
});
