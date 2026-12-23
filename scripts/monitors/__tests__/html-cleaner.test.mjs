import { describe, expect, it } from 'vitest';
import {
  cleanHtmlToText,
  extractMainHtml,
  extractMatchingLinks,
  extractRevision,
  parseSimpleSelector,
  sha256Hex
} from '../lib/html-cleaner.mjs';

const page = ({ nav = 'Home | About', nonce = 'abc123def456', stamp = '2026-12-23T01:00:00Z', comments = 12, ws = ' ', body = 'Trump Accounts are a new type of IRA.' } = {}) => `<!doctype html>
<html><head><title>IRS</title><style>.x{color:red}</style>
<script nonce="${nonce}">window.__csrf = "${nonce}"; var t = "${stamp}";</script></head>
<body>
<header><a href="/">IRS</a> <span>Generated ${stamp}</span></header>
<nav><ul><li>${nav}</li></ul></nav>
<main id="content" class="main">
  <!-- cache ${stamp} -->
  <h1>Trump Accounts</h1>
  <div class="pup-in-page-search"><form><input name="csrf_token" value="${nonce}"></form>Search this page</div>
  <p>${body}${ws}It   is   for children.</p>
  <aside>Related: ${nav}</aside>
  <svg><path d="M0 0"/></svg>
  <p>Rendered at ${stamp}. ${comments} comments</p>
  <noscript>Enable JS</noscript>
  <ul><li>Item&nbsp;one &amp; two</li><li>Item <b>three</b></li></ul>
</main>
<footer>© 2026 ${nav}</footer>
</body></html>`;

