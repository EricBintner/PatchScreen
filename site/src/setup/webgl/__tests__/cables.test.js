import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ACTOR_IDS, CABLE_IDS as SECTION_CABLE_IDS } from '../../sections.js';
import {
  CABLE_IDS,
  CABLE_SPECS,
  ROUTE_KINDS,
  buildRoutePoints,
  createRouteCurve,
  tubularSegmentsFor,
} from '../cables.js';

const v = (x, y, z) => new Vector3(x, y, z);

// World-space sockets as the scene really places them (two-synths, narrow stage).
// A synth's rear MIDI socket faces straight back; a laptop's side port faces out sideways.
const KEYBOARD_TO_LAPTOP = {
  pA: v(-2.5, 0.145, -0.17),
  nA: v(0, 0, -1),
  pB: v(-3.19, 0.04, -1.34),
  nB: v(-1, 0, 0.07).normalize(),
};
const RACK_TO_LAPTOP = {
  pA: v(2.22, 0.21, -0.08),
  nA: v(0, 0, -1),
  pB: v(-1.52, 0.04, -1.69),
  nB: v(1, 0, -0.07).normalize(),
};
// The laptop port sits almost level (in z) with where the cable leaves the synth.
const smallGap = (dz) => ({
  pA: v(-1.0, 0.145, -1.0),
  nA: v(0, 0, -1),
  pB: v(-1.7, 0.04, -1.26 + dz),
  nB: v(-1, 0, 0),
});

const route = (kind, { pA, nA, pB, nB }) => buildRoutePoints(kind, pA, nA, pB, nB);
const isFinitePoint = (p) => [p.x, p.y, p.z].every(Number.isFinite);
const gaps = (pts) => pts.slice(1).map((p, i) => p.distanceTo(pts[i]));

/** Tightest bend along a curve, as a radius, from finely sampled point triples. */
function minBendRadius(curve, samples = 2000) {
  let best = Infinity;
  for (let i = 1; i < samples; i++) {
    const a = curve.getPoint((i - 1) / samples);
    const b = curve.getPoint(i / samples);
    const c = curve.getPoint((i + 1) / samples);
    const ab = b.clone().sub(a);
    const bc = c.clone().sub(b);
    const doubleArea = ab.clone().cross(bc).length();
    if (doubleArea < 1e-14) continue;
    best = Math.min(best, (ab.length() * bc.length() * c.distanceTo(a)) / (2 * doubleArea));
  }
  return best;
}

describe('cable specs', () => {
  it('uses the one cable id list from sections.js', () => {
    expect(CABLE_IDS).toBe(SECTION_CABLE_IDS);
    expect(Object.keys(CABLE_SPECS).sort()).toEqual([...CABLE_IDS].sort());
  });

  it('never attaches a cable to the tablet', () => {
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(spec.from.actor, id).not.toBe('tablet');
      expect(spec.to.actor, id).not.toBe('tablet');
      expect(ACTOR_IDS, id).toContain(spec.from.actor);
      expect(ACTOR_IDS, id).toContain(spec.to.actor);
    }
  });

  it('runs each direct cable from a synth to the computer', () => {
    expect(CABLE_SPECS.midiDirect.from.actor).toBe('synth');
    expect(CABLE_SPECS.midiDirect.to.actor).toBe('computer');
    expect(CABLE_SPECS.midi2Direct.from.actor).toBe('synth2');
    expect(CABLE_SPECS.midi2Direct.to.actor).toBe('computer');
  });

  it('keeps every cable thin', () => {
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(spec.radius, id).toBeLessThanOrEqual(0.022);
    }
  });

  it('is frozen, so a spec cannot be edited at runtime', () => {
    expect(Object.isFrozen(CABLE_SPECS)).toBe(true);
  });

  it('only uses route kinds that buildRoutePoints has a branch for', () => {
    expect([...ROUTE_KINDS].sort()).toEqual(
      [
        'audio',
        'daw',
        'din2Inner',
        'din2Outer',
        'dinInner',
        'dinOuter',
        'direct',
        'keysRight',
        'usb',
      ].sort(),
    );
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(ROUTE_KINDS, id).toContain(spec.routeKind);
    }
    for (const kind of ROUTE_KINDS) {
      const pts = route(kind, RACK_TO_LAPTOP);
      expect(pts.length, kind).toBeGreaterThanOrEqual(5);
      expect(pts.every(isFinitePoint), kind).toBe(true);
      expect(pts[0].equals(RACK_TO_LAPTOP.pA), kind).toBe(true);
      expect(pts.at(-1).equals(RACK_TO_LAPTOP.pB), kind).toBe(true);
    }
    // An unknown kind must not quietly borrow another cable's route.
    expect(() => route('nope', RACK_TO_LAPTOP)).toThrow(/route kind/i);
    expect(() => route(undefined, RACK_TO_LAPTOP)).toThrow(/route kind/i);
  });
});

