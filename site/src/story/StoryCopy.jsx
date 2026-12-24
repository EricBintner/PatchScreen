import { createElement } from 'react';
import { headingTag } from './chapter';
import { copySlot } from './stageEngine';

function StopCopy({ entry, headingLevel }) {
  const level = entry.level ?? headingLevel;
  const titleClass = entry.className ?? 'text-3xl lg:text-4xl font-semibold tracking-display leading-[1.1] text-ink text-balance';
  return (
    <>
      {entry.eyebrow && <p className="eyebrow mb-3">{entry.eyebrow}</p>}
      {createElement(headingTag(level), { className: titleClass }, entry.title)}
      {entry.body && <p className="text-lg lg:text-xl text-ink-secondary text-pretty">{entry.body}</p>}
    </>
  );
}

/**
 * One copy block per stop, from `chapter.copy` (keyed by stop id) in `chapter.slots`. An entry
 * with a `frame` renders its own positioned wrapper and `data-copy` element (the landing's hero
 * column); a `render` replaces the title/body markup inside the slot; otherwise title + body.
 * `headingLevel` picks the title tag: `h2` (default — the landing) or `h3` (a chapter under a
 * page band's own h2); a `render` / `frame` entry owns its own markup and is not affected.
 * `orientation` (`false` | `'portrait'` | `'phone'`, stageEngine `orientationOf`) picks each
 * stop's `phone.copy` / `portrait.copy` slot where it declares one (tablet spec 2026-10-14; the
 * phone story); the first render, before the field is measured, is landscape — the stage is
 * hidden until the first build lands (`data-story-ready`), so nothing flashes.
 */
export function StoryCopy({ chapter, headingLevel = 'h2', orientation = false }) {
  const { stops, copy, slots } = chapter;
  return (
    <>
      {stops.map((stop, i) => {
        const entry = copy[stop.id] ?? {};
        if (entry.frame) return <StoryFrame key={stop.id} render={entry.frame} stop={stop} />;
        const slot = slots[copySlot(stop, orientation)];
        return (
          <div key={stop.id} className={`absolute ${slot.at}`}>
            <div data-copy={stop.id} className={`story-copy flex flex-col gap-5 ${slot.align}`} aria-hidden={i === 0 ? 'false' : 'true'}>
              {entry.render ? entry.render() : <StopCopy entry={entry} headingLevel={headingLevel} />}
            </div>
          </div>
        );
      })}
    </>
  );
}

function StoryFrame({ render, stop }) {
  return render(stop);
}
