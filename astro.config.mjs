import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readFileSync } from 'node:fs';

// lastmod comes from content-manifest.json, which changes a page's date only when its visible content
// (title, meta description, <main> text, links, images) changes. See scripts/lib/content-manifest.mjs.
// It no longer depends on git history, so shallow clones and squash merges cannot move it.
const contentManifest = JSON.parse(readFileSync(new URL('./content-manifest.json', import.meta.url), 'utf8'));

export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || 'https://childsavingslab.com',
  output: 'static',
  integrations: [
    sitemap({
      serialize(item) {
        // A page missing from the manifest gets no lastmod; `npm run verify` then fails until it is added.
        const lastmod = contentManifest.pages[item.url]?.lastmod;
        if (lastmod) item.lastmod = lastmod;
        return item;
      },
    }),
  ],
  build: { format: 'directory' },
});
