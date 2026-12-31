/**
 * The chapter module — what the story engine takes. A chapter is one pinned timeline: a
 * storyboard of stops, the actors it poses, the copy it dwells on, and the stacked fallback.
 * The core (`useStory`, `Stage`, `StoryCopy`, `StackedChapter`) knows nothing about any
 * particular chapter; the landing is `./landing/chapter.js`.
 *
 * @typedef {Object} Pose
 * Pose keys the core understands (stage fractions — see stageEngine.js):
 * @property {number} [x]          from the stage centre, −0.5…0.5
 * @property {number} [y]
 * @property {number} [w]          fraction of the stage WIDTH the actor's native width occupies
 * @property {number} [hMax]       cap on the height as a fraction of the stage height (default 0.86)
 * @property {number} [opacity]    default 1
 * @property {string} [screen]     the `data-layer` shown (crossfades on change)
 * @property {{ to: string, at: { x: number, y: number }, w?: number }} [dock]
 *   satellites only: the host actor's name, the native point in the host where this actor's
 *   CENTRE sits, and its scale relative to the host's (default 1)
 * @property {[number, number]} [move]        window of the travel in which the actor moves
 * @property {number} [anticipate]            how far the move first follows the scroll (with `move`;
 *   default 0 — a `move` alone is a plain smootherstep on both axes; the landing's mark sets 0.9)
 * @property {number} [z]                     a per-stop `zIndex` set on the actor's element (gsap.set
 *   at rest; a zero-duration set on the travel in). Without one the actor is back at `auto`, i.e.
 *   DOM order — satellites above hosts. The close-sheet / template beats drop a satellite under its
 *   host for one stop with a `z` below the host's.
 * @property {number} [zAt]                   fraction of the travel at which `z` lands (default 0)
 * @property {[number, number]} [fade]        window override for this actor's opacity change
 * @property {[number, number]} [screenFade]  window override for this actor's screen crossfade
 *   (default: the stop's `windows.screen`, then the engine's) — two actors in one travel may
 *   crossfade at different times
 * A satellite docked to the same host at both ends of a travel rides the host's `move` /
 * `anticipate` unless it sets its own (the dock is only a FLIP when both share the window + ease).
 * Anything else is chapter-defined and read by `chapter.actions`.
 *
 * @typedef {Object} Stop
 * @property {string} id
 * @property {string} [flag]                  a build-time feature flag (`'VITE_FEATURE_AI_DRAFTER'`):
 *   the stop — and its panel, which carries the same `flag` — exists only while
 *   `import.meta.env[flag] === '1'`. The CORE does not filter: a chapter module filters its own
 *   `stops` and `panels` at build time with `import.meta.env`, and `storyboardLint(chapter, env)`
 *   fails a flagged stop or panel that is present while its flag is not `'1'` in `env`.
 * @property {number} [dwell]                 viewport heights (default 0.6)
 * @property {number} [travel]                viewport heights, into this stop (default 1.0)
 * @property {number} [enter]                 FIRST stop only: viewport heights of entrance before
 *   its dwell; `chapter.entrance` plays there and the stop's poses are the state after it
 * @property {{ x: number, y: number }} [dir] travel direction into the stop
 * @property {string} copy                    a slot name in `chapter.slots` (or a `frame` copy entry)
 * @property {'scroll'} [copyExit]            the copy leaves at true scroll speed (the landing's hero)
 * @property {Object<string, [number, number]>} [windows] per-stop overrides of the engine's WINDOWS
 * @property {Object<string, Pose>} actors
 *
 * @typedef {Object} Actor
 * @property {string} name
 * @property {{ w: number, h: number }} native  laid out once at this size, transformed only
 * @property {() => import('react').ReactNode} render
 * @property {boolean} [satellite]   docks into a host; rendered after hosts in DOM order
 * @property {string[]} [layers]     the `data-layer` names the render declares (for `screen`)
 * @property {string} [className]    extra classes on the actor wrapper
 *
 * @typedef {Object} CopyEntry
 * @property {import('react').ReactNode} [title]
 * @property {import('react').ReactNode} [body]
 * @property {() => import('react').ReactNode} [render]
 *   replaces the title/body markup inside the slot's `data-copy` element
 * @property {(stop: Stop) => import('react').ReactNode} [frame]
 *   renders the WHOLE positioned frame, `data-copy={stop.id}` element included — for a layout a
 *   slot cannot express (the landing's hero column). The stop's slot name is then not looked up.
 *
 * @typedef {Object} Slot
 * @property {string} at      Tailwind classes positioning the wrapper
 * @property {string} align   the inner column's `items-*` — must agree with the slot's text alignment
 *
 * @typedef {Object} Panel     one static end-state render per stop (the stacked fallback)
 * @property {string} id
 * @property {string} [flag]   the same flag as its stop (see Stop.flag)
 * @property {import('react').ReactNode} [title]
 * @property {import('react').ReactNode} [body]
 * @property {() => import('react').ReactNode} render
 *
 * @typedef {Object} Chapter
 * @property {string} id
 * @property {string} [label]                 the pinned section's aria-label (default: id)
 * @property {Stop[]} stops
 * @property {Actor[]} actors
 * @property {(props: { stopId: string, stage: { width: number, height: number }, orientation: false | 'portrait' | 'phone' }) => import('react').ReactNode} [Backdrop]
 *   one component held on the pinned stage behind the copy for the whole chapter, re-rendered
 *   once per stop (the landing's WebGL scene). A chapter with a backdrop may declare no actors.
 * @property {Object<string, CopyEntry>} copy  keyed by stop id
 * @property {Object<string, Slot | string>} [slots]  default: DEFAULT_SLOTS (left / center / closing)
 * @property {(ctx: object) => ((name: string, pose: Pose, stopIndex: number) => Pose)} [posed]
 *   called once per build with `{ q, root, stage }`; returns a per-pose mapper (the landing
 *   measures its hero column here)
 * @property {(ctx: object) => void} [rest]    chapter-specific gsap.set at the first stop, with
 *   `{ q, root, stage, blurCapable, stops, px }` — here `px` is FLAT: the first stop's resolved
 *   poses keyed by actor name (`px.mac.x`), as `resolvePoses` returns them
 * @property {(ctx: object) => void} [entrance] the stop-0 entrance, built over the leading `enter`
 *   segment with `{ tl, seg, B, q, win, stage, blurCapable, stops, px: { to } }`; use fromTo with
 *   immediateRender so progress 0 shows the state BEFORE it (the rest poses are the state after)
 * @property {Array<(ctx: object) => void>} [actions]  each called once per travel segment with
 *   `{ tl, seg, A, B, q, win, stage, blurCapable, stops, px: { from, to } }` — here `px` has TWO
 *   maps, the resolved poses of the stop the travel leaves and of the one it arrives at
 *   (`px.to.row.x`), so an action can tween its own nodes to the same px the core moves the actors to
 * @property {Panel[]} panels
 * @property {() => import('react').ReactNode} [stackedHead]
 * @property {() => import('react').ReactNode} [stackedTail]
 */

