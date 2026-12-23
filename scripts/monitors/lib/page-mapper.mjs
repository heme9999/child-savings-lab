/**
 * Pure mapper from changed official sources or Federal Register documents to childsavingslab.com pages to re-check.
 */

/** Keyword rules → site paths (all paths exist under src/pages). */
export const IMPACT_RULES = [
  { pattern: /form\s*4547|\b4547\b/i, pages: ['/forms/form-4547-guide/', '/tools/trump-account-eligibility-checker/'] },
  {
    pattern: /section\s*128|employer\s+contribution|\bemployers?\b/i,
    pages: ['/employers/trump-account-benefit-guide/', '/guides/section-127-vs-section-128-employer-benefits/']
  },
  { pattern: /section\s*127|educational\s+assistance/i, pages: ['/guides/section-127-vs-section-128-employer-benefits/'] },
  {
    pattern: /\bclaim|spacex|\bdell\b|pilot\s+program|\$1,?000\s+(?:deposit|contribution)|seed\s+(?:deposit|money)/i,
    pages: ['/guides/trump-account-claim-troubleshooting/', '/trump-accounts/']
  },
  {
    pattern: /\b530A\b|contribution\s+limit|annual\s+limit|inflation\s+adjust|\$5,?000/i,
    pages: ['/contributions/trump-account-contribution-limits/', '/tools/trump-account-growth-calculator/']
  },
  { pattern: /eligib|social\s+security\s+number|born\s+(?:in|between|after)/i, pages: ['/tools/trump-account-eligibility-checker/'] },
  { pattern: /gift\s+tax|annual\s+exclusion/i, pages: ['/guides/gift-tax-and-grandparent-savings-for-kids/'] },
  { pattern: /kiddie\s+tax|form\s*8615|form\s*8814/i, pages: ['/guides/kiddie-tax-rules-form-8615-vs-8814/'] },
  { pattern: /\bable\s+account/i, pages: ['/guides/able-accounts-for-children/'] },
  { pattern: /\b529\b.*roth|roth.*\b529\b/i, pages: ['/guides/529-to-roth-ira-rollover-rules/'] },
  { pattern: /\bfafsa\b|financial\s+aid/i, pages: ['/guides/fafsa-impact-child-savings-accounts/'] },
  { pattern: /trump\s+accounts?|\b530A\b/i, pages: ['/trump-accounts/', '/guides/trump-account-timeline/'] },
  { pattern: /effective\s+date|deadline|beginning\s+(?:in|on)|july\s+4,?\s+2026/i, pages: ['/guides/trump-account-timeline/'] }
];

/**
 * Infer affected childsavingslab.com paths from a Federal Register document or changed source text.
 * @param {object} input
 * @param {string[]} [input.configuredPages]
 * @param {string} [input.title]
 * @param {string} [input.text]
 * @returns {string[]} Deduplicated sorted list of site paths (e.g. "/forms/form-4547-guide/")
 */
export function mapAffectedSitePages(input = {}) {
  const pages = new Set(input.configuredPages ?? []);
  const haystack = `${input.title ?? ''}\n${input.text ?? ''}`;
  for (const rule of IMPACT_RULES) {
    if (rule.pattern.test(haystack)) for (const page of rule.pages) pages.add(page);
  }
  return [...pages].sort();
}
