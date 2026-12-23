/**
 * Pure HTML cleaning, main-content extraction, revision parsing, link extraction, and SHA-256 hashing.
 * Zero external dependencies (regex/tag-scanner based; good enough for the well-formed
 * government pages we watch, and fully covered by unit tests).
 */

import { createHash } from 'node:crypto';

/** Elements whose whole subtree is noise for change detection. */
export const NOISE_TAGS = ['script', 'style', 'noscript', 'template', 'nav', 'header', 'footer', 'aside', 'form', 'svg', 'iframe', 'button', 'select'];

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT_TAGS = ['script', 'style', 'noscript', 'template', 'textarea'];
const BLOCK_TAG_RE = /<\/?(?:p|div|section|article|main|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|thead|tbody|blockquote|pre|br|hr|figure|figcaption|details|summary)\b[^>]*>/gi;

/**
 * Default text-level noise removed before hashing (dynamic values that change without any policy change).
 * Revision dates such as "Page Last Reviewed or Updated" are tracked separately via `extractRevision`.
 */
export const DEFAULT_NOISE_PATTERNS = [
  /\b(?:csrf|xsrf)[-_ ]?(?:token)?\s*[:=]\s*["']?[\w\-+/=]{8,}["']?/gi,
  /\bnonce\s*[:=]\s*["']?[\w\-+/=]{8,}["']?/gi,
  /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?\b/g,
  /\bPage Last Reviewed or Updated:?\s*[0-9]{1,2}[-\s][A-Za-z]{3,9}[-\s][0-9]{4}\b/gi,
  /\b(?:Last updated|Updated)\s+\d+\s+(?:seconds?|minutes?|hours?|days?)\s+ago\b/gi,
  /\b\d[\d,]*\s+(?:comments?|views?|shares?|likes?)\b/gi
];

/**
 * Compute lowercase hex SHA-256 of a UTF-8 string.
 * @param {string} input
 * @returns {string}
 */
export function sha256Hex(input) {
  return createHash('sha256').update(String(input), 'utf8').digest('hex');
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™', sect: '§', middot: '·', bull: '•'
};

/**
 * Decode the common HTML entities (named subset + decimal/hex numeric).
 * @param {string} text
 * @returns {string}
 */
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Parse a simple selector: `tag`, `#id`, `.class`, `tag#id`, `tag.class`, `tag#id.class`.
 * @param {string} selector
 * @returns {{ tag: string | null, id: string | null, classes: string[] }}
 */
export function parseSimpleSelector(selector) {
  const match = /^([a-z][a-z0-9-]*)?((?:[#.][\w-]+)*)$/i.exec(String(selector).trim());
  if (!match) return { tag: null, id: null, classes: [] };
  const tag = match[1] ? match[1].toLowerCase() : null;
  let id = null;
  const classes = [];
  for (const part of match[2].match(/[#.][\w-]+/g) ?? []) {
    if (part[0] === '#') id = part.slice(1);
    else classes.push(part.slice(1));
  }
  return { tag, id, classes };
}

function getAttr(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function matchesSelector(tagName, attrs, sel) {
  if (sel.tag && sel.tag !== tagName) return false;
  if (sel.id && getAttr(attrs, 'id') !== sel.id) return false;
  if (sel.classes.length) {
    const classList = (getAttr(attrs, 'class') ?? '').split(/\s+/);
    if (!sel.classes.every((c) => classList.includes(c))) return false;
  }
  return Boolean(sel.tag || sel.id || sel.classes.length);
}

const OPEN_OR_CLOSE_TAG_RE = /<(\/)?([a-z][a-z0-9-]*)\b([^>]*)>/gi;

/**
 * Find the end index (exclusive) of the element whose opening tag ends at `openEnd`.
 * Counts nesting of same-named tags; returns html.length if unclosed.
 */
function findElementEnd(html, tagName, openEnd) {
  const re = new RegExp(`<(/)?${tagName}\\b[^>]*>`, 'gi');
  re.lastIndex = openEnd;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].endsWith('/>') && !m[1]) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return { innerEnd: m.index, end: re.lastIndex };
  }
  return { innerEnd: html.length, end: html.length };
}

/**
 * Locate the first element matching `selector`.
 * @returns {{ start: number, innerStart: number, innerEnd: number, end: number } | null}
 */
function findElement(html, selector) {
  const sel = typeof selector === 'string' ? parseSimpleSelector(selector) : selector;
  const re = new RegExp(OPEN_OR_CLOSE_TAG_RE.source, 'gi');
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) continue;
    const tagName = m[2].toLowerCase();
    if (!matchesSelector(tagName, m[3], sel)) continue;
    if (VOID_TAGS.has(tagName) || m[0].endsWith('/>')) {
      return { start: m.index, innerStart: re.lastIndex, innerEnd: re.lastIndex, end: re.lastIndex };
    }
    const { innerEnd, end } = findElementEnd(html, tagName, re.lastIndex);
    return { start: m.index, innerStart: re.lastIndex, innerEnd, end };
  }
  return null;
}

/**
 * Remove every element matching `selector` (with its subtree).
 * @param {string} html
 * @param {string} selector
 * @returns {string}
 */
export function removeElements(html, selector) {
  let out = html;
  for (let guard = 0; guard < 5000; guard += 1) {
    const found = findElement(out, selector);
    if (!found) break;
    out = `${out.slice(0, found.start)} ${out.slice(found.end)}`;
  }
  return out;
}

function stripRawTextElements(html) {
  let out = html.replace(/<!--[\s\S]*?-->/g, ' ');
  for (const tag of RAW_TEXT_TAGS) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, 'gi'), ' ');
  }
  return out;
}

