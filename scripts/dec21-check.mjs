// Review gate for the December 21, 2026 Trump Accounts / SpaceX deposit update.
// Usage: `npm run build` then
//   node scripts/dec21-check.mjs --snapshot   (once, on the pre-edit build: writes .orca-baseline/dec21-baseline.json)
//   node scripts/dec21-check.mjs              (after edits: compares dist/ against that baseline)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { readBuildManifest, validateSitemapConsistency } from './lib/site-manifest.mjs';

const root = resolve('dist');
const baselineDir = resolve('.orca-baseline');
const baselinePath = join(baselineDir, 'dec21-baseline.json');

export const PROTECTED_ROUTES = [
  '/guides/trump-account-claim-troubleshooting/',
  '/tools/trump-account-eligibility-checker/',
  '/forms/form-4547-guide/',
  '/tools/trump-account-growth-calculator/',
  '/authors/',
  '/privacy/'
];

// Routes whose <main> content may change in this round.
export const EDITABLE_ROUTES = ['/', '/trump-accounts/', '/guides/trump-account-timeline/', '/sources/', '/changelog/'];

// Routes whose top review date is expected to move, with the new date.
export const EXPECTED_DATE_UPDATES = {
  '/trump-accounts/': '2026-12-22',
  '/guides/trump-account-timeline/': '2026-12-22',
  '/sources/': '2026-12-22',
  '/changelog/': '2026-12-22'
};

const FOOTER_SOURCE_CHECK = 'Most recent source check: December 22, 2026';
const FORBIDDEN_IN_NEW_COPY = [/tax-free/i, /\$100,000/, /December 15, 2028/i];
const EXPECTED_ADS_TXT = 'google.com, pub-5365178989588106, DIRECT, f08c47fec0942fa0';
const EXPECTED_SITEMAP_COUNT = 37;
const WH_URL = 'https://www.whitehouse.gov/releases/2026/12/trump-accounts-top-13-billion-as-president-trump-urges-parents-to-claim-their-childrens-accounts-today/';
const CNA_URL = 'https://www.channelnewsasia.com/business/musk-spacex-begin-distributing-shares-millions-children-in-us-6730706';

// Owner copy that must appear verbatim (normalized whitespace) on each page.
const REQUIRED_COPY = {
  '/': [
    'SpaceX shares deposited',
    'On December 21, 2026, SpaceX shares were deposited into more than 9 million claimed Trump Accounts — 2 shares per claimed account from SpaceX and Elon Musk, per the White House. Unclaimed accounts did not receive the December 21 deposit; additional distributions are planned monthly as parents claim and activate accounts, though future eligibility and amounts are not guaranteed.',
    'More than 70 million children now have a Trump Account in their name, and over 30 million accounts already have funds waiting to be claimed, the White House said on December 21, 2026. More than $13 billion has been deposited since July 4, 2026. See full eligibility rules, dates and sources.',
    'December 21, 2026 update. At a “Claim Your Account” event announced by the White House, SpaceX shares were deposited into more than 9 million claimed accounts, and parents were urged to claim at TrumpAccounts.gov or in the Trump Accounts app. Claiming, the $1,000 pilot election, and any donated-share deposit are separate steps — check the official account record for what your child has actually received.',
    'Account and pilot rules checked November 27, 2026 against IRS.gov; enrollment and SpaceX deposit figures updated December 22, 2026 from the December 21 White House release.',
    'Homepage contribution summary checked November 27, 2026 against IRS instructions.'
  ],
  '/trump-accounts/': [
    'more than 70 million children',
    'over 30 million accounts',
    'more than $13 billion',
    'more than 9 million claimed accounts',
    'about 9.2 million',
    'roughly $2.8 billion',
    'SpaceX share deposit',
    'December 21, 2026 update. At a “Claim Your Account” event announced by the White House, SpaceX shares were deposited into more than 9 million claimed accounts, and parents were urged to claim at TrumpAccounts.gov or in the Trump Accounts app. Claiming, the $1,000 pilot election, and any donated-share deposit are separate steps — check the official account record for what your child has actually received.',
    'Did my child get SpaceX shares? Only claimed accounts received the December 21, 2026 deposit (2 shares per claimed account, per the White House). If the account has not been claimed, claim it at TrumpAccounts.gov, then check the official record. Additional shares are planned monthly as more parents activate accounts, according to SpaceX/Musk statements reported December 21 by Reuters. Share value moves with the market',
    'IRS temporary rules retain their November 27, 2026 check'
  ],
  '/guides/trump-account-timeline/': [
    'December 21, 2026 — Official release / Reported. The White House reports more than 70 million Trump Accounts, over 30 million accounts with funds waiting to be claimed, more than $13 billion deposited since July 4, 2026, and SpaceX shares deposited into more than 9 million claimed accounts (2 shares per claimed account from SpaceX and Elon Musk). Reuters reports additional distributions are planned monthly as more parents activate accounts.',
    'Events through December 21, 2026'
  ],
  '/sources/': [
    'Trump Accounts Top $13 Billion as President Trump Urges Parents to Claim Their Children’s Accounts TODAY!',
    'Musk, SpaceX begin distributing shares to millions of children in US'
  ],
  '/changelog/': [
    'December 22, 2026',
    'Source check: White House release of December 21, 2026 (“Trump Accounts Top $13 Billion…”) and Reuters reporting of December 21, 2026 for the SpaceX share deposit into 9M+ claimed accounts, 70M+ accounts, 30M+ accounts with funds waiting, and $13B+ deposited since July 4, 2026. Updated the homepage SpaceX card, enrollment figures, and update box; updated the Trump Accounts guide benefit table, SpaceX FAQ, timeline, and source library. Figures reflect White House and reported statements; account-level deposits can only be confirmed in the official record.'
  ]
};

