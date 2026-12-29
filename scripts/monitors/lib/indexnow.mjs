/**
 * IndexNow submission helpers (protocol: https://www.indexnow.org/documentation, read 2026-12-29).
 *
 * Relied on from the documentation and FAQ:
 * - Key: 8-128 characters of a-z, A-Z, 0-9 or '-'; we use 32 lowercase hex characters, which also meets
 *   the documentation's stricter "hexadecimal" wording.
 * - Key file: UTF-8 text file `{key}.txt` at the host root containing the key; then no keyLocation is
 *   required, but sending it is allowed and makes the location explicit.
 * - Batch: POST JSON `{ host, key, keyLocation, urlList }` with `Content-Type: application/json; charset=utf-8`,
 *   at most 10,000 URLs. Submitting to one endpoint shares the URLs with every participating engine.
 * - Responses: 200 submitted; 202 received, key validation pending; 400 invalid format; 403 key not valid
 *   (key file missing or wrong); 422 URLs not on the host / key does not match; 429 too many requests.
 * - Submit only URLs that were added or meaningfully updated, not the whole site, and not old changes
 *   retroactively (sitemaps with accurate lastmod cover those).
 *
 * The key is public by design (anyone can read the key file); it is not a credential.
 */

import { describeFetchError } from './http.mjs';

export const INDEXNOW_KEY = '7fb756f70bf783456f8efb39c54fc615';
export const SITE_ORIGIN = 'https://childsavingslab.com';
export const SITE_HOST = 'childsavingslab.com';
export const KEY_LOCATION = `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`;
export const SITEMAP_INDEX = `${SITE_ORIGIN}/sitemap-index.xml`;
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_STATE_FILE = 'indexnow-state.json';
export const MAX_URLS_PER_REQUEST = 10_000;
export const USER_AGENT = 'childsavingslab-indexnow/1.0 (+https://childsavingslab.com)';
export const TIMEOUT_MS = 20_000;

export function createEmptyIndexNowState() {
  return { schemaVersion: 1, initializedAt: null, lastSubmittedAt: null, submitted: {} };
}

/** One request, no redirect following (a redirect is not a 200), bounded by a timeout. Never throws. */
export async function request(url, { method = 'GET', headers = {}, body, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  try {
    const response = await fetchImpl(url, {
      method,
      headers: { 'User-Agent': USER_AGENT, ...headers },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = method === 'HEAD' ? '' : await response.text();
    return { status: response.status, headers: response.headers, text };
  } catch (error) {
    return { status: 0, headers: new Headers(), text: '', error: describeFetchError(error) };
  }
}

export async function verifyKeyFile({ fetchImpl } = {}) {
  const res = await request(KEY_LOCATION, { fetchImpl, headers: { Accept: 'text/plain' } });
  if (res.status !== 200) return { ok: false, reason: `key file returned ${res.error ?? `HTTP ${res.status}`}` };
  const type = res.headers.get('content-type') ?? '';
  if (!/^text\/plain\b/i.test(type)) return { ok: false, reason: `key file content-type is ${type || '(none)'}, expected text/plain` };
  if (res.text.trim() !== INDEXNOW_KEY) return { ok: false, reason: 'key file does not contain exactly the key' };
  return { ok: true };
}

function decode(value) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

/** `<url>` entries from one sitemap document. */
export function parseUrlset(xml) {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
    loc: decode(body.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1] ?? ''),
    lastmod: body.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/)?.[1] ?? null
  })).filter((entry) => entry.loc);
}

export function parseSitemapIndex(xml) {
  return [...xml.matchAll(/<sitemap>[\s\S]*?<loc>\s*([^<]+?)\s*<\/loc>[\s\S]*?<\/sitemap>/g)].map(([, loc]) => decode(loc));
}

export function isSiteUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === SITE_ORIGIN && !url.username && !url.password && !url.search && !url.hash && url.href === value;
  } catch {
    return false;
  }
}

