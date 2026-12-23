import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../lib/html-cleaner.mjs';

describe('html-cleaner', () => {
  it('computes deterministic SHA-256 hex digests', () => {
    expect(sha256Hex('hello')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  it.todo('extracts <main> content and ignores nav, header, footer, aside, script, style, and svg');
  it.todo('strips CSRF nonces, dynamic timestamps, and comment counts without false positives');
  it.todo('produces identical SHA-256 hashes when only noisy chrome or whitespace changes');
  it.todo('extracts Form 4547 revision dates (e.g. 12/2025) and IRS last-reviewed dates');
  it.todo('extracts deduplicated keyword-matched links with resolved absolute URLs');
});
