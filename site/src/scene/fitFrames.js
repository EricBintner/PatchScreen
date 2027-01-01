import { getSectionById } from './sections';

/**
 * Fitted frames: each scenario's `idea` drawing cropped to its own bounds, for a stage too narrow
 * for the shared 640×420 sheet (a phone). The crop scales the drawing up, and the labels are set
 * larger still so they stay readable at that width. The DAW's label keeps clear of the laptop
 * beside it, so it grows less.
 */
export const FIT_FRAMES = Object.freeze({
  'one-synth': { viewBox: '72 32 330 290', label: 10 },
  'two-synths': { viewBox: '46 12 530 282', label: 14 },
  'with-daw': { viewBox: '-4 12 612 282', label: 13, dawLabel: 12 },
});

/** Width over height of a scenario's fitted frame. An unknown scenario is the first one. */
export function fitAspect(sectionId) {
  const [, , w, h] = FIT_FRAMES[getSectionById(sectionId).id].viewBox.split(' ').map(Number);
  return w / h;
}
