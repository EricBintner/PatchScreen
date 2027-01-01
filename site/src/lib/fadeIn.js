/** The longest one frame may count for, in ms: about two frames at 60 Hz. */
const MAX_STEP_MS = 34;

/**
 * Fades an element in from nothing, frame by frame, and returns a function that stops it.
 *
 * It counts frames rather than the clock: a frame that arrives late moves the fade on by one
 * ordinary frame, not by however long the browser was held up. The first WebGL frame can hold
 * it for most of a second, and a fade timed by the clock (a CSS transition, or a GSAP tween
 * here, where useSmoothScroll turns lag smoothing off) comes back from that already finished,
 * so the picture cuts in. Being a plain inline style, it also survives the element being lifted
 * out of the document and put back, which cancels a CSS transition and which ScrollTrigger does
 * to a pinned stage each time it measures it.
 */
export function fadeIn(element, durationMs) {
  if (typeof requestAnimationFrame !== 'function') {
    element.style.opacity = '';
    return () => {};
  }

  let progress = 0;
  let last = null;
  let frameId = 0;
  element.style.opacity = '0';

  const step = (now) => {
    if (last !== null) progress += Math.min(now - last, MAX_STEP_MS) / durationMs;
    last = now;
    if (progress >= 1) {
      frameId = 0;
      element.style.opacity = '';
      return;
    }
    element.style.opacity = String(progress);
    frameId = requestAnimationFrame(step);
  };
  frameId = requestAnimationFrame(step);

  return () => {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
  };
}
