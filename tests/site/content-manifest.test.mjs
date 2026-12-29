import { describe, expect, it } from 'vitest';
import { checkManifest, checkSitemapLastmod, contentHash, normaliseUrl, updateManifest } from '../../scripts/lib/content-manifest.mjs';

const site = 'https://childsavingslab.com';
const a = `${site}/guides/a/`;
const b = `${site}/guides/b/`;
const old = '2026-12-16T02:58:28.000Z';
const now = '2026-12-30T08:00:00.000Z';

function page({
  title = 'Guide A | Child Savings Lab',
  description = 'What this guide covers.',
  main = '<h1>Guide A</h1><p class="lede">Plain words.</p><a href="/sources/">Sources</a><img src="/social/a.png" alt="Chart">',
  footer = '<p>Most recent source check: December 22, 2026</p>',
  css = '/_astro/BaseLayout.BqoT_OVH.css',
  script = '<script>console.log(1)</script>',
  head = ''
} = {}) {
  return `<!doctype html><html><head><title>${title}</title><meta name="description" content="${description}"><link rel="stylesheet" href="${css}">${head}<script type="application/ld+json">{"dateModified":"2026-12-22"}</script></head>`
    + `<body><header><a href="/">Home</a></header><main id="main-content">${main}<style>.x{color:red}</style>${script}</main><footer>${footer}<span>© 2026</span></footer>${script}</body></html>`;
}

const base = contentHash(page(), a);
const moved = (html) => contentHash(html, a) !== base;

