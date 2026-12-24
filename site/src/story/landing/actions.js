import gsap from 'gsap';

/** Identity pose mapper (kept on the chapter interface for future per-build adjustments). */
export function posed() {
  return (_name, pose) => pose;
}

/** Initial knob angle at stop 0. */
export function rest({ q }) {
  const knob = q('[data-knob-a]');
  if (knob.length) gsap.set(knob, { rotate: -35 });
}

/**
 * Minimal placeholder choreography — rotates Knob A gently across the screen beat.
 * Replace/expand this in the dedicated animation pass.
 */
export function placeholderMotion({ tl, A, B, q, seg }) {
  const knob = q('[data-knob-a]');
  if (knob.length && A.id === 'hero' && B.id === 'screen') {
    const d = seg.end - seg.start;
    tl.to(knob, { rotate: 48, duration: d * 0.6 }, seg.start + d * 0.35);
  }
}
