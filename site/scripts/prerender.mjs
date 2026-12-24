#!/usr/bin/env node
/**
 * Build-time HTML prerender (lifted from Applivation's marketing site).
 * Renders each HTML page tree to static HTML inside `#root` so first paint does not wait for JS.
 */
import { build } from 'vite';
import { readFile, writeFile, rm, readdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { injectPrerender } from '../src/prerender/inject.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = path.join(root, 'dist');
const ENTRY = 'src/prerender/entry-server.jsx';
const REAL_STACKED = path.join(root, 'src/story/StackedChapter.jsx');
const SSR_STACKED = path.join(root, 'src/prerender/StackedChapter.jsx');
const CHAPTER_PAGES = ['index.html'];

const swapStackedChapter = {
  name: 'patchscreen:prerender-stacked-chapter',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || importer === SSR_STACKED) return null;
    if (!/(^|\/)StackedChapter(\.jsx)?$/.test(source)) return null;
    const resolved = path.resolve(path.dirname(importer), source);
    return resolved === REAL_STACKED || `${resolved}.jsx` === REAL_STACKED ? SSR_STACKED : null;
  },
};

async function main() {
  const ssrOut = await mkdtemp(path.join(root, '.prerender-'));
  try {
    await build({
      root,
      configFile: path.join(root, 'vite.config.js'),
      logLevel: 'warn',
      plugins: [swapStackedChapter],
      build: { ssr: ENTRY, outDir: ssrOut, emptyOutDir: true, copyPublicDir: false, minify: false, sourcemap: false },
    });
    const { render, PAGE_NAMES, PRERENDER_STYLE } = await import(pathToFileURL(path.join(ssrOut, 'entry-server.js')).href);
    const emittedAssets = new Set(await readdir(path.join(dist, 'assets')));

    for (const page of PAGE_NAMES) {
      const file = path.join(dist, page);
      const template = await readFile(file, 'utf8');
      const body = render(page);
      for (const tag of ['<header', '<main', '<footer']) {
        if (!body.includes(tag)) throw new Error(`${page}: prerendered markup has no ${tag}`);
      }
      if (body.includes('data-story-stage')) throw new Error(`${page}: the pinned stage must never be prerendered`);
      if (CHAPTER_PAGES.includes(page)) {
        for (const marker of ['data-prerender-story', 'data-prerender-stacked']) {
          if (!body.includes(marker)) throw new Error(`${page}: chapter page is missing ${marker}`);
        }
      }
      for (const [, asset] of body.matchAll(/["'(]\/assets\/([^"')]+)/g)) {
        if (!emittedAssets.has(asset)) throw new Error(`${page}: prerendered markup references missing /assets/${asset}`);
      }
      const html = injectPrerender(template, body, PRERENDER_STYLE);
      await writeFile(file, html);
      console.log(`prerendered ${page.padEnd(13)} +${(html.length - template.length).toLocaleString()} bytes`);
    }
  } finally {
    await rm(ssrOut, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
