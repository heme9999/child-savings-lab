export const siteContact = {
  email: 'hello@childsavingslab.com',
  emailHref: 'mailto:hello@childsavingslab.com'
} as const;

// Public ownership proof, not an API key or tracking identifier. Keep on future deployments.
export const siteVerification = {
  google: 'wMz2VDeMwD8R6yiCgJIqFD_wM2wSzrSEauzvCtzKHyw',
  // Google AdSense site ownership (publisher account); must match public/ads.txt.
  adsenseAccount: 'ca-pub-5365178989588106'
} as const;

// Google Analytics 4 web stream "Child Savings Lab" (property childsavingslab.com).
// Form-interaction events are turned off in GA so calculator use is not sent as form events.
export const siteAnalytics = {
  ga4MeasurementId: 'G-N9EH3BD3FS',
  clarityProjectId: 'zxcy4s2607'
} as const;

// The publication's real author. Keep this to facts the author has supplied; no invented credentials.
export const siteAuthor = {
  name: 'Peter',
  href: '/authors/',
  summary: 'Economics graduate with more than ten years of work in investing, finance, management, and commercial real estate operations.'
} as const;
