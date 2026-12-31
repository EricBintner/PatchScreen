import { useRef } from 'react';
import { Stage } from './Stage';
import { StoryCopy } from './StoryCopy';
import { StoryBackdrop } from './StoryBackdrop';
import { useStory } from './useStory';
import { useElementSize } from './useElementSize';
import { useBlurCapable } from './useMediaQueries';
import { orientationOf, STAGE_MAX_W } from './stageEngine';

/**
 * One chapter's pinned stage. The field is the stage minus the fixed header, capped at
 * STAGE_MAX_W and centred: poses are fractions of the field, so a wide display gets the 1440
 * composition in the middle rather than a scaled-up one. `index` is the chapter's position on
 * the page (pins refresh in DOM order; the bare debug params target index 0). `headingLevel`
 * (`h2` default, or `h3`) is the stop titles' tag — see StoryCopy. `glow` picks the grounding
 * radial: the default is the hero's (60vw, blur 100 — it runs past the section's edges, which
 * `overflow-hidden` clips to a straight seam; one on the landing); `'contained'` sizes it to the
 * field — a 70%-of-height square, blur 80 — so it fades out inside the section and a page of
 * several pins ends each one softly. Both are gradients that draw the blur's falloff, never a
 * filter: WebKit re-ran a filter on every scroll frame (index.css .story-glow).
 */
const GLOW = {
  default: 'story-glow absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none',
  contained: 'story-glow-contained absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none',
};
export function Story({ chapter, id, index = 0, headingLevel = 'h2', glow = 'default', copyFit = 'line' }) {
  const scope = useRef(null);
  const fieldRef = useRef(null);
  const stage = useElementSize(fieldRef);
  const blurCapable = useBlurCapable();
  const stopListenerRef = useRef(null);
  const orientation = orientationOf(stage);
  useStory({ scope, chapter, stage, blurCapable, index, copyFit, stopListenerRef });

  return (
    <section id={id ?? chapter.id} ref={scope} data-stop={chapter.stops[0].id} data-story-stage aria-label={chapter.label} className="relative h-[100svh] overflow-hidden bg-canvas scroll-mt-[var(--header-h)]">
      <div ref={fieldRef} className="absolute inset-x-0 bottom-0 top-[var(--header-h)] mx-auto" style={{ maxWidth: STAGE_MAX_W, containerType: 'size' }}>
        {/* One grounding radial, as the hero has today. Static — never animated. */}
        <div className={GLOW[glow] ?? GLOW.default} />
        {chapter.Backdrop && (
          <StoryBackdrop chapter={chapter} stage={stage} orientation={orientation} listenerRef={stopListenerRef} />
        )}
        <Stage chapter={chapter} />
        <StoryCopy chapter={chapter} headingLevel={headingLevel} orientation={orientation} />
      </div>
    </section>
  );
}
