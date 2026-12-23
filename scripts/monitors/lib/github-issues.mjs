/**
 * GitHub REST API Issues client with label auto-provisioning and fingerprint deduplication.
 * Uses native fetch and GITHUB_TOKEN (never logs the token).
 */

export const MONITOR_LABELS = {
  'monitor:policy-change': { color: 'd93f0b', description: 'Official policy or Federal Register change detected' },
  'monitor:gsc-alert': { color: 'b60205', description: 'Google Search Console AI or organic traffic anomaly' },
  'monitor:weekly-digest': { color: '0e8a16', description: 'Weekly Search Console AI vs. classic traffic digest' },
  'monitor:health': { color: 'fbca04', description: 'Monitor fetch failure or health notice' }
};

/**
 * Pure helper: find an existing open issue matching the target fingerprint.
 * @param {Array<{ number: number, body?: string, html_url?: string }>} openIssues
 * @param {string} fingerprint
 * @returns {{ number: number, body?: string, html_url?: string } | null}
 */
export function findMatchingIssue(openIssues, fingerprint) {
  void openIssues;
  void fingerprint;
  throw new Error('TODO(phase-2): implement findMatchingIssue');
}

/**
 * Ensure a label exists in the repository (idempotent; ignores HTTP 422 already_exists).
 * @param {{ repo: string, token: string, label: string, fetchImpl?: typeof fetch }} params
 * @returns {Promise<void>}
 */
export async function ensureLabel(params) {
  void params;
  throw new Error('TODO(phase-2): implement ensureLabel');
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
  void params;
  throw new Error('TODO(phase-2): implement reportIssueWithDedup');
}
