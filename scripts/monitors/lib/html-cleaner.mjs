/**
 * Pure HTML cleaning, main-content extraction, revision parsing, link extraction, and SHA-256 hashing.
 * Zero external dependencies.
 */

import { createHash } from 'node:crypto';

/**
 * Compute lowercase hex SHA-256 of a UTF-8 string.
 * @param {string} input
 * @returns {string}
 */
export function sha256Hex(input) {
  return createHash('sha256').update(String(input), 'utf8').digest('hex');
}

/**
 * Extract the inner HTML of `<main ...>...</main>` (or `<body>...</body>` fallback).
 * @param {string} html
 * @param {string} [selectorHint='main']
 * @returns {string}
 */
export function extractMainHtml(html, selectorHint = 'main') {
  void html;
  void selectorHint;
  throw new Error('TODO(phase-2): implement extractMainHtml');
}

/**
 * Strip noisy tags/attributes (script, style, noscript, nav, header, footer, aside, form, svg,
 * HTML comments, CSRF nonces, dynamic timestamps/counters) and return normalized plain text.
 * @param {string} html
 * @param {object} [options]
 * @param {string} [options.selectorHint]
 * @param {string[]} [options.stripPatterns]
 * @returns {string}
 */
export function cleanHtmlToText(html, options = {}) {
  void html;
  void options;
  throw new Error('TODO(phase-2): implement cleanHtmlToText');
}

/**
 * Extract a form/page revision string (e.g. "12/2025", "21-Oct-2026") from raw HTML.
 * @param {string} html
 * @param {string} [pattern]
 * @returns {string | null}
 */
export function extractRevision(html, pattern) {
  void html;
  void pattern;
  throw new Error('TODO(phase-2): implement extractRevision');
}

/**
 * Extract deduplicated `{ title, href }` links inside `<main>` matching any keyword (case-insensitive).
 * Relative hrefs are resolved against `baseUrl`.
 * @param {string} html
 * @param {string} baseUrl
 * @param {string[]} keywords
 * @returns {Array<{ title: string, href: string }>}
 */
export function extractMatchingLinks(html, baseUrl, keywords) {
  void html;
  void baseUrl;
  void keywords;
  throw new Error('TODO(phase-2): implement extractMatchingLinks');
}