describe('content hash ignores non-content edits', () => {
  it('is stable across repeated builds of the same page', () => {
    expect(contentHash(page(), a)).toBe(base);
    expect(contentHash(page(), a)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
  it('ignores footer-only edits, including the shared source-check date and copyright year', () => {
    expect(moved(page({ footer: '<p>Most recent source check: December 25, 2026</p><a href="/new/">New</a>' }))).toBe(false);
  });
  it('ignores CSS edits: stylesheet hash, inline <style>, and class names', () => {
    expect(moved(page({ css: '/_astro/BaseLayout.Zz9_aaaa.css' }))).toBe(false);
    expect(moved(page({ main: '<h1 class="big">Guide A</h1><p class="lede other">Plain words.</p><a class="btn" href="/sources/">Sources</a><img class="wide" src="/social/a.png" alt="Chart">' }))).toBe(false);
  });
  it('ignores script-only edits and head metadata such as JSON-LD dateModified', () => {
    expect(moved(page({ script: '<script>console.log(2)</script><script src="/_astro/x.Bh9o7SW9.js"></script>' }))).toBe(false);
    expect(moved(page({ head: '<meta property="og:image" content="/social/other.png"><script type="application/ld+json">{"dateModified":"2026-12-29"}</script>' }))).toBe(false);
  });
  it('ignores whitespace and markup reflow that leaves visible text the same', () => {
    expect(moved(page({ main: '<h1>Guide  A</h1>\n  <p class="lede">Plain\nwords.</p><a href="/sources/">Sources</a> <img src="/social/a.png" alt="Chart">' }))).toBe(false);
  });
  it('strips Vite asset hashes from same-site /_astro/ URLs only', () => {
    expect(normaliseUrl('/_astro/Diagram.Bh9o7SW9.png', a)).toBe('/_astro/Diagram.png');
    expect(normaliseUrl('https://www.irs.gov/a.Bh9o7SW9.png', a)).toBe('https://www.irs.gov/a.Bh9o7SW9.png');
  });
});

describe('content hash moves on reader-visible changes', () => {
  it('moves on body text, title, description, link target, image source and alt changes', () => {
    expect(moved(page({ main: '<h1>Guide A</h1><p class="lede">Plain words, updated.</p><a href="/sources/">Sources</a><img src="/social/a.png" alt="Chart">' }))).toBe(true);
    expect(moved(page({ title: 'Guide A, renamed | Child Savings Lab' }))).toBe(true);
    expect(moved(page({ description: 'A different snippet.' }))).toBe(true);
    expect(moved(page({ main: '<h1>Guide A</h1><p class="lede">Plain words.</p><a href="/methodology/">Sources</a><img src="/social/a.png" alt="Chart">' }))).toBe(true);
    expect(moved(page({ main: '<h1>Guide A</h1><p class="lede">Plain words.</p><a href="/sources/">Sources</a><img src="/social/b.png" alt="Chart">' }))).toBe(true);
    expect(moved(page({ main: '<h1>Guide A</h1><p class="lede">Plain words.</p><a href="/sources/">Sources</a><img src="/social/a.png" alt="Graph">' }))).toBe(true);
  });
});

describe('updateManifest', () => {
  const manifest = { version: 1, pages: { [a]: { hash: base, lastmod: old }, [b]: { hash: contentHash(page({ title: 'B' }), b), lastmod: old } } };
  const hashes = () => ({ [a]: manifest.pages[a].hash, [b]: manifest.pages[b].hash });

  it('keeps every lastmod when nothing visible changed, and repeated updates are idempotent', () => {
    const first = updateManifest(manifest, hashes(), now);
    expect(first.manifest).toEqual(manifest);
    expect([first.added, first.changed, first.removed]).toEqual([[], [], []]);
    expect(updateManifest(first.manifest, hashes(), '2027-01-05T00:00:00Z').manifest).toEqual(manifest);
  });
  it('moves only the changed page', () => {
    const changedHash = contentHash(page({ description: 'New snippet.' }), a);
    const result = updateManifest(manifest, { ...hashes(), [a]: changedHash }, now);
    expect(result.changed).toEqual([a]);
    expect(result.manifest.pages[a]).toEqual({ hash: changedHash, lastmod: now });
    expect(result.manifest.pages[b]).toEqual(manifest.pages[b]);
  });
  it('stamps whole seconds, like the existing sitemap', () => {
    const result = updateManifest(manifest, { ...hashes(), [a]: 'sha256:x' }, '2026-12-29T02:55:43.400Z');
    expect(result.manifest.pages[a].lastmod).toBe('2026-12-29T02:55:43.000Z');
  });
  it('dates new pages and drops removed pages', () => {
    const c = `${site}/guides/c/`;
    const result = updateManifest(manifest, { [a]: base, [c]: 'sha256:new' }, now);
    expect(result.added).toEqual([c]);
    expect(result.removed).toEqual([b]);
    expect(result.manifest.pages).toEqual({ [a]: manifest.pages[a], [c]: { hash: 'sha256:new', lastmod: now } });
  });
});

describe('verify gates', () => {
  const manifest = { version: 1, pages: { [a]: { hash: 'sha256:1', lastmod: old } } };
  it('passes a current manifest and fails clearly on stale, new or removed pages', () => {
    expect(checkManifest(manifest, { [a]: 'sha256:1' })).toEqual([]);
    expect(checkManifest(manifest, { [a]: 'sha256:2' }).join()).toContain('visible content changed');
    expect(checkManifest(manifest, { [a]: 'sha256:1', [b]: 'sha256:3' }).join()).toContain('new page is missing');
    expect(checkManifest(manifest, {}).join()).toContain('no longer exists');
  });
  it('requires sitemap lastmod to equal the manifest', () => {
    expect(checkSitemapLastmod(manifest, [`<urlset><url><loc>${a}</loc><lastmod>${old}</lastmod></url></urlset>`])).toEqual([]);
    expect(checkSitemapLastmod(manifest, [`<urlset><url><loc>${a}</loc><lastmod>${now}</lastmod></url></urlset>`]).join()).toContain('differs from manifest');
    expect(checkSitemapLastmod(manifest, [`<urlset><url><loc>${a}</loc></url></urlset>`]).join()).toContain('(none)');
  });
});