// The positioned wrapper is Tailwind's; the inner data-copy element is GSAP's. Never both on one node.
// The inner column must align its children the way its slot aligns text, or a max-width line
// (the hero subhead) sits at the column's left edge under a centred heading.
// The header's content edge — `max-w-7xl mx-auto px-6` (80 rem, 1.5 rem) — measured from the
// story field's own edge, so a copy column's edge lands on the wordmark's at every width (the
// field is min(viewport, 1440) centred; the header's content box min(viewport, 1280) centred).
// In CSS as `.story-gutter-l` / `.story-gutter-r` (index.css, via `cqw` — the field is a size
// container); in px for the tests via `gutterPx(fieldWidth)`. DEFAULT_SLOTS keep `left-[5%]`;
// a chapter that wants the header's gutter uses GUTTER. (The landing declares its own slot,
// `.landing-copy` in index.css.)
export const HEADER_CONTENT_W = 1280;
export const HEADER_GUTTER_PX = 24;
// The copy never sits left of the word "Applivation": the mark (28 px) + its gap (8) inside the
// padding (24) = 60 px (founder, 2026-10-14; `.story-gutter-*` in index.css is the same rule).
export const WORDMARK_TEXT_PX = 60;
export const gutterPx = (fieldWidth) => Math.max(Math.max((fieldWidth - HEADER_CONTENT_W) / 2, 0) + HEADER_GUTTER_PX, WORDMARK_TEXT_PX);
export const GUTTER = { left: 'story-gutter-l', right: 'story-gutter-r' };

export const DEFAULT_SLOTS = {
  left: { at: 'left-[5%] top-1/2 -translate-y-1/2 w-[30%] max-w-[26rem] text-left items-start', align: 'items-start' },
  center: { at: 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-3xl px-6 text-center items-center', align: 'items-center' },
  // The closing dwell: a centred block in the left 46% of the stage, the device stack to its right.
  closing: { at: 'left-0 top-1/2 -translate-y-1/2 w-[46%] px-6 text-center items-center', align: 'items-center' },
  // Portrait (tablet spec 2026-10-14, D2): on the header gutter (the word "Applivation" at these
  // widths), up to 36 rem wide, centred on the copy line the stack template computes — useStory
  // sets the wrapper's inline `top` (PORTRAIT_STACK in stageEngine.js). A stop opts in with
  // `portrait: { copy: 'top', … }`.
  top: { at: 'story-gutter-l story-gutter-r -translate-y-1/2 max-w-[36rem] text-left items-start', align: 'items-start' },
  // Its centred twin (the landing's closing pricing block in portrait): the `center` slot's
  // column on the template's copy line.
  topCenter: { at: 'left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-3xl px-6 text-center items-center', align: 'items-center' },
};

const noop = () => {};

/** The heading tag for stop titles and panel titles: `'h2'` (default, the landing) or `'h3'`. */
export function headingTag(level) {
  return level === 'h3' || level === 3 ? 'h3' : 'h2';
}

/** Fills a chapter's defaults; a slot given as a bare class string aligns start. */
export function defineChapter(c) {
  if (!c || typeof c.id !== 'string') throw new Error('defineChapter: a chapter needs a string id');
  const slots = {};
  for (const [name, slot] of Object.entries(c.slots ?? DEFAULT_SLOTS)) {
    slots[name] = typeof slot === 'string' ? { at: slot, align: 'items-start' } : slot;
  }
  return {
    label: c.id,
    copy: {},
    actions: [],
    panels: [],
    rest: noop,
    ...c,
    slots,
  };
}
