import { describe, expect, it } from 'vitest';
import { computeFingerprint, embedFingerprint, extractFingerprint } from '../lib/fingerprint.mjs';

describe('fingerprint and github-issues', () => {
  it('computes, embeds, and extracts deterministic SHA-256 fingerprint comments', () => {
    const fp = computeFingerprint(['policy', '2026-25926']);
    expect(fp).toMatch(/^[a-f0-9]{64}$/);
    const body = embedFingerprint('New Federal Register rule.', fp);
    expect(extractFingerprint(body)).toBe(fp);
  });

  it.todo('matches an open issue containing the same monitor-fingerprint comment');
  it.todo('skips creating a duplicate issue when an open issue has the same fingerprint');
  it.todo('ensures monitor labels exist before creating an issue and ignores HTTP 422 already_exists');
  it.todo('never logs GITHUB_TOKEN in error messages or dry-run output');
});
