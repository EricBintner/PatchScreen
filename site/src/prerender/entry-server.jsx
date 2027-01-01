// The prerender's server entry: `scripts/prerender.mjs` builds it with Vite's SSR build (in
// Node, no browser) and calls `render(page)` for each HTML file, injecting the result into
// `dist/<page>` so the first paint no longer waits for the JS bundle. Nothing here ships to the
// browser; the client entries are untouched and `createRoot` replaces the markup on its first
// commit — the markup is only ever what the page shows BEFORE React runs.
import { renderToStaticMarkup } from 'react-dom/server';
import { STORY_QUERY } from '../story/useMediaQueries';
import { PAGES } from './pages';

/** The prerendered markup for one of the pages in `PAGES` (`'index.html'`, …). */
export function render(page) {
  const entry = PAGES[page];
  if (!entry) throw new Error(`prerender: no page tree for ${page}`);
  return renderToStaticMarkup(entry.tree());
}

export const PAGE_NAMES = Object.keys(PAGES);

/**
 * Every pre-JS rule hangs off `[data-prerender]`, the wrapper `injectPrerender` puts inside
 * `#root`; React's first commit removes it, so none of this applies to what React renders.
 *
 *  1. Which chapter state paints: `[data-prerender-story]` (the blank stage-sized placeholder)
 *     exactly where `useStoryMode()` will say `story` — STORY_QUERY itself — and
 *     `[data-prerender-stacked]` (the real stacked chapter) everywhere else, written as the
 *     query's complement (`not all and <feature>` per feature, OR-ed) so no viewport width or
 *     motion preference shows both or neither.
 *  2. The enter tweens' start state: `StackedChapter` and the features page hide every
 *     `.stacked-panel` / `.feat-reveal` with `gsap.from({ opacity: 0 })` the moment they mount,
 *     then fade them in on scroll. Painting them visible first would make one already in the
 *     viewport blink: visible → hidden → fade. So they start hidden here too. Under reduced
 *     motion the tween is skipped and they mount visible — still hidden here, because the
 *     prerendered panels carry no mockups (see StackedChapter.jsx) and would otherwise paint
 *     their titles over empty boxes; hidden → complete is today's "nothing until JS" exactly.
 *     The keyframe failsafe reveals them after 3 s in case the bundle never arrives — the same
 *     idea as `[data-story-stage]`'s in index.css, with a delay long past any ordinary load so
 *     the fade still begins from hidden.
 *  3. The `/setup/` stage's flat drawing, held back where the page will draw the WebGL scene
 *     (motion allowed; under reduced motion the flat drawing is what the page shows, so it
 *     paints at once). It is a different picture of the same desk, and painting it first made
 *     the page open on one drawing and swap to another. The sheet, its ticks and the controls
 *     paint as usual, and the same failsafe reveals the drawing if the bundle never arrives.
 */
const storyFeatures = STORY_QUERY.split(' and ');
export const NOT_STORY_QUERY = storyFeatures.map((f) => `not all and ${f}`).join(', ');
export const ENTER_HIDDEN_SELECTORS = ['.stacked-panel', '.feat-reveal'];
const SETUP_STAGE_DRAWING = '[data-prerender] [data-setup-stage] svg[data-cell]';
export const PRERENDER_STYLE = [
  `@media ${STORY_QUERY}{[data-prerender] [data-prerender-stacked]{display:none}}`,
  `@media ${NOT_STORY_QUERY}{[data-prerender] [data-prerender-story]{display:none}}`,
  `${ENTER_HIDDEN_SELECTORS.map((s) => `[data-prerender] ${s}`).join(',')}{opacity:0;animation:prerender-reveal 0s 3s forwards}`,
  `@media (prefers-reduced-motion: no-preference){${SETUP_STAGE_DRAWING}{opacity:0;animation:prerender-reveal 0s 3s forwards}}`,
  '@keyframes prerender-reveal{to{opacity:1}}',
].join('\n');
