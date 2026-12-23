/**
 * HTTP fetch utilities with explicit User-Agent, timeout, and exponential backoff retry.
 * Zero external dependencies (Node 22+ native fetch).
 */

export const DEFAULT_USER_AGENT = 'childsavingslab-monitor/1.0 (+https://childsavingslab.com)';
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RETRIES = 2;

/**
 * Fetch a URL with retry on network errors, timeouts, 403, 429, and 5xx responses.
 * @param {string} url
 * @param {object} [options]
 * @param {string} [options.method='GET']
 * @param {Record<string, string>} [options.headers]
 * @param {string} [options.body]
 * @param {number} [options.timeoutMs=15000]
 * @param {number} [options.maxRetries=2]
 * @param {number} [options.baseDelayMs=1000]
 * @param {typeof fetch} [options.fetchImpl=globalThis.fetch]
 * @param {(ms: number) => Promise<void>} [options.sleepImpl]
 * @returns {Promise<{ ok: boolean, status: number, url: string, headers: Headers, text: string, attempts: number, error?: string }>}
 */
export async function fetchWithRetry(url, options = {}) {
  void url;
  void options;
  throw new Error('TODO(phase-2): implement fetchWithRetry');
}
