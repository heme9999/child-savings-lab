import { describe, expect, it, vi } from 'vitest';
import { computeFingerprint, embedFingerprint, extractFingerprint } from '../lib/fingerprint.mjs';
import { MONITOR_LABELS, ensureLabel, findMatchingIssue, reportIssueWithDedup } from '../lib/github-issues.mjs';

const TOKEN = 'ghs_SUPERSECRETTOKEN123';

/** In-memory GitHub Issues API mock. */
function githubMock({ labelStatus = 201, failCreate = false } = {}) {
  const issues = [];
  const comments = [];
  const calls = [];
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, auth: init.headers?.Authorization });
    if (url.endsWith('/labels')) return Response.json({ message: 'Validation Failed', errors: [{ code: 'already_exists' }] }, { status: labelStatus });
    if (method === 'GET' && url.includes('/issues?')) {
      const label = new URL(url).searchParams.get('labels');
      return Response.json(issues.filter((i) => i.state === 'open' && i.labels.includes(label)));
    }
    if (method === 'POST' && url.endsWith('/comments')) {
      comments.push({ url, body: JSON.parse(init.body).body });
      return Response.json({ id: comments.length }, { status: 201 });
    }
    if (method === 'POST' && url.endsWith('/issues')) {
      if (failCreate) return Response.json({ message: 'nope' }, { status: 500 });
      const payload = JSON.parse(init.body);
      const issue = { number: issues.length + 1, html_url: `https://github.com/o/r/issues/${issues.length + 1}`, state: 'open', title: payload.title, body: payload.body, labels: payload.labels };
      issues.push(issue);
      return Response.json(issue, { status: 201 });
    }
    throw new Error(`unexpected ${method} ${url}`);
  });
  return { fetchImpl, issues, comments, calls };
}

const base = (mock, extra = {}) => ({
  repo: 'o/r',
  token: TOKEN,
  label: 'monitor:policy-change',
  title: 'New rule',
  body: 'Body',
  fingerprint: computeFingerprint(['fr', '2026-25927']),
  fetchImpl: mock.fetchImpl,
  ...extra
});

describe('fingerprint and github-issues', () => {
  it('computes, embeds, and extracts deterministic SHA-256 fingerprint comments', () => {
    const fp = computeFingerprint(['policy', '2026-25926']);
    expect(fp).toMatch(/^[a-f0-9]{64}$/);
    expect(computeFingerprint(['policy', '2026-25926'])).toBe(fp);
    expect(computeFingerprint(['policy', '2026-25927'])).not.toBe(fp);
    const body = embedFingerprint('New Federal Register rule.', fp);
    expect(body).toContain(`<!-- monitor-fingerprint: ${fp} -->`);
    expect(extractFingerprint(body)).toBe(fp);
    expect(extractFingerprint('no marker')).toBeNull();
  });

  it('matches an open issue containing the same monitor-fingerprint comment', () => {
    const fp = computeFingerprint('a');
    const other = computeFingerprint('b');
    const issues = [
      { number: 1, body: embedFingerprint('x', other) },
      { number: 2, body: embedFingerprint('y', fp), pull_request: {} },
      { number: 3, body: embedFingerprint('z', fp) },
      { number: 4, body: null }
    ];
    expect(findMatchingIssue(issues, fp)?.number).toBe(3);
    expect(findMatchingIssue(issues, computeFingerprint('c'))).toBeNull();
    expect(findMatchingIssue([], fp)).toBeNull();
  });

  it('skips creating a duplicate issue when an open issue has the same fingerprint', async () => {
    const mock = githubMock();
    const first = await reportIssueWithDedup(base(mock));
    expect(first).toMatchObject({ action: 'created', issueNumber: 1 });
    expect(extractFingerprint(mock.issues[0].body)).toBe(base(mock).fingerprint);
    expect(mock.issues[0].labels).toEqual(['monitor:policy-change']);

    const second = await reportIssueWithDedup(base(mock));
    expect(second).toMatchObject({ action: 'skipped', issueNumber: 1 });
    expect(mock.issues).toHaveLength(1);

    const commented = await reportIssueWithDedup(base(mock, { onDuplicate: 'comment', duplicateComment: 'still happening' }));
    expect(commented).toMatchObject({ action: 'commented', issueNumber: 1 });
    expect(mock.comments).toEqual([{ url: 'https://api.github.com/repos/o/r/issues/1/comments', body: 'still happening' }]);
    expect(mock.issues).toHaveLength(1);

    // A closed issue no longer blocks a new one (incident recurred)
    mock.issues[0].state = 'closed';
    expect((await reportIssueWithDedup(base(mock))).action).toBe('created');
    // Same fingerprint under a different label is a different alert stream
    expect((await reportIssueWithDedup(base(mock, { label: 'monitor:health' }))).action).toBe('created');
  });

  it('ensures monitor labels exist before creating an issue and ignores HTTP 422 already_exists', async () => {
    const mock = githubMock({ labelStatus: 422 });
    await expect(ensureLabel({ repo: 'o/r', token: TOKEN, label: 'monitor:gsc-alert', fetchImpl: mock.fetchImpl })).resolves.toBeUndefined();
    await reportIssueWithDedup(base(mock));
    const order = mock.calls.map((c) => `${c.method} ${c.url.replace('https://api.github.com', '').split('?')[0]}`);
    expect(order.slice(1)).toEqual(['POST /repos/o/r/labels', 'GET /repos/o/r/issues', 'POST /repos/o/r/issues']);
    expect(Object.keys(MONITOR_LABELS)).toEqual(['monitor:policy-change', 'monitor:gsc-alert', 'monitor:weekly-digest', 'monitor:health']);
    const forbidden = githubMock({ labelStatus: 403 });
    await expect(ensureLabel({ repo: 'o/r', token: TOKEN, label: 'monitor:health', fetchImpl: forbidden.fetchImpl })).rejects.toThrow('HTTP 403');
  });

  it('never logs GITHUB_TOKEN in error messages or dry-run output', async () => {
    const mock = githubMock({ failCreate: true });
    let message = '';
    try {
      await reportIssueWithDedup(base(mock));
    } catch (error) {
      message = error.message;
    }
    expect(message).toMatch(/HTTP 500/);
    expect(message).not.toContain(TOKEN);
    expect(mock.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);

    const dry = githubMock();
    await expect(reportIssueWithDedup(base(dry, { dryRun: true }))).resolves.toEqual({ action: 'dry-run' });
    expect(dry.fetchImpl).not.toHaveBeenCalled();
    await expect(reportIssueWithDedup(base(dry, { token: '' }))).rejects.toThrow(/GITHUB_TOKEN/);

    const network = async () => {
      throw new TypeError(`fetch failed for ${TOKEN}`);
    };
    await expect(reportIssueWithDedup(base({ fetchImpl: network }))).rejects.not.toThrow(TOKEN);
  });
});
