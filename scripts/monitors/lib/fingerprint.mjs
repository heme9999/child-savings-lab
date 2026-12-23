/**
 * Pure deterministic alert fingerprinting and HTML comment marker helpers for GitHub Issue dedup.
 */

import { createHash } from 'node:crypto';

export const FINGERPRINT_REGEX = /<!--\s*monitor-fingerprint:\s*([a-f0-9]{64})\s*-->/i;

/**
 * Compute a deterministic 64-char SHA-256 fingerprint from structured key parts.
 * @param {string | string[]} parts
 * @returns {string}
 */
export function computeFingerprint(parts) {
  const normalized = Array.isArray(parts) ? parts.join('|') : String(parts);
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Append the hidden fingerprint marker comment to a Markdown issue body.
 * @param {string} body
 * @param {string} fingerprint
 * @returns {string}
 */
export function embedFingerprint(body, fingerprint) {
  return `${body.trimEnd()}\n\n<!-- monitor-fingerprint: ${fingerprint} -->\n`;
}

/**
 * Extract the embedded fingerprint SHA-256 from an Issue body, or null if absent.
 * @param {string | null | undefined} body
 * @returns {string | null}
 */
export function extractFingerprint(body) {
  if (!body) return null;
  const match = FINGERPRINT_REGEX.exec(body);
  return match?.[1]?.toLowerCase() ?? null;
}