// Stale wording that must be gone from the edited pages.
const STALE_COPY = {
  '/': [/SpaceX share pledge/, /Treasury enrolled about 60 million/, /Who qualifies and how shares transfer are not yet confirmed/, /Account and pilot summary checked/],
  '/trump-accounts/': [/SpaceX share pledge/, /details unconfirmed/i, /transfer in December 2026/],
  '/guides/trump-account-timeline/': [/December 2026 — Announced\./, /The SpaceX company share transfer Musk described/]
};

const REQUIRED_LINKS = {
  '/trump-accounts/': [WH_URL, CNA_URL],
  '/guides/trump-account-timeline/': [WH_URL, CNA_URL],
  '/sources/': [WH_URL, CNA_URL],
  '/': [WH_URL]
};

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
function norm(value) {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}
function extractTopDate(doc) {
  const reviewDate = doc.querySelector('time[data-review-date]')?.getAttribute('datetime') ?? null;
  const metaP = [...doc.querySelectorAll('.article-meta > p')].find((el) => el.querySelector('time[data-review-date]'));
  const toolMeta = doc.querySelector('.tool-meta > span');
  const badge = doc.querySelector('.verified-badge');
  const topDateLabel = metaP ? norm(metaP.textContent) : toolMeta ? norm(toolMeta.textContent) : badge ? norm(badge.textContent) : null;
  return { reviewDate, topDateLabel };
}
function snapshotPage(page) {
  const dom = new JSDOM(page.html);
  const doc = dom.window.document;
  const main = doc.querySelector('main');
  const result = {
    route: page.route,
    title: norm(doc.querySelector('title')?.textContent),
    description: norm(doc.querySelector('meta[name="description"]')?.getAttribute('content')),
    h1: norm(doc.querySelector('h1')?.textContent),
    ...extractTopDate(doc),
    mainTextSha256: sha256(norm(main?.textContent)),
    mainHtmlSha256: sha256(main?.innerHTML ?? ''),
    mainText: norm(main?.textContent),
    footerText: norm(doc.querySelector('footer.site-footer')?.textContent)
  };
  dom.window.close();
  return result;
}

if (!existsSync(root)) {
  console.error('dist/ directory not found. Run `npm run build` first.');
  process.exit(1);
}
const manifest = readBuildManifest(root);
const publicPages = manifest.pages.filter((p) => !p.isError);
const pageByRoute = new Map(manifest.pages.map((p) => [p.route, p]));

