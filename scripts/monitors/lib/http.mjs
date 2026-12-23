/**
 * HTTP fetch utilities with explicit User-Agent, timeout, and exponential backoff retry.
 * Zero external dependencies (Node 22+ native fetch).
 */

export const DEFAULT_USER_AGENT = 'childsavingslab-monitor/1.0 (+https://childsavingslab.com)';
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RETRIES = 2;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether an HTTP status should be retried (403 is included because government CDNs
 * occasionally return transient 403s to automated clients).
 * @param {number} status
 * @returns {boolean}
 */
export function isRetryableStatus(status) {
  return status === 403 || status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * Describe a fetch failure without leaking URLs, query strings or credentials.
 * @param {unknown} error
 * @returns {string}
 */
export function describeFetchError(error) {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : '';
  if (name === 'TimeoutError' || name === 'AbortError') return 'timeout';
  const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : null;
  const code = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : '';
  return code ? `network error (${code})` : 'network error';
}

/**
 * Fetch a URL with retry on network errors, timeouts, 403, 408, 429, and 5xx responses.
 * Never throws: failures are returned as `{ ok: false, error }`.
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
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRetries = DEFAULT_MAX_RETRIES,
    baseDelayMs = 1000,
    fetchImpl = globalThis.fetch,
    sleepImpl = defaultSleep
  } = options;

  const requestHeaders = {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
    ...headers
  };

  let last = { ok: false, status: 0, url, headers: new Headers(), text: '', attempts: 0, error: 'not attempted' };

  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    if (attempt > 1) await sleepImpl(baseDelayMs * 2 ** (attempt - 2));
    try {
      const response = await fetchImpl(url, {
        method,
        headers: requestHeaders,
        body,
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs)
      });
      const text = method === 'HEAD' ? '' : await response.text();
      last = {
        ok: response.ok,
        status: response.status,
        url: response.url || url,
        headers: response.headers,
        text,
        attempts: attempt,
        ...(response.ok ? {} : { error: `HTTP ${response.status}` })
      };
      if (response.ok || !isRetryableStatus(response.status)) return last;
    } catch (error) {
      last = { ok: false, status: 0, url, headers: new Headers(), text: '', attempts: attempt, error: describeFetchError(error) };
    }
  }
  return last;
}