/** Live sitemap -> Map(url -> lastmod). Throws on any fetch or format failure (nothing is submitted). */
export async function readLiveSitemap({ fetchImpl } = {}) {
  const index = await request(SITEMAP_INDEX, { fetchImpl, headers: { Accept: 'application/xml' } });
  if (index.status !== 200) throw new Error(`sitemap index returned ${index.error ?? `HTTP ${index.status}`}`);
  const children = parseSitemapIndex(index.text);
  if (!children.length) throw new Error('sitemap index lists no child sitemaps');
  const entries = new Map();
  for (const child of children) {
    if (!isSiteUrl(child)) throw new Error(`sitemap index points off-site: ${child}`);
    const res = await request(child, { fetchImpl, headers: { Accept: 'application/xml' } });
    if (res.status !== 200) throw new Error(`${child} returned ${res.error ?? `HTTP ${res.status}`}`);
    for (const { loc, lastmod } of parseUrlset(res.text)) entries.set(loc, lastmod ?? '');
  }
  if (!entries.size) throw new Error('live sitemap has no URLs');
  return entries;
}

/** URLs whose sitemap lastmod differs from what was last accepted by IndexNow (new pages included). */
export function changedUrls(sitemap, state) {
  return [...sitemap.entries()].filter(([url, lastmod]) => state.submitted[url] !== lastmod).map(([url]) => url).sort();
}

/** 200, indexable, self-canonical, on https://childsavingslab.com. Returns null when eligible, else a reason. */
export async function ineligibleReason(url, { fetchImpl } = {}) {
  if (!isSiteUrl(url)) return 'not a canonical https://childsavingslab.com URL';
  const res = await request(url, { fetchImpl, headers: { Accept: 'text/html' } });
  if (res.status !== 200) return res.error ?? `HTTP ${res.status}`;
  if (/noindex/i.test(res.headers.get('x-robots-tag') ?? '')) return 'X-Robots-Tag noindex';
  const robotsMeta = [...res.text.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag).find((tag) => /name=["']?robots["']?/i.test(tag));
  if (robotsMeta && /noindex/i.test(robotsMeta)) return 'meta robots noindex';
  const canonicalTag = [...res.text.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag).find((tag) => /rel=["']?canonical["']?/i.test(tag));
  const canonical = canonicalTag?.match(/href=["']([^"']+)["']/i)?.[1];
  if (!canonical) return 'no canonical link';
  if (decode(canonical) !== url) return `canonical points to ${decode(canonical)}`;
  return null;
}

export function submissionBody(urls) {
  return JSON.stringify({ host: SITE_HOST, key: INDEXNOW_KEY, keyLocation: KEY_LOCATION, urlList: urls });
}

const RESPONSE_HELP = {
  400: 'IndexNow rejected the request format (400). Nothing was recorded; check the payload.',
  403: 'IndexNow says the key is not valid (403): the key file is missing or does not match. Nothing was recorded.',
  422: 'IndexNow rejected the URLs or key (422): URLs not on the key host, or key/schema mismatch. Nothing was recorded.',
  429: 'IndexNow rate-limited the request (429). Nothing was recorded; the same URLs stay pending for the next run.'
};

/** POST once. Only 200 and 202 count as accepted. */
export async function submit(urls, { fetchImpl } = {}) {
  if (!urls.length) return { accepted: true, status: null, message: 'nothing to submit' };
  if (urls.length > MAX_URLS_PER_REQUEST) throw new Error(`refusing to submit ${urls.length} URLs in one request (limit ${MAX_URLS_PER_REQUEST})`);
  const res = await request(INDEXNOW_ENDPOINT, {
    method: 'POST',
    fetchImpl,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: submissionBody(urls)
  });
  if (res.status === 200 || res.status === 202) {
    return { accepted: true, status: res.status, message: res.status === 202 ? 'accepted (202): key validation pending' : 'submitted (200)' };
  }
  if (res.status === 0) return { accepted: false, status: 0, message: `IndexNow request failed (${res.error}). Nothing was recorded; URLs stay pending.` };
  const retryAfter = res.status === 429 ? res.headers.get('retry-after') : null;
  const message = RESPONSE_HELP[res.status] ?? `IndexNow returned HTTP ${res.status}. Nothing was recorded; URLs stay pending.`;
  return { accepted: false, status: res.status, message: retryAfter ? `${message} Retry-After: ${retryAfter}.` : message };
}