if (process.argv.includes('--snapshot')) {
  mkdirSync(baselineDir, { recursive: true });
  let gitCommit = 'unknown';
  try { gitCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch {}
  const pages = publicPages.map(snapshotPage);
  writeFileSync(baselinePath, JSON.stringify({ createdAt: new Date().toISOString(), gitCommit, publicPageCount: pages.length, pages }, null, 2));
  console.log(`Wrote ${baselinePath}: ${pages.length} public pages at ${gitCommit.slice(0, 7)}`);
  process.exit(0);
}

const blockers = [];
const info = [];
if (!existsSync(baselinePath)) {
  console.error(`Missing baseline ${baselinePath}. Run with --snapshot on the pre-edit build first.`);
  process.exit(1);
}
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
info.push(`Baseline: ${baseline.publicPageCount} public pages at ${baseline.gitCommit.slice(0, 7)}`);
const current = new Map();
for (const page of publicPages) current.set(page.route, snapshotPage(page));

// 1. TDH unchanged everywhere; dates move only where allowed; <main> changes only on editable pages.
const changedMain = [];
for (const before of baseline.pages) {
  const after = current.get(before.route);
  if (!after) { blockers.push(`[Routes] ${before.route} missing from build`); continue; }
  for (const key of ['title', 'description', 'h1']) {
    if (after[key] !== before[key]) blockers.push(`[TDH] ${before.route}: ${key} changed\n    baseline: ${before[key]}\n    current : ${after[key]}`);
  }
  const expectedDate = EXPECTED_DATE_UPDATES[before.route];
  if (expectedDate) {
    if (after.reviewDate !== expectedDate) blockers.push(`[Dates] ${before.route}: expected review date ${expectedDate}, found ${after.reviewDate}`);
  } else if (after.reviewDate !== before.reviewDate || after.topDateLabel !== before.topDateLabel) {
    blockers.push(`[Dates] ${before.route}: unintended date change\n    baseline: ${before.reviewDate} | ${before.topDateLabel}\n    current : ${after.reviewDate} | ${after.topDateLabel}`);
  }
  if (after.mainHtmlSha256 !== before.mainHtmlSha256) {
    changedMain.push(before.route);
    if (!EDITABLE_ROUTES.includes(before.route)) blockers.push(`[Scope] ${before.route}: <main> changed but the page is not in the allowed edit list`);
  }
  const expectedFooter = before.footerText.replace(/Most recent source check: [A-Z][a-z]+ \d{1,2}, \d{4}/, FOOTER_SOURCE_CHECK);
  if (after.footerText !== expectedFooter) blockers.push(`[Footer] ${before.route}: footer differs from baseline beyond the source-check date`);
}
for (const route of current.keys()) {
  if (!baseline.pages.some((p) => p.route === route)) blockers.push(`[Routes] New unexpected route ${route}`);
}
info.push(`<main> changed on: ${changedMain.join(', ') || '(none)'}`);

// 2. Protected pages: zero <main> change.
for (const route of PROTECTED_ROUTES) {
  const before = baseline.pages.find((p) => p.route === route);
  const after = current.get(route);
  if (!before || !after) { blockers.push(`[Protected] Missing ${route}`); continue; }
  if (after.mainTextSha256 !== before.mainTextSha256 || after.mainHtmlSha256 !== before.mainHtmlSha256) blockers.push(`[Protected] ${route}: <main> changed vs baseline`);
}

// 3. Required new copy, stale copy removed, source links present, forbidden phrases absent from new copy.
for (const [route, snippets] of Object.entries(REQUIRED_COPY)) {
  const text = current.get(route)?.mainText ?? '';
  for (const snippet of snippets) {
    if (!text.includes(norm(snippet))) blockers.push(`[Copy] ${route}: missing "${snippet.slice(0, 90)}…"`);
  }
}
for (const [route, patterns] of Object.entries(STALE_COPY)) {
  const text = current.get(route)?.mainText ?? '';
  for (const pattern of patterns) if (pattern.test(text)) blockers.push(`[Stale] ${route}: still contains ${pattern}`);
}
for (const [route, urls] of Object.entries(REQUIRED_LINKS)) {
  const html = pageByRoute.get(route)?.html ?? '';
  for (const url of urls) if (!html.includes(`href="${url}"`)) blockers.push(`[Sources] ${route}: missing link ${url}`);
}
for (const route of EDITABLE_ROUTES) {
  const before = baseline.pages.find((p) => p.route === route)?.mainText ?? '';
  const after = current.get(route)?.mainText ?? '';
  for (const pattern of FORBIDDEN_IN_NEW_COPY) {
    const countBefore = (before.match(new RegExp(pattern.source, 'gi')) ?? []).length;
    const countAfter = (after.match(new RegExp(pattern.source, 'gi')) ?? []).length;
    if (countAfter > countBefore) blockers.push(`[Forbidden] ${route}: new copy adds ${pattern} (${countBefore} -> ${countAfter})`);
  }
}

// 4. Footer date on every page.
for (const page of manifest.pages) {
  if (!page.html.includes(FOOTER_SOURCE_CHECK)) blockers.push(`[Footer] ${page.file}: missing "${FOOTER_SOURCE_CHECK}"`);
}

// 5. Sitemap count and internal links.
const sitemapCheck = validateSitemapConsistency(manifest);
for (const failure of sitemapCheck.failures) blockers.push(`[Sitemap] ${failure}`);
if (sitemapCheck.pageUrls.length !== EXPECTED_SITEMAP_COUNT) blockers.push(`[Sitemap] Expected ${EXPECTED_SITEMAP_COUNT} URLs, found ${sitemapCheck.pageUrls.length}`);
info.push(`Sitemap URLs: ${sitemapCheck.pageUrls.length}`);
let internalLinks = 0;
for (const page of manifest.pages) {
  for (const match of page.html.matchAll(/<a\b[^>]*\bhref="(\/[^"]*)"/gi)) {
    const href = match[1];
    if (!href || href.startsWith('//')) continue;
    const [rawPath, fragment] = href.split('#');
    const cleanPath = rawPath.split('?')[0];
    if (!cleanPath) continue;
    internalLinks += 1;
    const targetFile = /\.[a-z0-9]+$/i.test(cleanPath)
      ? join(root, cleanPath.replace(/^\//, ''))
      : cleanPath === '/' ? join(root, 'index.html') : join(root, cleanPath.replace(/^\//, ''), 'index.html');
    if (!existsSync(targetFile)) blockers.push(`[Internal link] ${page.file}: broken href "${href}"`);
    else if (fragment && !/\.[a-z0-9]+$/i.test(cleanPath)) {
      const preset = cleanPath === '/tools/trump-account-growth-calculator/' && /^preset=(50|100|200)-(0|4|6)$/.test(fragment);
      if (!preset && !readFileSync(targetFile, 'utf8').includes(`id="${fragment}"`)) blockers.push(`[Internal link] ${page.file}: broken fragment "${href}"`);
    }
  }
}
info.push(`Internal links checked: ${internalLinks}`);

// 6. Ads/analytics/consent/contact infrastructure.
const adsTxtPath = join(root, 'ads.txt');
if (!existsSync(adsTxtPath) || readFileSync(adsTxtPath, 'utf8').trim() !== EXPECTED_ADS_TXT) blockers.push('[Infra] dist/ads.txt missing or altered');
for (const page of manifest.pages) {
  const { file, html } = page;
  if (!html.includes('content="ca-pub-5365178989588106"')) blockers.push(`[Infra] ${file}: missing AdSense meta tag`);
  if (file !== '404.html' && !html.includes('adsbygoogle.js?client=ca-pub-5365178989588106')) blockers.push(`[Infra] ${file}: missing AdSense script`);
  if (!html.includes('G-N9EH3BD3FS')) blockers.push(`[Infra] ${file}: missing GA4 ID`);
  if (!html.includes('hello@childsavingslab.com')) blockers.push(`[Infra] ${file}: missing hello@childsavingslab.com`);
  if (!html.includes('Cookie Settings')) blockers.push(`[Infra] ${file}: missing Cookie Settings CMP link`);
}

// 7. Repo hygiene.
try {
  const tracked = execFileSync('git', ['ls-files', '.orca-handoff.md', '.orca-brief.md', '.orca-baseline'], { encoding: 'utf8' }).trim();
  if (tracked) blockers.push(`[Hygiene] .orca-* tracked in git: ${tracked}`);
} catch {}

console.log('=== December 21 update review gate ===');
for (const line of info) console.log(`  ${line}`);
if (blockers.length) {
  console.error(`\nFAILED with ${blockers.length} blocker(s):`);
  for (const b of blockers) console.error(`- ${b}`);
  process.exit(1);
}
console.log('\nPASSED: TDH unchanged, 6 protected pages unchanged, only allowed dates moved, new copy present, stale copy gone, no new forbidden phrases, sitemap 37, 0 broken internal links, ads/GA4/CMP/contact intact.');