describe('html-cleaner', () => {
  it('computes deterministic SHA-256 hex digests', () => {
    expect(sha256Hex('hello')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  it('parses simple selectors', () => {
    expect(parseSimpleSelector('main#content')).toEqual({ tag: 'main', id: 'content', classes: [] });
    expect(parseSimpleSelector('.pup-in-page-search')).toEqual({ tag: null, id: null, classes: ['pup-in-page-search'] });
    expect(parseSimpleSelector('p.pubdate')).toEqual({ tag: 'p', id: null, classes: ['pubdate'] });
  });

  it('extracts <main> content and ignores nav, header, footer, aside, script, style, and svg', () => {
    const text = cleanHtmlToText(page(), { selectorHint: 'main#content', stripSelectors: ['.pup-in-page-search'] });
    expect(text).toContain('Trump Accounts');
    expect(text).toContain('Trump Accounts are a new type of IRA. It is for children.');
    expect(text).toContain('Item one & two');
    expect(text).toContain('Item three');
    for (const noise of ['Home | About', 'Related', 'color:red', '__csrf', 'Enable JS', 'Search this page', 'cache', '©']) {
      expect(text).not.toContain(noise);
    }
    expect(text.split('\n')[0]).toBe('Trump Accounts');
  });

  it('handles nested same-name elements when extracting by selector', () => {
    const html = '<body><div id="x"><div>inner</div><p>after inner</p></div><div>outside</div></body>';
    expect(extractMainHtml(html, 'div#x')).toBe('<div>inner</div><p>after inner</p>');
    expect(extractMainHtml('<body><p>only body</p></body>', 'main#missing')).toBe('<p>only body</p>');
  });

  it('strips CSRF nonces, dynamic timestamps, and comment counts without false positives', () => {
    const text = cleanHtmlToText(page({ stamp: '2026-12-24T13:45:10.123Z', comments: 99 }), { selectorHint: 'main#content' });
    expect(text).not.toMatch(/2026-12-24T13:45/);
    expect(text).not.toMatch(/99 comments/);
    expect(cleanHtmlToText('<main><p>csrf_token: Zx9Ab8Cd7Ef6Gh5 nonce=AAAABBBBCCCC kept</p></main>')).toBe('kept');
  });

  it('produces identical SHA-256 hashes when only noisy chrome or whitespace changes', () => {
    const opts = { selectorHint: 'main#content', stripSelectors: ['.pup-in-page-search'] };
    const a = sha256Hex(cleanHtmlToText(page(), opts));
    const b = sha256Hex(
      cleanHtmlToText(page({ nav: 'Home | News | Help', nonce: 'zzz999yyy888', stamp: '2027-01-05T09:10:11Z', comments: 345, ws: '\n\n\t   ' }), opts)
    );
    expect(b).toBe(a);
  });

  it('changes the hash when real body text changes', () => {
    const opts = { selectorHint: 'main#content' };
    const a = sha256Hex(cleanHtmlToText(page(), opts));
    const b = sha256Hex(cleanHtmlToText(page({ body: 'Trump Accounts are a new type of IRA with a $5,000 limit.' }), opts));
    expect(b).not.toBe(a);
  });

  it('ignores the IRS "Page Last Reviewed or Updated" date in hashed text (tracked as revision instead)', () => {
    const v1 = '<main><p>Body text</p><div class="pup-content-revision">Page Last Reviewed or Updated: 21-Oct-2026</div></main>';
    const v2 = v1.replace('21-Oct-2026', '02-Nov-2026');
    expect(cleanHtmlToText(v1)).toBe(cleanHtmlToText(v2));
    expect(extractRevision(v1, undefined, { selector: '.pup-content-revision' })).toBe('21-Oct-2026');
    expect(extractRevision(v2, undefined, { selector: '.pup-content-revision' })).toBe('02-Nov-2026');
  });

  it('extracts Form 4547 revision dates (e.g. 12/2025) and IRS last-reviewed dates', () => {
    const instructions = '<main id="content"><h1>Instructions for Form 4547 (12/2025)</h1><p class="pubdate">Revised: 12/2025</p></main>';
    const pattern = '(?:Revised:\\s*|\\()(\\d{2}/\\d{4})\\)?';
    expect(extractRevision(instructions, pattern, { selector: 'p.pubdate' })).toBe('12/2025');
    expect(extractRevision(instructions.replaceAll('12/2025', '01/2027'), pattern, { selector: 'p.pubdate' })).toBe('01/2027');
    expect(extractRevision('<h1>Form 4547 (Rev. December 2025)</h1>')).toBe('December 2025');
    expect(extractRevision('<p>Page Last Reviewed or Updated: 28-Jun-2026</p>')).toBe('28-Jun-2026');
    expect(extractRevision('<p>No revision here</p>')).toBeNull();
  });

  it('extracts deduplicated keyword-matched links with resolved absolute URLs', () => {
    const html = `<nav><a href="/briefings/trump-account-nav/">Trump Account nav</a></nav>
      <main id="wp--skip-link--target">
        <a href="/briefings-statements/2026/12/trump-accounts-update/#top">Fact Sheet: Trump Accounts update</a>
        <a href="https://www.whitehouse.gov/briefings-statements/2026/12/trump-accounts-update/">Duplicate</a>
        <a href="/releases/2026/12/spacex-share-deposit/">Share deposit news</a>
        <a href="/releases/2026/12/unrelated/">Unrelated release on tariffs</a>
        <a href="mailto:x@example.com">Trump Account mail</a>
        <a href="#frag">Trump Account anchor</a>
      </main>`;
    const links = extractMatchingLinks(html, 'https://www.whitehouse.gov/releases/', ['Trump Account', 'SpaceX'], { selectorHint: 'main#wp--skip-link--target' });
    expect(links).toEqual([
      { title: 'Fact Sheet: Trump Accounts update', href: 'https://www.whitehouse.gov/briefings-statements/2026/12/trump-accounts-update/' },
      { title: 'Share deposit news', href: 'https://www.whitehouse.gov/releases/2026/12/spacex-share-deposit/' }
    ].sort((a, b) => a.href.localeCompare(b.href)));
  });
});
