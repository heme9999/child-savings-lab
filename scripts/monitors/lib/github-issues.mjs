/**
 * GitHub REST API Issues client with label auto-provisioning and fingerprint deduplication.
 * Uses native fetch and GITHUB_TOKEN (never logs the token; errors carry only method, path and status).
 */

import { embedFingerprint, extractFingerprint } from './fingerprint.mjs';
import { DEFAULT_USER_AGENT } from './http.mjs';

export const GITHUB_API = 'https://api.github.com';

export const MONITOR_LABELS = {
  'monitor:policy-change': { color: 'd93f0b', description: 'Official policy or Federal Register change detected' },
  'monitor:gsc-alert': { color: 'b60205', description: 'Google Search Console AI or organic traffic anomaly' },
  'monitor:weekly-digest': { color: '0e8a16', description: 'Weekly Search Console AI vs. classic traffic digest' },
  'monitor:health': { color: 'fbca04', description: 'Monitor fetch failure or health notice' }
};

const MAX_TITLE = 240;
const MAX_BODY = 60_000;

/**
 * Pure helper: find an existing open issue matching the target fingerprint (pull requests ignored).
 * @param {Array<{ number: number, body?: string, html_url?: string, pull_request?: object }>} openIssues
 * @param {string} fingerprint
 * @returns {{ number: number, body?: string, html_url?: string } | null}
 */
export function findMatchingIssue(openIssues, fingerprint) {
  const target = String(fingerprint ?? '').toLowerCase();
  if (!target) return null;
  return (openIssues ?? []).find((issue) => !issue?.pull_request && extractFingerprint(issue?.body) === target) ?? null;
}

async function githubRequest({ token, method, path, body, fetchImpl = globalThis.fetch }) {
  let response;
  try {
    response = await fetchImpl(`${GITHUB_API}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': DEFAULT_USER_AGENT,
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000)
    });
  } catch {
    throw new Error(`GitHub API ${method} ${path.split('?')[0]} failed: network error or timeout`);
  }
  let json = null;
  try {
    json = await response.json();
  } catch {
    /* empty body */
  }
  return { status: response.status, ok: response.ok, json };
}

/**
 * Ensure a label exists in the repository (idempotent; ignores HTTP 422 already_exists).
 * @param {{ repo: string, token: string, label: string, fetchImpl?: typeof fetch }} params
 * @returns {Promise<void>}
 */
export async function ensureLabel({ repo, token, label, fetchImpl }) {
  const meta = MONITOR_LABELS[label] ?? { color: 'ededed', description: 'Monitor' };
  const res = await githubRequest({
    token,
    method: 'POST',
    path: `/repos/${repo}/labels`,
    body: { name: label, color: meta.color, description: meta.description },
    fetchImpl
  });
  if (res.ok || res.status === 422) return;
  throw new Error(`GitHub API POST /repos/${repo}/labels failed: HTTP ${res.status}`);
}

/**
 * List recent open issues carrying `label` (newest first, up to 100).
 * @param {{ repo: string, token: string, label: string, fetchImpl?: typeof fetch }} params
 * @returns {Promise<Array<object>>}
 */
export async function listOpenIssues({ repo, token, label, fetchImpl }) {
  const path = `/repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100&sort=created&direction=desc`;
  const res = await githubRequest({ token, method: 'GET', path, fetchImpl });
  if (!res.ok) throw new Error(`GitHub API GET /repos/${repo}/issues failed: HTTP ${res.status}`);
  return Array.isArray(res.json) ? res.json : [];
}

/**
 * Create a new GitHub Issue with embedded fingerprint, or skip / comment if an open issue with the same fingerprint exists.
 * @param {object} params
 * @param {string} params.repo - "owner/name"
 * @param {string} params.token
 * @param {string} params.label
 * @param {string} params.title
 * @param {string} params.body
 * @param {string} params.fingerprint
 * @param {'skip' | 'comment'} [params.onDuplicate='skip']
 * @param {string} [params.duplicateComment]
 * @param {boolean} [params.dryRun=false]
 * @param {typeof fetch} [params.fetchImpl=globalThis.fetch]
 * @returns {Promise<{ action: 'created' | 'skipped' | 'commented' | 'dry-run', issueNumber?: number, url?: string }>}
 */
export async function reportIssueWithDedup(params) {
  const { repo, token, label, title, body, fingerprint, onDuplicate = 'skip', duplicateComment, dryRun = false, fetchImpl } = params;
  if (dryRun) return { action: 'dry-run' };
  if (!repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required to report issues (use --dry-run locally).');

  await ensureLabel({ repo, token, label, fetchImpl });
  const existing = findMatchingIssue(await listOpenIssues({ repo, token, label, fetchImpl }), fingerprint);

  if (existing) {
    if (onDuplicate !== 'comment' || !duplicateComment) {
      return { action: 'skipped', issueNumber: existing.number, url: existing.html_url };
    }
    const res = await githubRequest({
      token,
      method: 'POST',
      path: `/repos/${repo}/issues/${existing.number}/comments`,
      body: { body: duplicateComment.slice(0, MAX_BODY) },
      fetchImpl
    });
    if (!res.ok) throw new Error(`GitHub API POST /repos/${repo}/issues/${existing.number}/comments failed: HTTP ${res.status}`);
    return { action: 'commented', issueNumber: existing.number, url: existing.html_url };
  }

  const res = await githubRequest({
    token,
    method: 'POST',
    path: `/repos/${repo}/issues`,
    body: {
      title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title,
      body: embedFingerprint(body.slice(0, MAX_BODY), fingerprint),
      labels: [label]
    },
    fetchImpl
  });
  if (!res.ok) throw new Error(`GitHub API POST /repos/${repo}/issues failed: HTTP ${res.status}`);
  return { action: 'created', issueNumber: res.json?.number, url: res.json?.html_url };
}
