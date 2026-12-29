// Content manifest: sitemap <lastmod> moves only when a page's reader-visible content changes.
//
// The fingerprint of a built page is its <title>, meta description, the visible text inside <main>,
// and the link targets, image sources and image alt text inside <main>, all normalised.
// Excluded on purpose: the site header and footer (outside <main>), <script>, <style>, <template>,
// <noscript>, class names and other attributes, JSON-LD and other <head> metadata, and the content
// hash Vite adds to /_astro/ asset file names.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

export const manifestPath = 'content-manifest.json';
export const manifestVersion = 1;

const collapse = (value) => value.normalize('NFC').replace(/\s+/g, ' ').trim();

/** `/_astro/Name.AbC123_x.css` -> `/_astro/Name.css`, so a rebuilt asset bundle is not a content change. */
export function normaliseUrl(value, pageUrl) {
  const raw = collapse(value ?? '');
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw, pageUrl);
  } catch {
    return raw;
  }
  if (url.origin === new URL(pageUrl).origin) {
    const path = url.pathname.replace(/^(\/_astro\/.+?)\.[A-Za-z0-9_-]{8}(\.[a-z0-9]+)$/i, '$1$2');
    return `${path}${url.search}${url.hash}`;
  }
  return url.href;
}

export function contentFingerprint(html, pageUrl) {
  const { document } = new JSDOM(html).window;
  const title = collapse(document.querySelector('title')?.textContent ?? '');
  const description = collapse(document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '');
  const main = document.querySelector('main');
  if (!main) throw new Error(`${pageUrl}: no <main> element to fingerprint`);
  const copy = main.cloneNode(true);
  copy.querySelectorAll('script, style, template, noscript').forEach((node) => node.remove());
  // Text nodes joined with a space, so markup reflow between elements is not a change.
  const walker = document.createTreeWalker(copy, 4 /* NodeFilter.SHOW_TEXT */);
  const parts = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.nodeValue);
  const text = collapse(parts.join(' '));
  const links = [...copy.querySelectorAll('a[href], area[href]')].map((node) => normaliseUrl(node.getAttribute('href'), pageUrl));
  const images = [...copy.querySelectorAll('img, source, image')].map((node) => [
    normaliseUrl(node.getAttribute('src') ?? node.getAttribute('href') ?? node.getAttribute('xlink:href') ?? '', pageUrl),
    collapse(node.getAttribute('srcset') ?? '').split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
      const [src, ...size] = part.split(/\s+/);
      return [normaliseUrl(src, pageUrl), ...size].join(' ');
    }).join(', '),
    collapse(node.getAttribute('alt') ?? '')
  ].join(' | '));
  return JSON.stringify({ title, description, text, links, images });
}

export function contentHash(html, pageUrl) {
  return `sha256:${createHash('sha256').update(contentFingerprint(html, pageUrl)).digest('hex')}`;
}

/** Hashes for every indexable page in a build manifest (from site-manifest.mjs readBuildManifest). */
export function hashBuiltPages(pages, siteUrl) {
  const hashes = {};
  for (const page of pages.filter((item) => !item.isError && !item.noindex)) {
    const url = new URL(page.route, siteUrl).href;
    hashes[url] = contentHash(page.html, url);
  }
  return Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b)));
}

export function readManifest(path = manifestPath) {
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  if (manifest.version !== manifestVersion || typeof manifest.pages !== 'object') throw new Error(`${path}: unsupported content manifest format`);
  return manifest;
}

export function serialiseManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Pure update: unchanged hash keeps its lastmod; new or changed hash gets `now`; removed pages are dropped.
 * `now` must be an ISO timestamp (the sitemap's existing format is `YYYY-MM-DDTHH:mm:ss.sssZ`).
 */
export function updateManifest(manifest, hashes, now) {
  // Whole seconds, matching the existing sitemap format (YYYY-MM-DDTHH:mm:ss.000Z).
  const stamp = new Date(Math.floor(Date.parse(now) / 1000) * 1000).toISOString();
  const previous = manifest?.pages ?? {};
  const pages = {};
  const added = [];
  const changed = [];
  for (const [url, hash] of Object.entries(hashes)) {
    const entry = previous[url];
    if (!entry) added.push(url);
    else if (entry.hash !== hash) changed.push(url);
    pages[url] = entry && entry.hash === hash ? { hash, lastmod: entry.lastmod } : { hash, lastmod: stamp };
  }
  const removed = Object.keys(previous).filter((url) => !(url in hashes));
  const sorted = Object.fromEntries(Object.entries(pages).sort(([a], [b]) => a.localeCompare(b)));
  return { manifest: { version: manifestVersion, pages: sorted }, added, changed, removed };
}

/** Failures when the committed manifest no longer describes the build. */
export function checkManifest(manifest, hashes) {
  const failures = [];
  for (const [url, hash] of Object.entries(hashes)) {
    const entry = manifest.pages[url];
    if (!entry) failures.push(`${url}: new page is missing from ${manifestPath}`);
    else if (entry.hash !== hash) failures.push(`${url}: visible content changed but ${manifestPath} still has the old hash`);
    if (entry && Number.isNaN(Date.parse(entry.lastmod))) failures.push(`${url}: invalid lastmod ${entry.lastmod}`);
  }
  for (const url of Object.keys(manifest.pages)) if (!(url in hashes)) failures.push(`${url}: page no longer exists but is still in ${manifestPath}`);
  return failures;
}

/** Every sitemap <url> must carry exactly the manifest lastmod. */
export function checkSitemapLastmod(manifest, sitemapXmls) {
  const failures = [];
  for (const xml of sitemapXmls) {
    for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = body.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1];
      const lastmod = body.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/)?.[1];
      const expected = manifest.pages[loc]?.lastmod;
      if (!expected) failures.push(`${loc}: sitemap URL has no manifest entry`);
      else if (lastmod !== expected) failures.push(`${loc}: sitemap lastmod ${lastmod ?? '(none)'} differs from manifest ${expected}`);
    }
  }
  return failures;
}
