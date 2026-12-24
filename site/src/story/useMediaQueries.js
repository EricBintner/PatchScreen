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
 * The pinned story needs motion; reduced motion gets the stacked page. The width floor is 0
 * (the phone story, 2026-10-14 — founder: "a mobile version of the desktop animations"): phones
 * get the same pinned story on the portrait stack template with phone-sized poses (the `phone`
 * tier, stageEngine PHONE_MAX_W). It was 744 (tablet spec D5) and 768 before that. A page may
 * pass its own floor.
 */
export const STORY_MIN_WIDTH = 0;
export const storyQuery = (minWidth = STORY_MIN_WIDTH) => `(min-width: ${minWidth}px) and (prefers-reduced-motion: no-preference)`;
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
