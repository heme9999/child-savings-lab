export type SourceStatus = 'temporary regulations' | 'official guidance' | 'form instructions' | 'proposed rule' | 'technical release' | 'official overview' | 'regulator overview';

interface SourceDetails {
  id: string;
  title: string;
  publisher: string;
  url: string;
  publishedAt: string;
  verifiedAt: string;
  note: string;
}

export type SourceRecord = SourceDetails & (
  | { status: 'proposed rule'; proposedApplicability: string; effectiveFrom?: never }
  | { status: Exclude<SourceStatus, 'proposed rule'>; effectiveFrom: string; proposedApplicability?: never }
);

export const sources: SourceRecord[] = [
  {
    id: 'TREASURY-TD-10056',
    title: 'TD 10056: Trump Accounts',
    publisher: 'U.S. Treasury and Internal Revenue Service',
    url: 'https://www.federalregister.gov/documents/2026/09/30/2026-20026/trump-accounts',
    publishedAt: '2026-09-30',
    verifiedAt: '2026-11-27',
    effectiveFrom: '2026-09-30',
    status: 'temporary regulations',
    note: 'Controlling temporary rules for automatic enrollment, auto accounts, claiming, activation, and qualified general contributions.'
  },
  {
    id: 'IRS-TRUMP-ACCOUNTS',
    title: 'Trump Accounts',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/trumpaccounts',
    publishedAt: '2026-05-01',
    verifiedAt: '2026-11-27',
    effectiveFrom: '2026-01-01',
    status: 'official overview',
    note: 'Current IRS entry point for eligibility, online Form 4547 submission, and status checks.'
  },
  {
    id: 'IRS-FORM-4547',
    title: 'About Form 4547, Trump Account Election(s)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/forms-pubs/about-form-4547',
    publishedAt: '2025-12-01',
    verifiedAt: '2026-10-08',
    effectiveFrom: '2026-01-01',
    status: 'official guidance',
    note: 'Current form hub and revision history.'
  },
  {
    id: 'IRS-FORM-4547-INSTRUCTIONS',
    title: 'Instructions for Form 4547 (12/2025)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/instructions/i4547',
    publishedAt: '2025-12-01',
    verifiedAt: '2026-11-27',
    effectiveFrom: '2026-01-01',
    status: 'form instructions',
    note: 'Primary source for account, pilot, authorized-individual, contribution, investment, and distribution rules used by the tools.'
  },
  {
    id: 'IRS-REV-PROC-2026-25',
    title: 'Revenue Procedure 2026-25',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/pub/irs-irbs/irb26-29.pdf',
    publishedAt: '2026-07-13',
    verifiedAt: '2026-10-08',
    effectiveFrom: '2026-07-13',
    status: 'official guidance',
    note: 'Addresses the transfer-tax safe harbor for certain individual contributions and confirms the $5,000 aggregate annual limit.'
  },
  {
    id: 'DOL-TR-2026-02',
    title: 'Technical Release 2026-02',
    publisher: 'U.S. Department of Labor',
    url: 'https://www.dol.gov/sites/dolgov/files/ebsa/employers-and-advisers/guidance/technical-releases/26-02.pdf',
    publishedAt: '2026-07-01',
    verifiedAt: '2026-10-08',
    effectiveFrom: '2026-07-01',
    status: 'technical release',
    note: 'DOL guidance on ERISA treatment and employer contribution programs.'
  },
  {
    id: 'IRS-PROPOSED-EMPLOYER-2026',
    title: 'Proposed Regulations: Trump Account Contribution Programs',
    publisher: 'U.S. Treasury and Internal Revenue Service',
    url: 'https://www.irs.gov/pub/irs-irbs/irb26-37.pdf',
    publishedAt: '2026-09-08',
    verifiedAt: '2026-10-12',
    proposedApplicability: 'Not final. Proposed for plan years beginning on or after publication of final regulations; the proposal describes permitted earlier reliance. August 11, 2026 is the original Federal Register publication date, not an effective date.',
    status: 'proposed rule',
    note: 'Proposed—not final—employer program rules. Employer pages label this status explicitly.'
  },
  {
    id: 'IRS-PROPOSED-INVESTMENTS-2026',
    title: 'Proposed Regulations: Eligible Investments for Trump Accounts',
    publisher: 'U.S. Treasury and Internal Revenue Service',
    url: 'https://www.irs.gov/irb/2026-38_irb',
    publishedAt: '2026-09-14',
    verifiedAt: '2026-10-12',
    proposedApplicability: 'Not final. Proposed for tax years beginning on or after January 1, 2026, except the trustee procedures in paragraph (g), which depend on final publication. Earlier reliance has conditions. August 21, 2026 is the original Federal Register publication date, not an effective date.',
    status: 'proposed rule',
    note: 'Explains the statutory 0.10% fund-expense ceiling and distinguishes investment-fund expenses from trustee or intermediary fees.'
  },
  {
    id: 'IRS-529-QA',
    title: '529 Plans: Questions and Answers',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/newsroom/529-plans-questions-and-answers',
    publishedAt: 'Publication date not established; consult the source revision',
    verifiedAt: '2026-10-10',
    effectiveFrom: 'Overview, not a regulation; check applicable-year law',
    status: 'official overview',
    note: 'Federal tax overview for qualified tuition programs. Some examples describe older law; historical K–12 dollar limits are not used as current 2026 limits.'
  },
  {
    id: 'SEC-529-INTRO', title: 'An Introduction to 529 Plans — Investor Bulletin',
    publisher: 'U.S. Securities and Exchange Commission, Investor.gov',
    url: 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/introduction-529-plans-investor-bulletin',
    publishedAt: '2026-01-28', verifiedAt: '2026-10-10', effectiveFrom: 'Educational bulletin, not a regulation',
    status: 'official overview', note: 'Dated overview of plan types, investment risks, costs, and qualified uses. A staff bulletin does not replace governing law or plan terms.'
  },
  {
    id: 'SEC-529-QUESTIONS', title: '10 Questions to Consider Before Opening a 529 Account',
    publisher: 'U.S. Securities and Exchange Commission, Investor.gov',
    url: 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-10',
    publishedAt: '2026-01-28', verifiedAt: '2026-10-10', effectiveFrom: 'Educational bulletin, not a regulation',
    status: 'official overview', note: 'Questions about costs, state incentives, account arrangements, and unused funds; no provider ranking.'
  },
  {
    id: 'IRS-IRA-LIMITS', title: 'Retirement Topics — IRA Contribution Limits',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-ira-contribution-limits',
    publishedAt: 'Not specified here; consult the source revision', verifiedAt: '2026-10-10', effectiveFrom: 'Use the applicable tax-year rules',
    status: 'official guidance', note: 'Combined IRA limits, taxable-compensation requirement, and Roth income limitations. The comparison does not calculate a child’s allowable contribution.'
  },
  {
    id: 'IRS-ABLE-OVERVIEW', title: 'ABLE Accounts — Tax Benefit for People With Disabilities',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/government-entities/federal-state-local-governments/able-accounts-tax-benefit-for-people-with-disabilities',
    publishedAt: 'Page last reviewed November 17, 2026', verifiedAt: '2026-12-08', effectiveFrom: 'Tax year 2026 rules',
    status: 'official overview', note: 'Age-46 onset rule beginning in 2026, the $20,000 2026 annual contribution limit, ABLE to Work contributions, 529 rollovers, and the saver’s credit.'
  },
  {
    id: 'SSA-POMS-ABLE', title: 'POMS SI 01130.740 — Achieving a Better Life Experience (ABLE) Accounts',
    publisher: 'Social Security Administration',
    url: 'https://secure.ssa.gov/poms.nsf/lnx/0501130740',
    publishedAt: 'TN 135 (04-26), effective February 26, 2026', verifiedAt: '2026-12-08', effectiveFrom: '2026-02-26',
    status: 'official guidance', note: 'SSI treatment: $100,000 resource exclusion, suspension above it with continued Medicaid, housing distributions, qualifying routes, qualified disability expenses, one-account rule, and Medicaid reimbursement at death.'
  },
  {
    id: 'FINRA-CUSTODIAL', title: 'Saving for College: UGMA and UTMA Custodial Accounts',
    publisher: 'Financial Industry Regulatory Authority (FINRA)',
    url: 'https://syndication.finra.org/content/saving-college-ugma-and-utma-custodial-accounts',
    publishedAt: '2017-10-02', verifiedAt: '2026-10-10', effectiveFrom: 'State law governs; historical overview',
    status: 'regulator overview', note: 'Used only for irrevocable child ownership and custodial structure. Historical tax thresholds and financial-aid figures are not used as current rules; FINRA is not a federal tax authority.'
  },
  {
    id: 'IRS-IRB-2025-52', title: 'Internal Revenue Bulletin 2025-52 (Notice 2025-68)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/irb/2025-52_IRB',
    publishedAt: 'Internal Revenue Bulletin 2025-52', verifiedAt: '2026-12-02', effectiveFrom: 'Notice of intent to issue regulations; not itself a regulation',
    status: 'official guidance', note: 'Describes Public Law 119-21, enacted July 4, 2025, as adding Code sections 530A, 128, and 6434, and announces intended Trump Account regulations.'
  },
  {
    id: 'IRS-TRUMP-FAQ', title: 'Trump Accounts Frequently Asked Questions',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/faqs/trump-accounts-frequently-asked-questions',
    publishedAt: 'Page last reviewed or updated 2026-10-21', verifiedAt: '2026-12-02', effectiveFrom: 'Current IRS procedures; check for later updates',
    status: 'official guidance', note: 'Status checks through the Trump Accounts app or website, the 866-USA-4547 help line, Notice CP318, pilot elections already requested, and correcting Form 4547 without Form 1040-X. IRS phone assistors cannot claim an account or correct an election.'
  },
  {
    id: 'TRUMPACCOUNTS-GOV', title: 'TrumpAccounts.gov',
    publisher: 'U.S. Department of the Treasury',
    url: 'https://trumpaccounts.gov/',
    publishedAt: 'No revision date shown; checked 2026-12-02', verifiedAt: '2026-12-02', effectiveFrom: 'Current program portal',
    status: 'official overview', note: 'Official portal: claiming through the authorized app or TrumpAccount.com, identity and relationship confirmation, official sender addresses, the never-ask-for-codes warning, and contributions after a claim.'
  },
  {
    id: 'FINRA-INVESTING-CHILDREN', title: 'Ways to Invest for Children',
    publisher: 'Financial Industry Regulatory Authority (FINRA)',
    url: 'https://www.finra.org/investors/insights/investing-children',
    publishedAt: '2026-06-30', verifiedAt: '2026-12-02', effectiveFrom: 'Investor education, not a regulation; state law governs custodial accounts',
    status: 'regulator overview', note: 'UTMA flexibility relative to UGMA, use solely for the minor’s benefit, transfer at a state-defined age of majority, and custodial IRA contributions capped by the child’s earnings. Not used for tax or financial-aid figures.'
  },
  {
    id: 'IRS-KIDDIE-TAX', title: 'Topic No. 553, Tax on a Child’s Investment and Other Unearned Income (Kiddie Tax)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/taxtopics/tc553',
    publishedAt: 'Page last reviewed or updated 2026-09-24', verifiedAt: '2026-12-16', effectiveFrom: 'Current-year Form 8615 and Form 8814 thresholds',
    status: 'official guidance', note: 'Form 8615 applies when a child’s unearned income is more than $2,700 and an age test is met; the Form 8814 parental election requires gross income under $13,500 from interest and dividends only.'
  },
  {
    id: 'IRS-GIFT-TAX-FAQ', title: 'Frequently Asked Questions on Gift Taxes',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/businesses/small-businesses-self-employed/frequently-asked-questions-on-gift-taxes',
    publishedAt: 'Consult the page revision', verifiedAt: '2026-12-02', effectiveFrom: 'Calendar-year annual exclusion; 2026 amount $19,000 per recipient',
    status: 'official guidance', note: 'Annual gift-tax exclusion table, including $19,000 per recipient for 2026. Not used for estate-planning or lifetime-exemption advice.'
  },
  {
    id: 'IRS-IR-2025-111', title: '401(k) Limit Increases to $24,500 for 2026, IRA Limit Increases to $7,500',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/newsroom/401k-limit-increases-to-24500-for-2026-ira-limit-increases-to-7500',
    publishedAt: '2025-11-13', verifiedAt: '2026-12-02', effectiveFrom: '2026 tax year',
    status: 'official guidance', note: 'Sets the 2026 IRA contribution limit at $7,500 and the 2026 Roth IRA phase-out for single filers at $153,000–$168,000. The page is marked archival; Notice 2025-67 is the underlying guidance.'
  },
  {
    id: 'IRS-ROTH-TOPIC-309', title: 'Topic No. 309, Roth IRA Contributions',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/taxtopics/tc309',
    publishedAt: 'Page last reviewed or updated 2026-11-09', verifiedAt: '2026-12-02', effectiveFrom: 'Use the applicable tax-year rules',
    status: 'official guidance', note: 'Roth IRA contributions require taxable compensation and aren’t deductible. Definitions of compensation are in Publication 590-A, Chapter 2.'
  },
  {
    id: 'ED-FAFSA-2026-27', title: 'Free Application for Federal Student Aid, July 1, 2026 – June 30, 2027',
    publisher: 'U.S. Department of Education, Federal Student Aid',
    url: 'https://studentaid.gov/sites/default/files/2026-27-fafsa-form.pdf',
    publishedAt: '2026–27 award year form', verifiedAt: '2026-12-02', effectiveFrom: '2026–27 award year',
    status: 'official guidance', note: 'Used only for how UGMA/UTMA accounts owned by the student are reported as student assets and the exclusion where the student is custodian but not owner. Checked from the form’s published text; check the current award year before relying on it.'
  },
  {
    id: 'IRS-PUB-970', title: 'Publication 970 (2025), Tax Benefits for Education',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/publications/p970',
    publishedAt: '2025 edition', verifiedAt: '2026-12-16', effectiveFrom: 'Tax year 2025 text; check the current edition',
    status: 'official guidance', note: '529 (QTP) rollovers to Roth IRAs: 15-year account rule, 5-year contribution rule, direct trustee-to-trustee transfer, annual-limit interaction; $10,000 student-loan limit and sibling rule; registered apprenticeships and postsecondary credentialing expenses; ABLE rollovers; the members-of-the-family list for beneficiary changes; pro-rata earnings on distributions; and the 10% additional-tax exceptions for scholarships, U.S. military academy attendance, death, and disability.'
  },
  {
    id: 'IRS-PUB-590-A', title: 'Publication 590-A (2025), Contributions to Individual Retirement Arrangements',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/publications/p590a',
    publishedAt: '2025 edition', verifiedAt: '2026-12-08', effectiveFrom: 'Tax year 2025 text; check the current edition',
    status: 'official guidance', note: 'Section on qualified tuition program rollovers to a Roth IRA: $35,000 lifetime limit, annual-limit cap, and prior-year designation of rollovers made by April 15.'
  },
  {
    id: 'IRS-1099-Q-INSTRUCTIONS', title: 'Instructions for Form 1099-Q (04/2025)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/instructions/i1099q',
    publishedAt: 'Revised April 2025; page updated 2026-04-30', verifiedAt: '2026-12-08', effectiveFrom: 'Current revision',
    status: 'form instructions', note: 'Box 4b reports a direct trustee-to-trustee transfer from a QTP to a Roth IRA. Form 5498 Box 10 reporting is in the 2026 Instructions for Forms 1099-R and 5498.'
  },
  {
    id: 'IRS-IR-2026-136', title: '401(k) Limit Increases to $25,500 for 2027, IRA Limit Remains $7,500 (IR-2026-136)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/newsroom/401k-limit-increases-to-25500-for-2027-ira-limit-remains-7500',
    publishedAt: '2026-11-12', verifiedAt: '2026-12-08', effectiveFrom: '2027 tax year',
    status: 'official guidance', note: '2027 IRA contribution limit stays $7,500; age-50 IRA catch-up stays $1,100. Underlying guidance is Notice 2026-66.'
  },
  {
    id: 'IRS-IR-2026-133', title: 'IRS Releases Tax Inflation Adjustments for Tax Year 2027 (IR-2026-133)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/newsroom/irs-releases-tax-inflation-adjustments-for-tax-year-2027-taxpayers-continue-to-benefit-from-the-working-families-tax-cuts',
    publishedAt: '2026-11-05', verifiedAt: '2026-12-08', effectiveFrom: '2027 tax year',
    status: 'official guidance', note: '2027 annual gift exclusion of $20,000 (up from $19,000) and basic exclusion amount of $15,480,000 (up from $15,000,000). Underlying guidance is Revenue Procedure 2026-35.'
  },
  {
    id: 'IRS-FORM-709-INSTRUCTIONS', title: 'Instructions for Form 709 (2025)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/instructions/i709',
    publishedAt: '2025 instructions', verifiedAt: '2026-12-08', effectiveFrom: 'Tax year 2025 text; check the current edition',
    status: 'form instructions', note: 'Gift splitting requires a return; no joint returns; direct tuition and medical exclusions; 529 contributions do not qualify for the educational exclusion; five-year 529 election on Schedule A, line B.'
  },
  {
    id: 'FSA-AVG-2026-27-CH2', title: '2026–27 FSA Handbook, Application and Verification Guide, Ch. 2: Filling Out the FAFSA Form',
    publisher: 'U.S. Department of Education, Federal Student Aid',
    url: 'https://fsapartners.ed.gov/knowledge-center/fsa-handbook/2026-2027/application-and-verification-guide/ch2-filling-out-fafsa-form',
    publishedAt: '2026–27 award year', verifiedAt: '2026-12-08', effectiveFrom: '2026–27 award year',
    status: 'official guidance', note: 'Asset reporting: 529s designated for the student are parental investments; siblings’ 529s excluded; UGMA/UTMA are the minor’s asset; retirement plans and ABLE accounts excluded; asset values as of the signing date; contributor rules for divorced parents.'
  },
  {
    id: 'FSA-AVG-2026-27-CH3', title: '2026–27 FSA Handbook, Application and Verification Guide, Ch. 3: Student Aid Index and Pell Grant Eligibility',
    publisher: 'U.S. Department of Education, Federal Student Aid',
    url: 'https://fsapartners.ed.gov/knowledge-center/fsa-handbook/2026-2027/application-and-verification-guide/ch3-student-aid-index-sai-and-pell-grant-eligibility',
    publishedAt: '2026–27 award year', verifiedAt: '2026-12-08', effectiveFrom: '2026–27 award year',
    status: 'official guidance', note: 'SAI formula: 12% parent asset conversion, 22%–47% parent income rates, 20% student asset rate; exemptions from asset reporting.'
  },
  {
    id: 'FSA-AVG-2027-28-CH3', title: '2027–28 FSA Handbook, Application and Verification Guide, Ch. 3: Student Aid Index and Pell Grant Eligibility',
    publisher: 'U.S. Department of Education, Federal Student Aid',
    url: 'https://fsapartners.ed.gov/knowledge-center/fsa-handbook/2027-2028/application-and-verification-guide/ch3-student-aid-index-sai-and-pell-grant-eligibility',
    publishedAt: '2027–28 award year', verifiedAt: '2026-12-08', effectiveFrom: '2027–28 award year',
    status: 'official guidance', note: 'Same 12% and 20% asset rates; asset-reporting exemptions use 2025 AGI and benefits received in 2025 or 2026.'
  },
  {
    id: 'IRS-REV-PROC-2025-32', title: 'Revenue Procedure 2025-32 (2026 inflation adjustments)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/pub/irs-drop/rp-25-32.pdf',
    publishedAt: '2025-10-09', verifiedAt: '2026-12-16', effectiveFrom: 'Taxable years beginning in 2026',
    status: 'official guidance', note: 'Section 3.02: the 2026 kiddie tax amount is $1,350, and a child’s gross income must be more than $1,350 but less than $13,500 for the Form 8814 parental election.'
  },
  {
    id: 'IRS-REV-PROC-2026-35', title: 'Revenue Procedure 2026-35 (2027 inflation adjustments)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/pub/irs-drop/rp-26-35.pdf',
    publishedAt: '2026-11-05', verifiedAt: '2026-12-16', effectiveFrom: 'Taxable years beginning in 2027',
    status: 'official guidance', note: 'Section 3.02: the 2027 kiddie tax amount is $1,400, and the Form 8814 gross-income range is more than $1,400 but less than $14,000. Section 3.17: the 2027 Section 127 educational assistance exclusion is $5,400.'
  },
  {
    id: 'IRS-FORM-8615-INSTRUCTIONS', title: 'Instructions for Form 8615 (2025)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/instructions/i8615',
    publishedAt: '2025 edition (latest posted as of 2026-12-16)', verifiedAt: '2026-12-16', effectiveFrom: 'Tax year 2025 text; check for a later edition',
    status: 'form instructions', note: 'Who must file Form 8615: the three age and support tests, at least one living parent, a filing requirement, and no joint return. Used for the rules, not for 2026 or 2027 dollar thresholds.'
  },
  {
    id: 'IRS-FORM-8814-INSTRUCTIONS', title: 'Instructions for Form 8814 (2025)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/instructions/i8814',
    publishedAt: '2025 edition (latest posted as of 2026-12-16)', verifiedAt: '2026-12-16', effectiveFrom: 'Tax year 2025 text; check for a later edition',
    status: 'form instructions', note: 'Conditions for the parental election (interest and dividends only, no estimated payments or backup withholding) and the listed effects of a higher parental AGI. Used for the rules, not for 2026 or 2027 dollar thresholds.'
  },
  {
    id: 'IRS-FS-2026-10', title: 'Updates to Frequently Asked Questions About Educational Assistance Programs (FS-2026-10)',
    publisher: 'Internal Revenue Service',
    url: 'https://www.irs.gov/newsroom/updates-to-frequently-asked-questions-about-educational-assistance-programs',
    publishedAt: 'April 2026 (supersedes FS-2024-22)', verifiedAt: '2026-12-16', effectiveFrom: 'Current Section 127 rules as amended by Public Law 119-21',
    status: 'official guidance', note: 'Section 127 FAQs: the $5,250 per-calendar-year exclusion, qualified education loan payments as educational assistance, and cost-of-living adjustments for taxable years beginning after 2026.'
  }
];

export const sourceById = Object.fromEntries(sources.map((source) => [source.id, source]));
