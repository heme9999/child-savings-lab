// Usage (after `astro build`):
//   node scripts/content-manifest.mjs check            fail if content-manifest.json or the sitemap is stale
//   node scripts/content-manifest.mjs update [--now ISO] record new/changed hashes; only those pages get a new lastmod
// `npm run lastmod:update` builds, updates the manifest, then rebuilds so dist/ carries the new sitemap.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { publicSiteUrl, readBuildManifest } from './lib/site-manifest.mjs';
import { checkManifest, checkSitemapLastmod, hashBuiltPages, manifestPath, readManifest, serialiseManifest, updateManifest } from './lib/content-manifest.mjs';

const [command = 'check', ...args] = process.argv.slice(2);
const root = resolve('dist');
if (!existsSync(root)) {
  console.error('dist/ is missing: run `astro build` first.');
  process.exit(1);
}
const build = readBuildManifest(root);
const hashes = hashBuiltPages(build.pages, publicSiteUrl);

if (command === 'update') {
  const nowIndex = args.indexOf('--now');
  const now = nowIndex >= 0 ? args[nowIndex + 1] : new Date().toISOString();
  if (Number.isNaN(Date.parse(now))) throw new Error(`--now must be an ISO timestamp, received ${now}`);
  const current = existsSync(manifestPath) ? readManifest(manifestPath) : { pages: {} };
  const result = updateManifest(current, hashes, now);
  const next = serialiseManifest(result.manifest);
  const unchanged = existsSync(manifestPath) && readFileSync(manifestPath, 'utf8') === next;
  if (!unchanged) writeFileSync(manifestPath, next);
  for (const [label, urls] of [['added', result.added], ['changed', result.changed], ['removed', result.removed]]) {
    for (const url of urls) console.log(`${label}: ${url}`);
  }
  console.log(unchanged ? `${manifestPath} is already current; no lastmod moved.` : `${manifestPath} updated (${result.added.length} added, ${result.changed.length} changed, ${result.removed.length} removed). Rebuild so the sitemap picks it up.`);
} else if (command === 'check') {
  const manifest = readManifest(manifestPath);
  const failures = [...checkManifest(manifest, hashes), ...checkSitemapLastmod(manifest, [...build.sitemapFiles.entries()].filter(([path]) => path !== '/sitemap-index.xml').map(([, xml]) => xml))];
  if (failures.length) {
    console.error(`Content manifest is stale:\n- ${failures.join('\n- ')}\n\nIf these content changes are intended, run \`npm run lastmod:update\` and commit ${manifestPath}.`);
    process.exit(1);
  }
  console.log(`Content manifest current: ${Object.keys(hashes).length} pages, sitemap lastmod matches ${manifestPath}.`);
} else {
  console.error(`Unknown command ${command}; use check or update.`);
  process.exit(1);
}
