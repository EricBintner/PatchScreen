/**
 * Dev-only empty-selector reporter. GSAP's own "target not found" warning never names the
 * selector (an empty array prints as nothing), so an action that queries a hook inside a layer
 * or variant this chapter does not render is invisible in the console. `reportingSelector`
 * wraps a `gsap.utils.selector` so a string selector that resolves to zero elements is reported
 * ONCE per selector per wrapper (= per timeline build) as
 * `[story] empty selector <chapterId> <selector>` — and still returns the empty array, so the
 * behaviour is unchanged. Not enabled → the raw selector comes straight back (production).
 * Pure: no DOM, no GSAP — `select` is injected.
 */
export function reportingSelector(select, chapterId, { enabled = false, warn = console.warn } = {}) {
  if (!enabled) return select;
  const seen = new Set();
  return (selector) => {
    const found = select(selector);
    if (typeof selector === 'string' && Array.isArray(found) && found.length === 0 && !seen.has(selector)) {
      seen.add(selector);
      warn('[story] empty selector', chapterId, selector);
    }
    return found;
  };
}
