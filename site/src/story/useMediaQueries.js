import { useEffect, useState } from 'react';

function useMediaQuery(query) {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && 'matchMedia' in window && window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !('matchMedia' in window)) return undefined;
    const mq = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/**
 * The pinned story needs motion and room: reduced motion and screens under 744px wide get the
 * stacked page. The landing's stage is a WebGL scene beside a column of copy, which a phone
 * cannot hold; a phone gets the same story as still drawings instead. A page may pass its own
 * width floor. The height floor catches a phone on its side: wide enough, but too short for the
 * pinned copy, whose buttons would sit below the fold with no way to scroll to them.
 */
export const STORY_MIN_WIDTH = 744;
export const STORY_MIN_HEIGHT = 480;
export const storyQuery = (minWidth = STORY_MIN_WIDTH) =>
  `(min-width: ${minWidth}px) and (min-height: ${STORY_MIN_HEIGHT}px) and (prefers-reduced-motion: no-preference)`;
export const STORY_QUERY = storyQuery();
export function useStoryMode(minWidth = STORY_MIN_WIDTH) {
  return useMediaQuery(storyQuery(minWidth)) ? 'story' : 'stacked';
}

/**
 * Blur is a pointer-class luxury: a filter layer re-rasterizes every scroll frame, which
 * desktop GPUs shrug off and phone/tablet GPUs visibly stutter. Hover + fine pointer is the
 * one hardware signal CSS exposes for "mouse-driven desktop".
 */
export const BLUR_QUERY = '(hover: hover) and (pointer: fine)';
export function useBlurCapable() {
  return useMediaQuery(BLUR_QUERY);
}
