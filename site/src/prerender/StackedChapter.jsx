import { StackedChapter as Stacked } from '../story/StackedChapter';

/**
 * The prerender build's `StackedChapter` — `scripts/prerender.mjs` swaps it in for
 * `src/story/StackedChapter.jsx` in the SSR bundle ONLY; the client bundle and the dev server
 * never see it.
 *
 * `Landing` and the features page pick `<Story>` (pinned) or `<StackedChapter>` from
 * `matchMedia(STORY_QUERY)`, which Node does not have, so a server render always takes the
 * stacked branch. The first HTML must not paint stacked content on a story-mode viewport, so this
 * renders BOTH states and lets CSS pick at paint time (the media-gated rules in
 * `entry-server.jsx`):
 *
 *   - `[data-prerender-story]` — a blank section the exact height of `<Story>`'s
 *     (`h-[100svh]`), shown only where STORY_QUERY matches. The real stage is deliberately
 *     invisible until GSAP poses it (`[data-story-stage]` in index.css), so on a story viewport
 *     there is nothing of the chapter to paint early; the placeholder just holds the stage's
 *     space so the footer does not jump when React mounts the stage.
 *   - `[data-prerender-stacked]` — the real stacked chapter, shown everywhere else; its
 *     `.stacked-panel`s start hidden exactly as the chapter's own enter tween will hide them.
 *
 * The panels' mockups (`panel.render()`) are left out: they sit inside each panel's fixed 4:3
 * box, so the page keeps its full height without them, and they are hidden until the enter
 * tween anyway — on the features page they were 180 kB of markup the browser would parse and
 * never paint. The stacked head (the landing's hero) and tail (the pricing block) render whole.
 *
 * React's `createRoot` replaces all of this on its first commit, so nothing here outlives JS.
 */
const nothing = () => null;

export function StackedChapter({ chapter, ...props }) {
  const lean = { ...chapter, panels: chapter.panels.map((p) => ({ ...p, render: nothing })) };
  return (
    <>
      <div data-prerender-story="" aria-hidden="true" className="relative h-[100svh] overflow-hidden bg-canvas" />
      <div data-prerender-stacked=""><Stacked chapter={lean} {...props} /></div>
    </>
  );
}
