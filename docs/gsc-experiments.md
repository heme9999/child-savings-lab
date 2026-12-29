# Search Console snippet experiments

Internal log, not published. `docs/` is outside `src/pages/` and `public/`, so Astro never builds or serves it.

One variable per page at a time. Leave each test running for its full window before you change anything else on that page.

## 1. Meta description: /guides/trump-account-claim-troubleshooting/

| Field | Value |
| --- | --- |
| Drafted | 2026-12-29 |
| Deployed | 2026-12-29 (UTC), PR #21 |
| Page | https://childsavingslab.com/guides/trump-account-claim-troubleshooting/ |
| Single variable | `metaDescription` only. It also feeds `og:description`, `twitter:description` and the JSON-LD `description`. Title, H1, visible lede, headings, section anchors, URL and body are unchanged. |

**Old (151 characters):**
> Can’t find your child’s Trump Account, got Notice CP318, or the $1,000 pilot isn’t showing? Step-by-step checks from current IRS and Treasury guidance.

**New (154 characters):**
> Trump Account not found, details don’t match, can’t add money, or $1,000 not showing? Find your problem and the next step, from IRS and Treasury guidance.

Every problem named in the new description is answered on the page:
- not found: section `#not-found`, "You can’t find the account".
- details don’t match: section `#mismatch`, which says "Social Security records are what the program checks against".
- can’t add money: section `#cant-contribute`, which says "Until the account is activated, family and employer contributions generally can’t be received".
- $1,000 not showing: section `#pilot-missing`, which says "The pilot deposit does not happen automatically just because an account exists".

Left out on purpose:
- "can’t verify your identity". The page only says to "Be ready to verify your identity" and has no troubleshooting for a failed verification.
- "recurring contributions not working". The page does not cover recurring contributions.
- "CP318". The page still answers it, but it did not fit in 155 characters alongside the higher-volume themes.

The new description promises no processing time, deposit time, fix or money.

**Hypothesis.** The current snippet covers only not found, CP318 and the $1,000. A snippet that names the top query themes in the searcher's words should raise CTR at a similar average position. Those themes are contribution failed (97 impressions, position 9.9), identity and details problems, and $1,000 not showing.

**Baseline**
- Last 28 days as of drafting (Search Console UI): 125 clicks, 18.6K impressions, 0.7% CTR, average position 7.7.
- Owner's figure for the same window: 16,215 impressions, 0.67% CTR.
- 2026-12-24 to 2026-12-27 (after the title change): 39 clicks, 4,368 impressions, 0.89% CTR, position 7.7.
- 2026-12-03 to 2026-12-22 (before the title change): about 0.6% CTR.

**Earlier change on this page.** On 2026-12-23 the document title changed to "Trump Account Not Showing? Claim Problems and What to Check". That change had only 4 full days of data when this test was drafted. The Dec 24–27 CTR rise may be partly from the title and partly from changed news demand. Read this test against the post-title period, not the 28-day figure.

**How to compare**
- Use Search Console → Performance → Pages = this URL, Web search.
- Window A: the 7 full days before the deploy date.
- Window B: the 7 full days starting the day after deploy.
- Pull the data no earlier than about 3 days after Window B ends, because of Search Console lag.
- Check URL Inspection for when Google recrawled the page. Google may show its own snippet, or need days to pick up the new description. If the recrawl came late in Window B, slide Window B to start after the recrawl.
- Compare CTR at similar average position (within ±1.0). Note impressions for the top queries, so a change in news demand is not read as a snippet effect.

**Stop rule**
- Keep the new description if Window B CTR ≥ Window A CTR, with at least 3,000 impressions in each window and position within ±1.0.
- Revert to the old text if Window B CTR is at least 20% lower than Window A (relative) under the same conditions.
- Otherwise, or if position moved by more than 1.0, or impressions fell below 3,000, extend to 14 + 14 days, then decide with the same thresholds.
- Change nothing else on this page (title, description, lede, headings) during the window. If an unrelated rule or news update forces a body change, note the date here and treat the test as confounded.

**Result:** pending.
