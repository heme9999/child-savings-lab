import { describe, expect, it } from 'vitest';
import { buildDiffSummary } from '../lib/diff-summary.mjs';
import { mapAffectedSitePages } from '../lib/page-mapper.mjs';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { IMPACT_RULES } from '../lib/page-mapper.mjs';

describe('diff-summary and page-mapper', () => {
  it('generates concise unified-style added/removed line diff summaries', () => {
    const prev = ['Intro', 'Limit is $5,000 per year.', 'Same line', 'Footer note'].join('\n');
    const next = ['Intro', 'Limit is $5,500 per year.', 'Same line', 'Footer note', 'New FAQ: employers may contribute $2,500.'].join('\n');
    const result = buildDiffSummary(prev, next);
    expect(result).toMatchObject({ addedLines: 2, removedLines: 1, truncated: false });
    expect(result.diff).toBe(['- Limit is $5,000 per year.', '+ Limit is $5,500 per year.', '@@', '+ New FAQ: employers may contribute $2,500.'].join('\n'));
    expect(buildDiffSummary('a\nb', 'a\nb')).toEqual({ addedLines: 0, removedLines: 0, diff: '', truncated: false });
  });

  it('truncates oversized diffs safely within maxLines and maxChars', () => {
    const prev = Array.from({ length: 200 }, (_, i) => `old line ${i}`).join('\n');
    const next = Array.from({ length: 200 }, (_, i) => `new line ${i}`).join('\n');
    const byLines = buildDiffSummary(prev, next, { maxLines: 10, maxChars: 100_000 });
    expect(byLines.truncated).toBe(true);
    expect(byLines.diff.split('\n')).toHaveLength(11);
    expect(byLines.diff).toMatch(/more diff lines truncated/);
    const byChars = buildDiffSummary(prev, next, { maxLines: 1000, maxChars: 200 });
    expect(byChars.truncated).toBe(true);
    expect(byChars.diff.length).toBeLessThan(260);
    const longLine = buildDiffSummary('', 'x'.repeat(5000), { maxLineChars: 50 });
    expect(longLine.diff.length).toBeLessThanOrEqual(52);
  });

  it('maps Form 4547 changes to /forms/form-4547-guide/ and related pages', () => {
    const pages = mapAffectedSitePages({ configuredPages: ['/sources/'], title: 'IRS About Form 4547', text: '+ Form 4547 (Rev. 12/2026)' });
    expect(pages).toEqual(expect.arrayContaining(['/forms/form-4547-guide/', '/tools/trump-account-eligibility-checker/', '/sources/']));
    expect(pages).toEqual([...new Set(pages)].sort());
  });

  it('maps Federal Register employer/Section 128 or claim changes to relevant site pages', () => {
    expect(mapAffectedSitePages({ title: 'Employer Contributions to Trump Accounts', text: 'section 128' })).toEqual(
      expect.arrayContaining(['/employers/trump-account-benefit-guide/', '/guides/section-127-vs-section-128-employer-benefits/', '/trump-accounts/'])
    );
    expect(mapAffectedSitePages({ title: 'SpaceX share deposit for claimed accounts' })).toEqual(
      expect.arrayContaining(['/guides/trump-account-claim-troubleshooting/', '/trump-accounts/'])
    );
    expect(mapAffectedSitePages({ title: 'Unrelated', text: 'nothing relevant' })).toEqual([]);
  });

  it('only maps to routes that exist in src/pages', () => {
    const routes = new Set();
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name === 'index.astro') routes.add(`/${full.slice('src/pages/'.length, -'index.astro'.length)}`);
      }
    };
    walk('src/pages');
    for (const rule of IMPACT_RULES) for (const page of rule.pages) expect(routes, page).toContain(page);
  });
});