/**
 * Extract the inner HTML of the element matching `selectorHint` (e.g. `main#content`),
 * falling back to the first `<main>`, then `<body>`, then the whole document.
 * @param {string} html
 * @param {string} [selectorHint='main']
 * @returns {string}
 */
export function extractMainHtml(html, selectorHint = 'main') {
  const source = stripRawTextElements(String(html ?? ''));
  for (const selector of [selectorHint, 'main', 'body']) {
    if (!selector) continue;
    const found = findElement(source, selector);
    if (found) return source.slice(found.innerStart, found.innerEnd);
  }
  return source;
}

function toPatternList(patterns) {
  return (patterns ?? []).map((p) => (p instanceof RegExp ? p : new RegExp(p, 'gi')));
}

/**
 * Convert an HTML fragment to normalized block-separated text (no noise-pattern removal).
 * @param {string} fragment
 * @returns {string}
 */
export function htmlFragmentToText(fragment) {
  const text = decodeEntities(
    stripRawTextElements(String(fragment ?? ''))
      // Source newlines are insignificant in HTML; only block-level tags create line breaks.
      .replace(/\s+/g, ' ')
      .replace(BLOCK_TAG_RE, '\n')
      .replace(/<[^>]*>/g, ' ')
  );
  return text
    .split('\n')
    .map((line) => line.replace(/[\s\u00a0\u200b]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Strip noisy tags/attributes (script, style, noscript, nav, header, footer, aside, form, svg,
 * HTML comments, CSRF nonces, dynamic timestamps/counters) and return normalized plain text.
 * Block-level boundaries become `\n` so diffs stay readable.
 * @param {string} html
 * @param {object} [options]
 * @param {string} [options.selectorHint]
 * @param {string[]} [options.stripSelectors] - extra simple selectors to drop (e.g. `.pup-in-page-search`)
 * @param {Array<string | RegExp>} [options.stripPatterns] - extra text patterns to remove
 * @returns {string}
 */
export function cleanHtmlToText(html, options = {}) {
  let fragment = extractMainHtml(html, options.selectorHint ?? 'main');
  for (const tag of NOISE_TAGS) fragment = removeElements(fragment, tag);
  for (const selector of options.stripSelectors ?? []) fragment = removeElements(fragment, selector);
  let text = htmlFragmentToText(fragment);
  for (const pattern of [...DEFAULT_NOISE_PATTERNS, ...toPatternList(options.stripPatterns)]) {
    text = text.replace(pattern, ' ');
  }
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const DEFAULT_REVISION_PATTERNS = [
  /Revised:?\s*(\d{1,2}\/\d{4})/i,
  /\((?:Rev\.\s*)?(\d{1,2}\/\d{4})\)/i,
  /Rev\.\s*(?:[A-Za-z]+\s+)?(\d{1,2}\/\d{4}|[A-Za-z]+\s+\d{4})/i,
  /Page Last Reviewed or Updated:?\s*([0-9]{1,2}[-\s][A-Za-z]{3,9}[-\s][0-9]{4})/i
];

/**
 * Extract a form/page revision string (e.g. "12/2025", "21-Oct-2026") from raw HTML.
 * Looks inside `options.selector` first (if given), then the whole document text.
 * @param {string} html
 * @param {string} [pattern] - regex source with one capture group
 * @param {{ selector?: string }} [options]
 * @returns {string | null}
 */
export function extractRevision(html, pattern, options = {}) {
  const source = String(html ?? '');
  const patterns = [...(pattern ? [new RegExp(pattern, 'i')] : []), ...DEFAULT_REVISION_PATTERNS];
  const haystacks = [];
  if (options.selector) {
    const stripped = stripRawTextElements(source);
    const found = findElement(stripped, options.selector);
    if (found) haystacks.push(htmlFragmentToText(stripped.slice(found.innerStart, found.innerEnd)));
  }
  haystacks.push(htmlFragmentToText(source));
  for (const hay of haystacks) {
    for (const re of patterns) {
      const m = re.exec(hay);
      if (m?.[1]) return m[1].replace(/\s+/g, ' ').trim();
    }
  }
  if (haystacks.length > 1 && haystacks[0]) return haystacks[0].replace(/\s+/g, ' ').slice(0, 100);
  return null;
}

function keywordRegex(keyword) {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s\\-_+]+');
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?:s|es)?(?![A-Za-z0-9])`, 'i');
}

/**
 * Case-insensitive whole-word keyword test (plural -s/-es allowed; spaces in a keyword also match `-`, `_`, `+`).
 * @param {string} text
 * @param {string[]} keywords
 * @returns {boolean}
 */
export function matchesAnyKeyword(text, keywords) {
  return (keywords ?? []).some((k) => keywordRegex(k).test(text));
}

/**
 * Extract deduplicated `{ title, href }` links inside the main region matching any keyword
 * (case-insensitive, against link text or URL slug). Relative hrefs are resolved against `baseUrl`.
 * @param {string} html
 * @param {string} baseUrl
 * @param {string[]} keywords
 * @param {{ selectorHint?: string, stripSelectors?: string[] }} [options]
 * @returns {Array<{ title: string, href: string }>}
 */
export function extractMatchingLinks(html, baseUrl, keywords, options = {}) {
  let fragment = extractMainHtml(html, options.selectorHint ?? 'main');
  for (const selector of options.stripSelectors ?? []) fragment = removeElements(fragment, selector);
  const byHref = new Map();
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let m;
  while ((m = re.exec(fragment))) {
    const rawHref = getAttr(m[1], 'href');
    if (!rawHref || /^(?:javascript|mailto|tel):/i.test(rawHref.trim()) || rawHref.trim().startsWith('#')) continue;
    let href;
    try {
      const url = new URL(decodeEntities(rawHref.trim()), baseUrl);
      url.hash = '';
      href = url.toString();
    } catch {
      continue;
    }
    const title = htmlFragmentToText(m[2]).replace(/\n/g, ' ').trim();
    let slug = href;
    try {
      slug = decodeURIComponent(new URL(href).pathname);
    } catch {
      /* keep raw */
    }
    if (!matchesAnyKeyword(`${title}\n${slug}`, keywords)) continue;
    const existing = byHref.get(href);
    if (!existing || (!existing.title && title)) byHref.set(href, { title, href });
  }
  return [...byHref.values()].sort((a, b) => a.href.localeCompare(b.href));
}
