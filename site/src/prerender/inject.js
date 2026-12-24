/**
 * Pure: puts a page's prerendered markup into the HTML Vite emitted. Kept DOM-free and
 * dependency-free so `scripts/prerender.mjs` and the tests share it.
 */

/** The empty mount point every page's HTML template carries. */
export const ROOT_MARKER = '<div id="root"></div>';

/**
 * Returns `html` with `body` inside `#root` (wrapped in `<div data-prerender>`, the hook every
 * prerender-only CSS rule hangs off — React's first commit removes it, and the rules with it)
 * and `style` as a `<style>` at the end of `<head>`. Throws rather than guess when the template
 * is not the one expected: no `#root`, a non-empty one, two of them, or no `</head>`.
 */
export function injectPrerender(html, body, style) {
  const roots = html.split(ROOT_MARKER).length - 1;
  if (roots !== 1) throw new Error(`expected exactly one empty #root, found ${roots}`);
  if (html.split('</head>').length !== 2) throw new Error('expected exactly one </head>');
  if (!body || !body.trim()) throw new Error('nothing to inject: the prerendered body is empty');
  // Replacer functions, never replacement strings: "$4.99" in the markup is a `$n` pattern.
  return html
    .replace('</head>', () => `<style data-prerender-style>${style}</style>\n  </head>`)
    .replace(ROOT_MARKER, () => `<div id="root"><div data-prerender>${body}</div></div>`);
}
