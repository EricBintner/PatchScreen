/**
 * Stage engine — turns the storyboard into timeline bookkeeping. Pure, no DOM.
 *
 * Weights are viewport heights of scroll. Poses are stage fractions:
 *   x, y   from the stage centre, −0.5…0.5
 *   w      the fraction of stage WIDTH the actor's native width occupies
 *   hMax   cap on the actor's height as a fraction of stage height (default 0.86)
 * Windows are [a, b] fractions of a travel, 0 = leaving the previous stop, 1 = arrived.
 */
export const DEFAULT_DWELL = 0.6;
export const DEFAULT_TRAVEL = 1.0;
export const DEFAULT_H_MAX = 0.86;
export const COPY_TRAVEL = 0.35; // fraction of the stage a copy slot travels
// Portrait (tablet spec 2026-10-14, D4): the copy sits above the devices, so it travels about its
// own height — 8 % of the field — and never crosses the device region. Fades are unchanged.
export const COPY_TRAVEL_PORTRAIT = 0.08;

/**
 * The stage field's width cap (Story.jsx centres the field at this width): poses are fractions
 * of the field, so a wide display gets the 1440 composition, not a stretched one. It lives here
 * because the orientation rule below depends on it.
 */
export const STAGE_MAX_W = 1440;

/**
 * A portrait-SHAPED stage: a field taller than it is wide that is NOT width-capped (a portrait
 * tablet, a phone, a narrow upright window). A field at the cap is a desktop however tall the
 * display is — on a large monitor the field is 1440 wide and fills the viewport's height, so a
 * 1440×1536 field is taller than wide yet must lay out as the desktop (founder, 2026-10-14:
 * "larger desktop sizes should be the same as regular desktop sizes"; the portrait template is
 * for smaller, portrait-shaped layouts).
 */
export function isPortrait(stage) {
  return stage.height > stage.width && stage.width < STAGE_MAX_W;
}

/** Below this field width a portrait stage is a PHONE (the phone story, spec 2026-10-14 phone-story). */
export const PHONE_MAX_W = 744;

/**
 * The orientation a stage lays out in: `false` (landscape — the desktop composition, untouched),
 * `'portrait'` (a tablet held upright) or `'phone'` (a portrait field under PHONE_MAX_W). A
 * truthy value is a portrait field; `'phone'` adds the phone tier on top.
 */
export function orientationOf(stage) {
  if (!isPortrait(stage)) return false;
  return stage.width < PHONE_MAX_W ? 'phone' : 'portrait';
}

/**
 * The poses a stop resolves with for an orientation (tablet spec 2026-10-14 D3; phone story
 * 2026-10-14). In portrait a stop's `portrait.actors` overrides are merged over its landscape
 * poses PER ACTOR (x, y, w, hMax may change; screen, dock, move, fade, z and the rest carry
 * over); on a phone its `phone.actors` overrides merge on top of THAT (a phone is a narrower
 * portrait: the same composition, re-sized). Landscape returns `stop.actors` itself — the
 * desktop composition is untouched by construction — and a stop with no block for a tier keeps
 * the tier below it.
 */
export function stopActors(stop, orientation) {
  if (!orientation) return stop.actors;
  const tiers = [stop.portrait?.actors];
  if (orientation === 'phone') tiers.push(stop.phone?.actors);
  const overs = tiers.filter(Boolean);
  if (overs.length === 0) return stop.actors;
  const out = {};
  for (const [name, pose] of Object.entries(stop.actors)) {
    let merged = pose;
    for (const over of overs) if (over[name]) merged = { ...merged, ...over[name] };
    out[name] = merged;
  }
  return out;
}

/** The copy slot a stop uses for an orientation: the phone's, else the portrait's, else `copy`. */
export function copySlot(stop, orientation) {
  if (!orientation) return stop.copy;
  return (orientation === 'phone' && stop.phone?.copy) || stop.portrait?.copy || stop.copy;
}

/**
 * The portrait template (tablet spec 2026-10-14 §4, founder 2026-10-14: "the whole thing should
 * be centered more … make that part of the page template"): the copy block — the tallest of the
 * chapter's copy blocks as rendered, which useStory measures (`copy` px is the fallback the
 * tests use) — a fixed `gap`, and the chapter's tallest host, laid out as ONE stack and centred
 * in the field (never nearer than `margin` to its edges). The copy's centre and the device
 * region come out of that; every host of every stop centres in the region, so a shorter
 * composition (the Devices three-across) sits on the same lines as the tall lone phone before
 * it. Chapters declare only x and w in portrait; y is this template's (`dy` nudges it, for a
 * parked actor that rises).
 */
