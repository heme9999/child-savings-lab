import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_USER_AGENT, fetchWithRetry } from '../lib/http.mjs';

const sleepImpl = vi.fn(async () => {});

describe('http fetchWithRetry', () => {
  it('sends a descriptive User-Agent and a timeout signal', async () => {
    const fetchImpl = vi.fn(async () => new Response('hi', { status: 200 }));
    const res = await fetchWithRetry('https://example.gov/', { fetchImpl, sleepImpl });
    expect(res).toMatchObject({ ok: true, status: 200, text: 'hi', attempts: 1 });
    const init = fetchImpl.mock.calls[0][1];
    expect(init.headers['User-Agent']).toBe(DEFAULT_USER_AGENT);
    expect(DEFAULT_USER_AGENT).toMatch(/childsavingslab-monitor\/\d.*https:\/\/childsavingslab\.com/);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('retries up to 2 times with exponential backoff on 403/429/5xx/network errors', async () => {
    sleepImpl.mockClear();
    const responses = [() => new Response('', { status: 503 }), () => Promise.reject(new TypeError('fetch failed')), () => new Response('ok', { status: 200 })];
    const fetchImpl = vi.fn(async () => responses.shift()());
    const res = await fetchWithRetry('https://example.gov/', { fetchImpl, sleepImpl, baseDelayMs: 100 });
    expect(res).toMatchObject({ ok: true, attempts: 3 });
    expect(sleepImpl.mock.calls.map((c) => c[0])).toEqual([100, 200]);

    const always403 = vi.fn(async () => new Response('', { status: 403 }));
    const failed = await fetchWithRetry('https://example.gov/', { fetchImpl: always403, sleepImpl });
    expect(failed).toMatchObject({ ok: false, status: 403, attempts: 3, error: 'HTTP 403' });
    expect(always403).toHaveBeenCalledTimes(3);
  });

  it('does not retry non-retryable statuses and reports timeouts without throwing', async () => {
    const notFound = vi.fn(async () => new Response('', { status: 404 }));
    expect(await fetchWithRetry('https://example.gov/x', { fetchImpl: notFound, sleepImpl })).toMatchObject({ ok: false, status: 404, attempts: 1 });
    const timeout = vi.fn(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    expect(await fetchWithRetry('https://example.gov/x', { fetchImpl: timeout, sleepImpl })).toMatchObject({ ok: false, status: 0, error: 'timeout', attempts: 3 });
  });

  it('really aborts a hung request after timeoutMs', async () => {
    const hang = (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
    const res = await fetchWithRetry('https://example.gov/x', { fetchImpl: hang, sleepImpl, timeoutMs: 20, maxRetries: 0 });
    expect(res).toMatchObject({ ok: false, error: 'timeout', attempts: 1 });
  });
});