describe('direct cable route', () => {
  it.each([
    ['keyboard synth', KEYBOARD_TO_LAPTOP],
    ['rack synth', RACK_TO_LAPTOP],
  ])('runs from the %s socket to the laptop port through well-spaced points', (_name, sockets) => {
    const before = [sockets.pA.clone(), sockets.nA.clone(), sockets.pB.clone(), sockets.nB.clone()];
    const pts = route('direct', sockets);

    expect(pts).toHaveLength(6);
    expect(pts.every(isFinitePoint)).toBe(true);
    expect(pts[0].equals(sockets.pA)).toBe(true);
    expect(pts[5].equals(sockets.pB)).toBe(true);
    expect(pts[0]).not.toBe(sockets.pA);
    expect(pts[5]).not.toBe(sockets.pB);
    for (const gap of gaps(pts)) expect(gap).toBeGreaterThanOrEqual(0.2);

    // Leaves square-on from the synth, arrives square-on at the port, and runs low in between.
    expect(pts[1].distanceTo(sockets.pA.clone().addScaledVector(sockets.nA, 0.26))).toBeLessThan(1e-9);
    expect(pts[4].distanceTo(sockets.pB.clone().addScaledVector(sockets.nB, 0.3))).toBeLessThan(1e-9);
    expect(pts[2].y).toBe(0.06);
    expect(pts[3].y).toBe(0.06);

    // The sockets passed in are scratch vectors owned by the caller: they must come back untouched.
    expect([sockets.pA, sockets.nA, sockets.pB, sockets.nB].every((p, i) => p.equals(before[i]))).toBe(
      true,
    );
  });

  it('keeps today’s shape wherever the layouts leave room', () => {
    for (const sockets of [KEYBOARD_TO_LAPTOP, RACK_TO_LAPTOP]) {
      const [, leave, mid1, mid2, approach] = route('direct', sockets);
      expect(mid1.x).toBeCloseTo((leave.x + approach.x) * 0.5, 9);
      expect(mid1.z).toBeCloseTo(leave.z + (approach.z - leave.z) * 0.35, 9);
      expect(mid2.x).toBeCloseTo(approach.x, 9);
      expect(mid2.z).toBeCloseTo(approach.z + (leave.z - approach.z) * 0.3, 9);
    }
  });

  it.each([-0.04, 0, 0.04, -0.3, 0.3])(
    'does not bunch its points up when the port is nearly level with the synth (z gap %s)',
    (dz) => {
      const sockets = smallGap(dz);
      const pts = route('direct', sockets);
      expect(pts).toHaveLength(6);
      expect(pts.every(isFinitePoint)).toBe(true);
      expect(pts[0].equals(sockets.pA)).toBe(true);
      expect(pts[5].equals(sockets.pB)).toBe(true);
      for (const gap of gaps(pts)) expect(gap).toBeGreaterThanOrEqual(0.2);

      const curve = createRouteCurve('direct', pts);
      for (let i = 0; i <= 50; i++) expect(isFinitePoint(curve.getPoint(i / 50))).toBe(true);
    },
  );

  it('draws direct routes as a centripetal curve and leaves the others as they were', () => {
    const direct = createRouteCurve('direct', route('direct', RACK_TO_LAPTOP));
    expect(direct.curveType).toBe('centripetal');
    expect(direct.closed).toBe(false);
    expect(direct.points).toHaveLength(6);

    for (const kind of ROUTE_KINDS.filter((k) => k !== 'direct')) {
      const curve = createRouteCurve(kind, route(kind, RACK_TO_LAPTOP));
      expect(curve.curveType, kind).toBe('catmullrom');
      expect(curve.tension, kind).toBe(0.42);
      expect(curve.closed, kind).toBe(false);
    }
  });

  it('never bends a direct cable tighter than its own thickness', () => {
    for (const [id, sockets] of [
      ['midiDirect', KEYBOARD_TO_LAPTOP],
      ['midi2Direct', RACK_TO_LAPTOP],
    ]) {
      const curve = createRouteCurve('direct', route('direct', sockets));
      expect(minBendRadius(curve), id).toBeGreaterThan(CABLE_SPECS[id].radius * 1.5);
    }
  });

  it('gives longer direct cables more tube segments, within 56 to 160', () => {
    const lengthOf = (length) => ({ getLength: () => length });
    expect(tubularSegmentsFor('direct', lengthOf(0.5))).toBe(56);
    expect(tubularSegmentsFor('direct', lengthOf(2.8))).toBe(56);
    expect(tubularSegmentsFor('direct', lengthOf(4.62))).toBe(93);
    expect(tubularSegmentsFor('direct', lengthOf(7.9))).toBe(158);
    expect(tubularSegmentsFor('direct', lengthOf(30))).toBe(160);

    const real = createRouteCurve('direct', route('direct', RACK_TO_LAPTOP));
    expect(tubularSegmentsFor('direct', real)).toBe(Math.ceil(real.getLength() / 0.05));

    // Every other route keeps its fixed count, whatever its length.
    for (const kind of ['dinOuter', 'dinInner', 'din2Outer', 'din2Inner', 'keysRight']) {
      expect(tubularSegmentsFor(kind, lengthOf(30)), kind).toBe(56);
    }
    for (const kind of ['usb', 'audio', 'daw']) {
      expect(tubularSegmentsFor(kind, lengthOf(30)), kind).toBe(40);
    }
  });
});