export const PORTRAIT_STACK = { copy: 184, gap: 48, margin: 16 };

/** Px height of a host at its (portrait) pose on a stage. */
function hostHeight(pose, native, stage) {
  return native.h * poseToPx(pose, native, stage).scale;
}

/**
 * The chapter's portrait layout on a stage: `{ top, copyCentre, regionTop, regionH }` in px from
 * the field's top. `regionH` is the tallest VISIBLE host over the portrait poses of the stops
 * that declare a `portrait` block (a stop without one keeps its landscape composition and takes
 * no part — the landing's hero); `copyH` is the tallest copy block as rendered (default: the
 * fallback allowance).
 */
export function portraitLayout(chapter, stage, S = PORTRAIT_STACK, copyH = S.copy, orientation = orientationOf(stage)) {
  const byName = new Map(chapter.actors.map((a) => [a.name, a]));
  let regionH = 0;
  for (const stop of chapter.stops) {
    if (!stop.portrait || (stop.portrait.own && chapter.stops.length > 1)) continue;
    for (const [name, pose] of Object.entries(stopActors(stop, orientation || 'portrait'))) {
      const actor = byName.get(name);
      if (!actor || actor.satellite || pose.opacity === 0) continue;
      regionH = Math.max(regionH, hostHeight(pose, actor.native, stage));
    }
  }
  const stackH = copyH + S.gap + regionH;
  const top = Math.max(S.margin, (stage.height - stackH) / 2);
  return { top, copyCentre: top + copyH / 2, regionTop: top + copyH + S.gap, regionH, copyH };
}

/**
 * The layout a stop lays out on: the chapter's shared stack, or — for a stop whose block says
 * `own: true` — a stack of its own (its copy, the gap, its own tallest visible host, centred by
 * itself). The landing's closing is one: a tall pricing block over a small device pair, reached
 * by a travel that moves everything anyway, so it need not share the middle stops' lines (and
 * must not drive their copy line up).
 */
export function portraitStopLayout(stop, chapter, stage, S = PORTRAIT_STACK, copyH = S.copy, orientation = orientationOf(stage)) {
  if (stop.portrait?.own) return portraitLayout({ ...chapter, stops: [stop] }, stage, S, copyH, orientation);
  return portraitLayout(chapter, stage, S, copyH, orientation);
}

/**
 * A stop's actors for a portrait stage, with every host's `y` set by the template (its centre on
 * the region's centre, plus the pose's own `dy`); satellites keep their docks. In landscape this
 * is `stop.actors` itself.
 */
export function portraitStopActors(stop, chapter, stage, layout = portraitStopLayout(stop, chapter, stage), orientation = orientationOf(stage)) {
  const merged = stopActors(stop, orientation || 'portrait');
  if (merged === stop.actors && !stop.portrait) return stop.actors;
  const byName = new Map(chapter.actors.map((a) => [a.name, a]));
  const centre = layout.regionTop + layout.regionH / 2;
  const out = {};
  for (const [name, pose] of Object.entries(merged)) {
    const actor = byName.get(name);
    if (!actor || actor.satellite) { out[name] = pose; continue; }
    // `centre: true` seats a host at the FIELD's centre instead of the device region's — the
    // landing's mark (founder, 2026-10-15: on a phone the mark alone, mid hand-off, sat 99 px
    // low because it was landing where the devices then rise; it now settles at the true centre
    // and the devices rise a little below it — a dissolve, not a move, so nothing jumps).
    const y = (pose.centre ? 0 : (centre - stage.height / 2) / stage.height) + (pose.dy ?? 0);
    out[name] = { ...pose, y };
  }
  return out;
}

/**
 * Where a stop's copy centres when it is fitted to the space above the stop's OWN devices
 * (`copyFit: 'above'` — the features page, founder 2026-10-15): the midpoint between the field's
 * top and the top edge of the stop's tallest visible host, so the copy has the same air above it
 * as below it. The shared stack template places the copy on one line for the chapter's tallest
 * host, which leaves a stop with short devices (Devices · sync: the pair) a gap beneath its copy
 * and a stop with a tall one (the lone phone) almost no air above. The devices keep the template's
 * positions; only the copy moves. A stop with no visible host keeps the layout's own line.
 */
