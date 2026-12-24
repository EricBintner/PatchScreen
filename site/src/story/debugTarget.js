// Pure: the debug-param parser, kept DOM-free so the tests cover it without GSAP.

/**
 * Debug params pin the page: `?stop=<chapterId>.<stopId>` at that dwell's centre (a stop index
 * works too), `?s=<chapterId>:<0–1>` at that progress. The bare forms — `?stop=review`,
 * `?s=0.42` — target the chapter at index 0 (the landing).
 */
export function parseDebugTarget(params, chapter, index) {
  const forChapter = (raw, sep) => {
    const i = raw.indexOf(sep);
    if (i < 0) return index === 0 ? raw : null;
    return raw.slice(0, i).toLowerCase() === chapter.id.toLowerCase() ? raw.slice(i + 1) : null;
  };
  if (params.has('s')) {
    const v = forChapter(params.get('s'), ':');
    if (v === null) return null;
    return { s: Math.max(0, Math.min(1, parseFloat(v) || 0)) };
  }
  if (params.has('stop')) {
    const v = forChapter(params.get('stop'), '.');
    if (v === null) return null;
    const key = v.toLowerCase();
    const idx = chapter.stops.findIndex((stop, i) => stop.id === key || String(i) === key);
    return idx >= 0 ? { stop: idx } : null;
  }
  return null;
}
