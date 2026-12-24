import { describe, it, expect } from 'vitest';
import {
  easeMove, buildTimeline, stopCenterS, stopAt, poseToPx, copyEndpoints,
  fadeWindow, windowTimes, travelMotion, zIndexChange, easeAnticipate, WINDOWS, DEFAULT_H_MAX,
  isPortrait, stopActors, copySlot, COPY_TRAVEL, COPY_TRAVEL_PORTRAIT, portraitLayout, portraitStopLayout, portraitStopActors, PORTRAIT_STACK,
  orientationOf, PHONE_MAX_W, STAGE_MAX_W, portraitCopyCentre,
} from '../stageEngine';
import { STOPS, NATIVE } from '../landing/storyboard';

const stage = { width: 1000, height: 800 };

describe('easeMove (smootherstep)', () => {
  it('pins both ends and the midpoint', () => {
    expect(easeMove(0)).toBe(0);
    expect(easeMove(1)).toBe(1);
    expect(easeMove(0.5)).toBeCloseTo(0.5, 10);
  });
  it('clamps outside [0,1] and is monotonic inside', () => {
    expect(easeMove(-1)).toBe(0);
    expect(easeMove(2)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 100; i++) {
      const v = easeMove(i / 100);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('buildTimeline', () => {
  const stops = [
    { id: 'a', dwell: 0.5 },
    { id: 'b', travel: 1, dwell: 0.5, dir: { x: 1, y: 0 } },
    { id: 'c', travel: 2, dwell: 1 },
  ];
  const tl = buildTimeline(stops);

  it('alternates dwell / travel and sums the weights', () => {
    expect(tl.segments.map((g) => g.kind)).toEqual(['dwell', 'travel', 'dwell', 'travel', 'dwell']);
    expect(tl.totalWeight).toBe(5);
  });
  it('is contiguous and normalised to [0,1]', () => {
    expect(tl.segments[0].s0).toBe(0);
    expect(tl.segments.at(-1).s1).toBe(1);
    for (let i = 1; i < tl.segments.length; i++) {
      expect(tl.segments[i].start).toBe(tl.segments[i - 1].end);
      expect(tl.segments[i].s0).toBeCloseTo(tl.segments[i - 1].s1, 12);
    }
  });
  it('carries the travel direction, defaulting to scroll-down', () => {
    expect(tl.segments[1].dir).toEqual({ x: 1, y: 0 });
    expect(tl.segments[3].dir).toEqual({ x: 0, y: 1 });
  });
  it('applies default dwell/travel when omitted', () => {
    const d = buildTimeline([{ id: 'x' }, { id: 'y' }]);
    expect(d.totalWeight).toBe(0.6 + 1.0 + 0.6);
  });
  it('a first stop with `enter` gets a leading enter segment before its dwell; later stops do not', () => {
    const e = buildTimeline([{ id: 'a', enter: 0.5, dwell: 0.5 }, { id: 'b', travel: 1, dwell: 0.5, enter: 9 }]);
    expect(e.segments.map((g) => g.kind)).toEqual(['enter', 'dwell', 'travel', 'dwell']);
    expect(e.segments[0]).toMatchObject({ kind: 'enter', to: 0, start: 0, end: 0.5, s0: 0 });
    expect(e.segments[1]).toMatchObject({ kind: 'dwell', stop: 0, start: 0.5, end: 1 });
    expect(e.totalWeight).toBe(2.5);
    expect(e.segments.at(-1).s1).toBe(1);
    // Without `enter` nothing changes (the landing's segments, totalWeight and s0/s1 are untouched).
    expect(buildTimeline([{ id: 'a', dwell: 0.5 }]).segments.map((g) => g.kind)).toEqual(['dwell']);
    expect(buildTimeline([{ id: 'a', enter: 0, dwell: 0.5 }]).segments.map((g) => g.kind)).toEqual(['dwell']);
  });
});

describe('stopCenterS / stopAt', () => {
  const tl = buildTimeline([{ id: 'a', dwell: 1 }, { id: 'b', travel: 1, dwell: 1 }]);
  it('finds the middle of a dwell', () => {
    expect(stopCenterS(0, tl)).toBeCloseTo(0.5 / 3);
    expect(stopCenterS(1, tl)).toBeCloseTo(2.5 / 3);
  });
  it('resolves a travel to its nearer stop', () => {
    expect(stopAt(0.1, tl)).toBe(0);
    expect(stopAt(1.4 / 3, tl)).toBe(0); // first half of the travel
    expect(stopAt(1.6 / 3, tl)).toBe(1); // second half
    expect(stopAt(0.95, tl)).toBe(1);
    expect(stopAt(2, tl)).toBe(1);
  });
  it('an enter segment belongs to stop 0 throughout, and stopCenterS still finds the rest frame', () => {
    const e = buildTimeline([{ id: 'a', enter: 1, dwell: 1 }, { id: 'b', travel: 1, dwell: 1 }]);
    expect(stopAt(0, e)).toBe(0);
    expect(stopAt(0.2, e)).toBe(0); // mid-entrance (the whole entrance, not its nearer end)
    expect(stopAt(0.3, e)).toBe(0);
    expect(stopAt(0.9, e)).toBe(1);
    expect(stopCenterS(0, e)).toBeCloseTo(1.5 / 4); // the dwell AFTER the entrance
  });
});

describe('zIndexChange', () => {
  it('is null when neither pose sets z, or both set the same', () => {
    expect(zIndexChange({ x: 0, y: 0, w: 1 }, { x: 0, y: 0, w: 1 })).toBeNull();
    expect(zIndexChange({ z: 1 }, { z: 1 })).toBeNull();
    expect(zIndexChange(undefined, { x: 0 })).toBeNull();
  });
  it('lands the new z at the start of the travel by default, or at zAt', () => {
    expect(zIndexChange({ x: 0 }, { x: 0, z: 0 })).toEqual({ zIndex: 0, zAt: 0 });
    expect(zIndexChange({ z: 0 }, { z: 5, zAt: 0.4 })).toEqual({ zIndex: 5, zAt: 0.4 });
  });
  it('a pose that drops z goes back to auto (DOM order: satellites above hosts)', () => {
    expect(zIndexChange({ z: 0 }, { x: 0, y: 0, w: 1 })).toEqual({ zIndex: 'auto', zAt: 0 });
  });
  it('the landing never sets z, so no stop changes z-order', () => {
    for (let i = 1; i < STOPS.length; i++) {
      for (const name of Object.keys(STOPS[i].actors)) expect(zIndexChange(STOPS[i - 1].actors[name], STOPS[i].actors[name])).toBeNull();
    }
  });
});

describe('travelMotion', () => {
  const B = { id: 'b', actors: { mac: { x: 0, y: 0, w: 0.5, move: [0, 0.45], anticipate: 0.9 }, phone: { x: 0, y: 0, w: 0.2 } } };
  it('an actor travels on its own move / anticipate', () => {
    expect(travelMotion({ x: 0, y: 0, w: 0.5 }, B.actors.mac, B)).toEqual({ move: [0, 0.45], anticipate: 0.9 });
    expect(travelMotion({ x: 0, y: 0, w: 0.2 }, B.actors.phone, B)).toEqual({ move: undefined, anticipate: undefined });
  });
  it('a satellite docked to the same host at both ends rides the host\'s move / anticipate', () => {
    const from = { dock: { to: 'mac', at: { x: 0, y: 0 } } };
    const to = { dock: { to: 'mac', at: { x: 10, y: 10 } } };
    expect(travelMotion(from, to, B)).toEqual({ move: [0, 0.45], anticipate: 0.9 });
  });
  it('anticipation defaults to 0 with a move (a plain smootherstep), and is undefined without one', () => {
    const B2 = { id: 'b', actors: { mac: { x: 0, y: 0, w: 0.5, move: [0.1, 0.5] } } };
    expect(travelMotion({ x: 0, y: 0, w: 0.5 }, B2.actors.mac, B2)).toEqual({ move: [0.1, 0.5], anticipate: 0 });
    // A satellite riding a host that sets only `move` rides at 0 too.
    const from = { dock: { to: 'mac', at: { x: 0, y: 0 } } };
    expect(travelMotion(from, { dock: { to: 'mac', at: { x: 10, y: 10 } } }, B2)).toEqual({ move: [0.1, 0.5], anticipate: 0 });
    // `anticipate` without a `move` is not a motion.
    expect(travelMotion({ x: 0, y: 0, w: 0.5 }, { x: 0, y: 0, w: 0.5, anticipate: 0.9 }, B2)).toEqual({ move: undefined, anticipate: undefined });
    // k = 0 IS smootherstep, so the landing's explicit 0.9 is the only place the dip exists.
    for (let i = 0; i <= 10; i++) expect(easeAnticipate(i / 10, 0)).toBeCloseTo(easeMove(i / 10), 12);
    expect(easeAnticipate(0.2, 0.9)).toBeLessThan(0);
  });
  it('its own move / anticipate win over the host\'s', () => {
    const from = { dock: { to: 'mac', at: { x: 0, y: 0 } } };
    const to = { dock: { to: 'mac', at: { x: 10, y: 10 } }, move: [0.2, 0.6], anticipate: 0 };
    expect(travelMotion(from, to, B)).toEqual({ move: [0.2, 0.6], anticipate: 0 });
  });
  it('a dock-to-dock travel between DIFFERENT hosts, or an undock, does not inherit', () => {
    expect(travelMotion({ dock: { to: 'phone', at: { x: 0, y: 0 } } }, { dock: { to: 'mac', at: { x: 0, y: 0 } } }, B)).toEqual({ move: undefined, anticipate: undefined });
    expect(travelMotion({ x: 0, y: 0, w: 0.1 }, { dock: { to: 'mac', at: { x: 0, y: 0 } } }, B)).toEqual({ move: undefined, anticipate: undefined });
    expect(travelMotion({ dock: { to: 'mac', at: { x: 0, y: 0 } } }, { x: 0, y: 0, w: 0.1 }, B)).toEqual({ move: undefined, anticipate: undefined });
    expect(travelMotion(undefined, { x: 0, y: 0, w: 0.1 }, B)).toEqual({ move: undefined, anticipate: undefined });
  });
});

describe('poseToPx', () => {
  it('scales by width when height has room', () => {
    const r = poseToPx({ x: 0.2, y: -0.1, w: 0.5 }, { w: 800, h: 680 }, stage);
    expect(r.x).toBe(200);
    expect(r.y).toBe(-80);
    expect(r.scale).toBeCloseTo(500 / 800);
  });
  it('clamps to hMax of the stage height on short stages', () => {
    const short = { width: 2000, height: 400 };
    const r = poseToPx({ x: 0, y: 0, w: 0.8 }, { w: 800, h: 680 }, short);
    expect(r.scale).toBeCloseTo((DEFAULT_H_MAX * 400) / 680);
  });
  it('honours a per-pose hMax', () => {
    const r = poseToPx({ x: 0, y: 0, w: 0.9, hMax: 0.5 }, { w: 390, h: 844 }, stage);
    expect(r.scale).toBeCloseTo((0.5 * 800) / 844);
  });
});

describe('copyEndpoints', () => {
  it('outgoing copy leaves opposite to travel, incoming arrives from it', () => {
    const e = copyEndpoints({ x: 1, y: 0 }, stage);
    expect(e.out).toEqual({ x: -350, y: 0 });
    expect(e.in).toEqual({ x: 350, y: 0 });
    const v = copyEndpoints({ x: 0, y: 1 }, stage);
    expect(v.out).toEqual({ x: 0, y: -280 });
    expect(v.in).toEqual({ x: 0, y: 280 });
  });
});

describe('fadeWindow / windowTimes', () => {
  it('appearing actors fade late, disappearing ones fade early', () => {
    expect(fadeWindow(0, 1)).toEqual(WINDOWS.fadeIn);
    expect(fadeWindow(1, 0)).toEqual(WINDOWS.fadeOut);
    expect(fadeWindow(1, 0, [0.55, 1])).toEqual([0.55, 1]);
  });
  it('maps a window to absolute timeline time', () => {
    const seg = { start: 2, end: 3 };
    expect(windowTimes(seg, [0.5, 1])).toEqual({ at: 2.5, duration: 0.5 });
    expect(windowTimes(seg, [0.1, 0.1]).duration).toBeGreaterThan(0);
  });
});

describe('STOPS (storyboard sanity)', () => {
  const actors = Object.keys(STOPS[0].actors).sort();
  it('every stop poses the same actor set with valid poses', () => {
    for (const stop of STOPS) {
      expect(Object.keys(stop.actors).sort()).toEqual(actors);
      for (const [name, pose] of Object.entries(stop.actors)) {
        expect(NATIVE[name]).toBeDefined();
        expect(pose.w).toBeGreaterThan(0);
        expect(pose.opacity).toBeGreaterThanOrEqual(0);
        expect(pose.opacity).toBeLessThanOrEqual(1);
      }
    }
  });
  it('screens name real layers and the first stop shows the heroPhoto only', () => {
    const tabletLayers = ['live', 'edit', 'recall'];
    for (const stop of STOPS) {
      expect(tabletLayers).toContain(stop.actors.tablet.screen);
    }
    expect(STOPS[0].actors.tablet.opacity).toBe(0);
    expect(STOPS[0].actors.synth.opacity).toBe(0);
    expect(STOPS[0].actors.daw.opacity).toBe(0);
    expect(STOPS[0].actors.heroPhoto.opacity).toBe(1);
  });
  it('tells the story in order: screen -> edit -> recall -> close', () => {
    const ids = STOPS.map((s) => s.id);
    expect(ids).toEqual(['hero', 'screen', 'edit', 'recall', 'close']);
    expect(STOPS.find((s) => s.id === 'recall').actors.daw.opacity).toBe(1);
    expect(STOPS.find((s) => s.id === 'close').actors.tablet.opacity).toBe(1);
    expect(STOPS.find((s) => s.id === 'close').actors.synth.opacity).toBe(1);
  });
});

describe('easeAnticipate', () => {
  it('pins both ends, dips negative first (follows the scroll), then settles monotonically', async () => {
    const { easeAnticipate } = await import('../stageEngine');
    expect(easeAnticipate(0)).toBe(0);
    expect(easeAnticipate(1)).toBeCloseTo(1, 10);
    const samples = Array.from({ length: 101 }, (_, i) => easeAnticipate(i / 100));
    const min = Math.min(...samples);
    expect(min).toBeLessThan(-0.05); // it really does go the other way first
    const minAt = samples.indexOf(min);
    for (let i = minAt + 1; i < samples.length; i++) expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
    // Zero velocity at arrival: the last step is tiny.
    expect(samples[100] - samples[99]).toBeLessThan(0.002);
  });
});

describe('portrait (tablet spec 2026-10-14)', () => {
  const stop = {
    id: 'x', copy: 'left',
    actors: {
      mac: { x: 0.2, y: 0, w: 0.5, opacity: 1, screen: 'review', move: [0.3, 0.6] },
      row: { dock: { to: 'mac', at: { x: 10, y: 20 }, w: 0.9 }, opacity: 0, z: -1, zAt: 0.3 },
    },
    portrait: { copy: 'top', actors: { mac: { x: 0, y: 0.15, w: 0.9 } } },
  };
  it('isPortrait is a field taller than wide', () => {
    expect(isPortrait({ width: 834, height: 1130 })).toBe(true);
    expect(isPortrait({ width: 1024, height: 704 })).toBe(false);
    expect(isPortrait({ width: 900, height: 900 })).toBe(false);
  });

  it('centre: true seats a host at the field centre instead of the device region (the landing mark, founder 2026-10-15)', () => {
    const stop = { id: 's', copy: 'top', portrait: { copy: 'top', actors: { mac: { x: 0, w: 0.86 }, mark: { centre: true } } }, actors: { mac: { x: 0, y: 0, w: 0.5, opacity: 1 }, mark: { x: 0, y: 0, w: 0.38, opacity: 0 } } };
    const chapter = { stops: [stop], actors: [{ name: 'mac', native: { w: 800, h: 680 } }, { name: 'mark', native: { w: 1024, h: 1024 } }] };
    for (const [w, h] of [[390, 780], [834, 1130]]) {
      const stage = { width: w, height: h };
      const posed = portraitStopActors(stop, chapter, stage);
      expect(posed.mark.y).toBe(0);
      expect(posed.mac.y).toBeGreaterThan(0);   // the Mac still sits in the device region, below the centre
    }
    const nudgedStop = { ...stop, portrait: { copy: 'top', actors: { mac: { x: 0, w: 0.86 }, mark: { centre: true, dy: 0.05 } } } };
    const nudged = portraitStopActors(nudgedStop, { ...chapter, stops: [nudgedStop] }, { width: 390, height: 780 });
    expect(nudged.mark.y).toBeCloseTo(0.05);
  });

  it('portraitCopyCentre: the copy centres in the space above the stop’s OWN devices (features page, founder 2026-10-15)', () => {
    const chapter = { actors: [{ name: 'phone', native: { w: 390, h: 844 } }, { name: 'mac', native: { w: 800, h: 680 } }] };
    const tall = { id: 'tall', copy: 'top', portrait: { copy: 'top', actors: { phone: { x: 0, w: 0.52 } } }, actors: { phone: { x: 0, y: 0, w: 0.3, opacity: 1 }, mac: { x: 0, y: 0, w: 0.5, opacity: 0 } } };
    const pair = { id: 'pair', copy: 'top', portrait: { copy: 'top', actors: { phone: { x: -0.35, w: 0.24 }, mac: { x: 0.13, w: 0.66 } } }, actors: { phone: { x: 0, y: 0, w: 0.3, opacity: 1 }, mac: { x: 0, y: 0, w: 0.5, opacity: 1 } } };
    chapter.stops = [tall, pair];
    const stage = { width: 390, height: 780 };
    const layout = portraitLayout(chapter, stage);
    // The tall stop's phone fills the region: the copy sits halfway between the field top and the region top.
    expect(portraitCopyCentre(tall, chapter, stage, layout)).toBeCloseTo(layout.regionTop / 2, 6);
    // The pair is shorter than the region, so its top edge is lower and the copy centres lower too.
    const pairCentre = portraitCopyCentre(pair, chapter, stage, layout);
    expect(pairCentre).toBeGreaterThan(layout.regionTop / 2);
    const posed = portraitStopActors(pair, chapter, stage, layout);
    const macH = 680 * (0.66 * 390 / 800);
    const macTop = stage.height / 2 + posed.mac.y * stage.height - macH / 2;
    expect(pairCentre).toBeCloseTo(macTop / 2, 6);
    // No visible host: the layout's own line.
    const empty = { ...pair, actors: { phone: { ...pair.actors.phone, opacity: 0 }, mac: { ...pair.actors.mac, opacity: 0 } } };
    expect(portraitCopyCentre(empty, chapter, stage, layout)).toBe(layout.copyCentre);
  });

  it('a width-capped field is a desktop however tall the display is (founder, 2026-10-14)', () => {
    // A large monitor: the field is STAGE_MAX_W wide and fills the viewport height, so it reads
    // taller than wide — and must still lay out as the desktop, never the tablet template.
    expect(STAGE_MAX_W).toBe(1440);
    expect(isPortrait({ width: STAGE_MAX_W, height: 1536 })).toBe(false);
    expect(orientationOf({ width: STAGE_MAX_W, height: 1536 })).toBe(false);
    expect(orientationOf({ width: STAGE_MAX_W, height: 2000 })).toBe(false);
    // An upright window narrower than the cap is portrait-shaped and keeps the tablet template.
    expect(orientationOf({ width: STAGE_MAX_W - 1, height: 1536 })).toBe('portrait');
    expect(orientationOf({ width: 1024, height: 1302 })).toBe('portrait');
  });
  it('stopActors returns the landscape poses THEMSELVES unless portrait with a block (desktop untouched by construction)', () => {
    expect(stopActors(stop, false)).toBe(stop.actors);
    expect(stopActors({ ...stop, portrait: undefined }, true)).toBe(stop.actors);
    expect(stopActors({ ...stop, portrait: { copy: 'top' } }, true)).toBe(stop.actors);
  });
  it('in portrait the override merges over the pose per actor; everything else carries over; un-overridden actors are the same objects', () => {
    const a = stopActors(stop, true);
    expect(a.mac).toEqual({ x: 0, y: 0.15, w: 0.9, opacity: 1, screen: 'review', move: [0.3, 0.6] });
    expect(a.row).toBe(stop.actors.row);
    expect(stop.actors.mac.x).toBe(0.2);   // never mutated
  });
  it('copySlot picks the portrait slot only in portrait and only where declared', () => {
    expect(copySlot(stop, true)).toBe('top');
    expect(copySlot(stop, false)).toBe('left');
    expect(copySlot({ ...stop, portrait: { actors: {} } }, true)).toBe('left');
  });
  it('the portrait copy travel is about the block\'s own height, well under the landscape 35 %', () => {
    expect(COPY_TRAVEL_PORTRAIT).toBe(0.08);
    expect(COPY_TRAVEL_PORTRAIT).toBeLessThan(COPY_TRAVEL);
    expect(copyEndpoints({ x: 0, y: 1 }, { width: 834, height: 1130 }, COPY_TRAVEL_PORTRAIT).in.y).toBeCloseTo(90.4);
  });
});

describe('portrait stack template (founder 2026-10-14: the whole thing centred)', () => {
  const mac = { name: 'mac', native: { w: 800, h: 680 } };
  const phone = { name: 'phone', native: { w: 390, h: 844 } };
  const row = { name: 'row', native: { w: 326, h: 88 }, satellite: true };
  const chapter = {
    actors: [mac, phone, row],
    stops: [
      { id: 'a', copy: 'left', actors: { phone: { x: 0.1, y: 0, w: 0.3 }, mac: { x: 0.2, y: 0.05, w: 0.5, opacity: 0 }, row: { dock: { to: 'phone', at: { x: 1, y: 2 } } } },
        portrait: { copy: 'top', actors: { phone: { x: 0, w: 0.34 }, mac: { x: 0.155, w: 0.64, dy: 0.05 } } } },
      { id: 'b', copy: 'left', actors: { phone: { x: -0.1, y: 0, w: 0.17 }, mac: { x: 0.2, y: 0, w: 0.5 }, row: { dock: { to: 'mac', at: { x: 1, y: 2 } } } },
        portrait: { copy: 'top', actors: { phone: { x: -0.3, w: 0.22 }, mac: { x: 0.155, w: 0.64 } } } },
    ],
  };
  const st = { width: 834, height: 1130 };
  it('the region is the tallest host over every stop; the stack is centred in the field', () => {
    const L = portraitLayout(chapter, st);
    const leadH = 844 * ((0.34 * 834) / 390);   // the lone phone, width-governed
    expect(L.regionH).toBeCloseTo(leadH, 6);
    expect(L.top).toBeCloseTo((1130 - (PORTRAIT_STACK.copy + PORTRAIT_STACK.gap + leadH)) / 2, 6);
    expect(L.copyCentre).toBeCloseTo(L.top + PORTRAIT_STACK.copy / 2, 6);
    expect(L.regionTop).toBeCloseTo(L.top + PORTRAIT_STACK.copy + PORTRAIT_STACK.gap, 6);
    expect(L.top).toBeCloseTo(1130 - L.regionTop - L.regionH, 6);   // equal air above and below
  });
  it('the region counts only VISIBLE hosts of stops WITH a portrait block', () => {
    const tall = { ...chapter, stops: [
      { id: 'n', copy: 'left', actors: { phone: { x: 0, y: 0, w: 0.9 }, mac: { x: 0, y: 0, w: 0.9 }, row: { x: 0, y: 0, w: 0.1 } } },   // no block: takes no part
      { ...chapter.stops[0], portrait: { copy: 'top', actors: { phone: { x: 0, w: 0.2 }, mac: { x: 0, w: 0.9 } } } },                 // mac hidden here
    ] };
    expect(portraitLayout(tall, st).regionH).toBeCloseTo(844 * ((0.2 * 834) / 390), 6);
  });
  it('a stop with `own: true` lays out on its own stack and takes no part in the shared region', () => {
    const own = { id: 'z', copy: 'left', actors: { phone: { x: 0, y: 0, w: 0.1 }, mac: { x: 0, y: 0, w: 0.9 }, row: { x: 0, y: 0, w: 0.1 } },
      portrait: { copy: 'topCenter', own: true, actors: { mac: { x: 0, w: 0.95 } } } };
    const c = { ...chapter, stops: [...chapter.stops, own] };
    const shared = portraitLayout(c, st);
    expect(shared.regionH).toBeCloseTo(844 * ((0.34 * 834) / 390), 6);   // the lead phone still — the own stop's big Mac is out
    const mine = portraitStopLayout(own, c, st);
    expect(mine.regionH).toBeCloseTo(680 * ((0.95 * 834) / 800), 6);
    expect(portraitStopLayout(chapter.stops[0], c, st)).toEqual(shared);
    expect(mine.top).toBeCloseTo(1130 - mine.regionTop - mine.regionH, 6);
  });
  it('never nearer the edges than the margin when the stack is taller than the field', () => {
    expect(portraitLayout(chapter, { width: 834, height: 700 }).top).toBe(PORTRAIT_STACK.margin);
  });
  it('centres on the copy as rendered when a measured height is given', () => {
    const L = portraitLayout(chapter, st, undefined, 109);
    const leadH = 844 * ((0.34 * 834) / 390);
    expect(L.copyH).toBe(109);
    expect(L.top).toBeCloseTo((1130 - (109 + PORTRAIT_STACK.gap + leadH)) / 2, 6);
    expect(L.copyCentre).toBeCloseTo(L.top + 54.5, 6);
    expect(L.regionTop).toBeCloseTo(L.top + 109 + PORTRAIT_STACK.gap, 6);
  });
  it('sets every host\'s y to the region centre (+ dy); satellites keep their docks; landscape is untouched', () => {
    const L = portraitLayout(chapter, st);
    const a = portraitStopActors(chapter.stops[0], chapter, st, L);
    const centreY = (L.regionTop + L.regionH / 2 - 565) / 1130;
    expect(a.phone).toEqual({ x: 0, y: centreY, w: 0.34 });
    expect(a.mac.y).toBeCloseTo(centreY + 0.05, 10);
    expect(a.mac.opacity).toBe(0);
    expect(a.row).toBe(chapter.stops[0].actors.row);
    expect(chapter.stops[0].actors.phone.y).toBe(0);   // never mutated
    const noBlock = { id: 'c', copy: 'left', actors: chapter.stops[0].actors };
    expect(portraitStopActors(noBlock, chapter, st, L)).toBe(noBlock.actors);
  });
});

describe('the phone tier (the phone story, 2026-10-14)', () => {
  const stop = {
    id: 'x', copy: 'left',
    actors: { mac: { x: 0.2, y: 0, w: 0.5, opacity: 1, screen: 'review' }, phone: { x: -0.1, y: 0, w: 0.2, opacity: 1 } },
    portrait: { copy: 'top', actors: { mac: { x: 0, w: 0.86 }, phone: { x: -0.3, w: 0.22, dy: 0.1 } } },
    phone: { actors: { mac: { w: 0.95 } } },
  };
  it('orientationOf: landscape is false; a portrait field under PHONE_MAX_W is a phone, otherwise a tablet', () => {
    expect(PHONE_MAX_W).toBe(744);
    expect(orientationOf({ width: 1440, height: 836 })).toBe(false);
    expect(orientationOf({ width: 834, height: 1130 })).toBe('portrait');
    expect(orientationOf({ width: 744, height: 1069 })).toBe('portrait');
    expect(orientationOf({ width: 390, height: 780 })).toBe('phone');
    expect(orientationOf({ width: 743, height: 900 })).toBe('phone');
  });
  it('a phone merges its tier over the portrait tier over landscape, per actor; `true` still means portrait', () => {
    const ph = stopActors(stop, 'phone');
    expect(ph.mac).toEqual({ x: 0, y: 0, w: 0.95, opacity: 1, screen: 'review' });           // phone w over portrait x
    expect(ph.phone).toEqual({ x: -0.3, y: 0, w: 0.22, opacity: 1, dy: 0.1 });                // no phone override: the portrait pose
    expect(stopActors(stop, 'portrait')).toEqual(stopActors(stop, true));
    expect(stopActors(stop, true).mac.w).toBe(0.86);
    expect(stopActors(stop, false)).toBe(stop.actors);
    expect(stopActors({ ...stop, phone: undefined }, 'phone')).toEqual(stopActors(stop, 'portrait'));   // no phone block: the tablet composition
  });
  it('copySlot: the phone slot, else the portrait slot, else the landscape one', () => {
    expect(copySlot(stop, 'phone')).toBe('top');
    expect(copySlot({ ...stop, phone: { copy: 'topCenter' } }, 'phone')).toBe('topCenter');
    expect(copySlot(stop, 'portrait')).toBe('top');
    expect(copySlot(stop, false)).toBe('left');
  });
  it('the stack template lays a phone field out on the phone tier (the region follows the phone-sized Mac)', () => {
    const chapter = { actors: [{ name: 'mac', native: { w: 800, h: 680 } }, { name: 'phone', native: { w: 390, h: 844 } }], stops: [stop] };
    const st = { width: 390, height: 780 };
    const L = portraitLayout(chapter, st);
    expect(L.regionH).toBeCloseTo(680 * ((0.95 * 390) / 800), 6);
    const a = portraitStopActors(stop, chapter, st, L);
    expect(a.mac.w).toBe(0.95);
    expect(portraitLayout(chapter, { width: 834, height: 1130 }).regionH).toBeCloseTo(680 * ((0.86 * 834) / 800), 6);
  });
});
