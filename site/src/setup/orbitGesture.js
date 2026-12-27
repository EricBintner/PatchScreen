/** How far a pressed pointer must travel before the press counts as a drag. */
export const DRAG_START_PX = 6;

/**
 * What a pressed pointer that has moved by (dx, dy) is doing:
 * 'wait' (not far enough to tell), 'scroll' (a touch panning the page), or 'orbit'.
 */
export function classifyDragStart({ dx, dy, pointerType }) {
  if (Math.hypot(dx, dy) < DRAG_START_PX) return 'wait';
  if (pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) return 'scroll';
  return 'orbit';
}
