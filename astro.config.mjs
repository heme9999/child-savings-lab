import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// lastmod = date of the last commit that touched the page's own source file.
// Omitted (rather than guessed) when git history is unavailable or shallow.
function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const historyAvailable = git(['rev-parse', '--is-shallow-repository']) === 'false';

function lastmodFor(url) {
  if (!historyAvailable) return undefined;
  const route = new URL(url).pathname.replace(/^\/|\/$/g, '');
  const file = route ? `src/pages/${route}/index.astro` : 'src/pages/index.astro';
  if (!existsSync(file)) return undefined;
  return git(['log', '-1', '--format=%cI', '--', file]) || undefined;
}

export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || 'https://childsavingslab.com',
  output: 'static',
  integrations: [
    sitemap({
      serialize(item) {
        const lastmod = lastmodFor(item.url);
        if (lastmod) item.lastmod = lastmod;
        return item;
      },
    }),
  ],
  build: { format: 'directory' },
});
