// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (relPath) => readFileSync(join(ROOT, relPath), 'utf8');

const INDEXED_PAGES = [
  { file: 'index.html', url: 'https://patchscreen.app/', title: 'PatchScreen — A modern UI for your classic synth' },
  { file: 'setup/index.html', url: 'https://patchscreen.app/setup/', title: 'PatchScreen — Set Up Guide' },
];
const SHARE_IMAGE = 'https://patchscreen.app/social.png?v=20261230';

function meta(html, attr, key) {
  const escaped = key.replace(/[.:]/g, '\\$&');
  const m = html.match(new RegExp(`<meta ${attr}="${escaped}" content="([^"]*)"`));
  return m ? m[1] : null;
}

describe('patchscreen.app share and search metadata', () => {
  it.each(INDEXED_PAGES)('$file carries canonical URL and full Open Graph / X share card', ({ file, url, title }) => {
    const html = read(file);
    expect(html).toContain(`<title>${title}</title>`);
    expect(meta(html, 'property', 'og:title')).toBe(title);
    expect(meta(html, 'name', 'twitter:title')).toBe(title);

    const description = meta(html, 'name', 'description');
    expect(description, 'description').toBeTruthy();
    expect(description.length, 'description fits a search snippet').toBeLessThanOrEqual(160);
    expect(meta(html, 'property', 'og:description')).toBe(description);
    expect(meta(html, 'name', 'twitter:description')).toBe(description);

    expect(meta(html, 'property', 'og:url')).toBe(url);
    expect(html).toContain(`<link rel="canonical" href="${url}" />`);
    expect(meta(html, 'property', 'og:image')).toBe(SHARE_IMAGE);
    expect(meta(html, 'property', 'og:image:width')).toBe('1200');
    expect(meta(html, 'property', 'og:image:height')).toBe('630');
    expect(meta(html, 'property', 'og:image:alt')).toBeTruthy();
    expect(meta(html, 'name', 'twitter:card')).toBe('summary_large_image');
    expect(meta(html, 'name', 'twitter:image')).toBe(SHARE_IMAGE);
  });

  // A computer has no MIDI socket: a synth reaches it over USB, or through a MIDI interface.
  it.each(['index.html', 'setup/index.html', 'public/llms.txt'])(
    '%s never says a MIDI cable alone reaches the computer',
    (file) => {
      const text = read(file);
      expect(text).not.toMatch(/MIDI cable/i);
      expect(text).toMatch(/USB/);
      expect(text).toMatch(/MIDI interface/);
    },
  );

  it('marks 404.html as noindex so error pages stay out of search results', () => {
    const html = read('404.html');
    expect(meta(html, 'name', 'robots')).toBe('noindex');
  });

  it('ships a 1200x630 PNG share image at public/social.png', () => {
    const png = readFileSync(join(ROOT, 'public/social.png'));
    expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('keeps home page JSON-LD valid and accurate', () => {
    const html = read('index.html');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    expect(blocks.length).toBe(1);
    const data = JSON.parse(blocks[0][1]);
    expect(data['@type']).toBe('SoftwareApplication');
    expect(data.name).toBe('PatchScreen');
    expect(data.url).toBe('https://patchscreen.app/');
    expect(data.offers.price).toBe('0');
  });

  it('ships matching robots.txt, sitemap.xml, and llms.txt for patchscreen.app', () => {
    const robots = read('public/robots.txt');
    expect(robots.match(/^User-agent:/gm)).toEqual(['User-agent:']);
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).toMatch(/^Sitemap: https:\/\/patchscreen\.app\/sitemap\.xml$/m);

    const sitemap = read('public/sitemap.xml');
    expect(sitemap).toContain('<loc>https://patchscreen.app/</loc>');
    expect(sitemap).toContain('<loc>https://patchscreen.app/setup/</loc>');

    const llms = read('public/llms.txt');
    expect(llms).toContain('# PatchScreen');
    expect(llms).toContain('https://patchscreen.app/');
    expect(llms).toContain('https://patchscreen.app/setup/');
  });
});