export function portraitCopyCentre(stop, chapter, stage, layout, orientation = orientationOf(stage)) {
  const byName = new Map(chapter.actors.map((a) => [a.name, a]));
  const posed = portraitStopActors(stop, chapter, stage, layout, orientation);
  let devicesTop = Infinity;
  for (const [name, pose] of Object.entries(posed)) {
    const actor = byName.get(name);
    if (!actor || actor.satellite || pose.opacity === 0) continue;
    const h = hostHeight(pose, actor.native, stage);
    const centre = stage.height / 2 + (pose.y ?? 0) * stage.height;
    devicesTop = Math.min(devicesTop, centre - h / 2);
  }
  if (!Number.isFinite(devicesTop)) return layout.copyCentre;
  return devicesTop / 2;
}

// Each micro-action is SHORT and decisive inside its travel: the travel length sets the pacing,
// the window sets the snap. A window that spans half a travel reads as a gentle drift.
export const WINDOWS = {
  fadeIn: [0.55, 0.85],
  fadeOut: [0.05, 0.35],
  screen: [0.08, 0.28],
  sheetIn: [0.6, 0.78],
  sheetOut: [0.5, 0.64],
  press: [0.02, 0.08],
  fill: [0.12, 0.42],
  copyOut: [0, 0.28],
  copyIn: [0.68, 0.92],
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Smootherstep: zero velocity and acceleration at both ends. */
export function easeMove(x) {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Anticipation ease for a move whose target lies in the direction OPPOSITE to the page's
 * scroll: the subject first goes with the scroll (negative progress — it "starts to scroll
 * away"), then arcs back past its start to the target and settles with zero velocity.
 * smootherstep carries the settle; a sine bump scaled by `k` carries the anticipation. Both
 * terms have zero slope at t = 1, so the arrival is clean; at t = 0 the bump's slope is k·π,
 * which is what makes the first frames read as scrolling.
 */
export function easeAnticipate(x, k = 0.35) {
  const t = clamp01(x);
  return easeMove(t) - k * Math.sin(Math.PI * t) * (1 - t);
}

/**
 * Alternating dwell / travel segments with normalised s0/s1. When the first stop carries `enter`
 * (a weight), a leading `enter` segment precedes its dwell: the chapter's `entrance` plays there,
 * so the stop-0 poses are the state AFTER it and the first dwell stays still.
 */
export function buildTimeline(stops) {
  const segments = [];
  let acc = 0;
  stops.forEach((stop, i) => {
    if (i === 0 && stop.enter > 0) {
      segments.push({ kind: 'enter', to: 0, start: 0, end: stop.enter });
      acc += stop.enter;
    }
    if (i > 0) {
      const w = stop.travel ?? DEFAULT_TRAVEL;
      segments.push({ kind: 'travel', from: i - 1, to: i, start: acc, end: acc + w, dir: stop.dir ?? { x: 0, y: 1 } });
      acc += w;
    }
    const d = stop.dwell ?? DEFAULT_DWELL;
    segments.push({ kind: 'dwell', stop: i, start: acc, end: acc + d });
    acc += d;
  });
  for (const g of segments) {
    g.s0 = g.start / acc;
    g.s1 = g.end / acc;
  }
  return { segments, totalWeight: acc, stops };
}

function findSegment(s, timeline) {
  for (const seg of timeline.segments) if (s <= seg.s1) return seg;
  return timeline.segments[timeline.segments.length - 1];
}

/** Normalised scroll at the middle of a stop's dwell. */
export function stopCenterS(index, timeline) {
  const seg = timeline.segments.find((g) => g.kind === 'dwell' && g.stop === index);
  return seg ? (seg.s0 + seg.s1) / 2 : 0;
}

/** The stop a normalised scroll position belongs to (a travel resolves to its nearer end; an entrance to stop 0). */
export function stopAt(sRaw, timeline) {
  const s = clamp01(sRaw);
  const seg = findSegment(s, timeline);
  if (seg.kind === 'dwell') return seg.stop;
  if (seg.kind === 'enter') return seg.to;
  const t = (s - seg.s0) / Math.max(1e-9, seg.s1 - seg.s0);
  return t < 0.5 ? seg.from : seg.to;
}

/** A pose in stage fractions → px offset of the actor's centre + uniform scale. */
export function poseToPx(pose, native, stage) {
  const hMax = pose.hMax ?? DEFAULT_H_MAX;
  const byWidth = (pose.w * stage.width) / native.w;
  const byHeight = (hMax * stage.height) / native.h;
  return { x: pose.x * stage.width, y: pose.y * stage.height, scale: Math.min(byWidth, byHeight) };
}

/** Where copy goes while travelling: out = opposite to travel, in = from the direction of travel. */
export function copyEndpoints(dir, stage, D = COPY_TRAVEL) {
  const dx = dir.x * D * stage.width;
  const dy = dir.y * D * stage.height;
  // `0 - v`, not `-v`: a zero axis must stay +0 (a −0 reads as a value to some consumers).
  return { out: { x: 0 - dx, y: 0 - dy }, in: { x: dx, y: dy } };
}

/** Appearing actors fade over the second half, disappearing ones over the first; a pose may override. */
export function fadeWindow(fromOpacity, toOpacity, override) {
  if (override) return override;
  return toOpacity > fromOpacity ? WINDOWS.fadeIn : WINDOWS.fadeOut;
}

/**
 * The move window + anticipation an actor travels with. A satellite docked to the SAME host at
 * both ends of a travel rides its host's `move` / `anticipate` unless its own pose says otherwise
 * — the dock is only a FLIP for free when both tween over the same window with the same ease.
 * Anticipation defaults to 0: a `move` with no `anticipate` is a plain smootherstep on both axes
 * (the landing's mark sets 0.9 explicitly). Without a `move` there is no anticipation to speak of.
 */
export function travelMotion(from, to, B) {
  const hostName = to?.dock?.to;
  const host = hostName && from?.dock?.to === hostName ? B.actors?.[hostName] : undefined;
  const move = to?.move ?? host?.move;
  return { move, anticipate: move ? (to?.anticipate ?? host?.anticipate ?? 0) : undefined };
}

/**
 * The z-order change an actor makes on the travel into a pose, or null when none. A pose's `z`
 * is a per-stop `zIndex` the core sets on the actor's element; a pose without one is back at
 * `auto` (DOM order — hosts in declared order, satellites after them). The change is a set, not
 * a tween: it lands at `zAt` (a fraction of the travel, default 0 = as the travel starts).
 */
export function zIndexChange(from, to) {
  const z0 = from?.z;
  const z1 = to?.z;
  if (z0 === z1) return null;
  return { zIndex: z1 ?? 'auto', zAt: to?.zAt ?? 0 };
}

/** A [a, b] window of a travel segment → absolute timeline time + duration. */
export function windowTimes(seg, [a, b]) {
  const w = seg.end - seg.start;
  return { at: seg.start + a * w, duration: Math.max(1e-4, (b - a) * w) };
}

/**
 * Every actor's px for one stop. Hosts (non-satellites) resolve through poseToPx; a satellite
 * whose pose docks (`dock: { to, at, w? }`) sits at the host's centre + (at − hostNative/2) ·
 * hostScale, at hostScale · (w ?? 1) — so a dock-to-dock travel is a FLIP for free when the
 * caller tweens x / y / scale. A satellite without a dock resolves like any actor. Actors the
 * stop does not pose are left out.
 */
export function resolvePoses(stop, stage, actors) {
  const byName = new Map(actors.map((a) => [a.name, a]));
  const out = {};
  const px = (name, pose) => {
    const actor = byName.get(name);
    if (!actor) throw new Error(`resolvePoses: stop "${stop.id}" poses an undeclared actor "${name}"`);
    const p = poseToPx(pose, actor.native, stage);
    return { x: p.x, y: p.y, scale: p.scale, opacity: pose.opacity ?? 1 };
  };
  for (const [name, pose] of Object.entries(stop.actors)) {
    if (!byName.get(name)?.satellite) out[name] = px(name, pose);
  }
  for (const [name, pose] of Object.entries(stop.actors)) {
    const actor = byName.get(name);
    if (!actor?.satellite) continue;
    if (!pose.dock) { out[name] = px(name, pose); continue; }
    const host = byName.get(pose.dock.to);
    const hostPx = out[pose.dock.to];
    if (!host || host.satellite || !hostPx) {
      throw new Error(`resolvePoses: stop "${stop.id}" docks "${name}" to "${pose.dock.to}", which is not a host actor posed in this stop`);
    }
    const s = hostPx.scale;
    out[name] = {
      x: hostPx.x + (pose.dock.at.x - host.native.w / 2) * s,
      y: hostPx.y + (pose.dock.at.y - host.native.h / 2) * s,
      scale: s * (pose.dock.w ?? 1),
      opacity: pose.opacity ?? 1,
    };
  }
  return out;
}
