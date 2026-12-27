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
// The keyboard synth's rear audio jack to the socket on the front of the speakers' interface.
const SYNTH_TO_SPEAKERS = {
  pA: v(-1.85, 0.145, -0.17),
  nA: v(0, 0, -1),
  pB: v(-5.83, 0.12, -5.9),
  nB: v(0, 0, 1),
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

  it('draws the long-run routes as centripetal curves and leaves the others as they were', () => {
    const direct = createRouteCurve('direct', route('direct', RACK_TO_LAPTOP));
    expect(direct.curveType).toBe('centripetal');
    expect(direct.closed).toBe(false);
    expect(direct.points).toHaveLength(6);

    // The audio cable is short stubs on long runs too, so it is drawn the same way.
    const audio = createRouteCurve('audio', route('audio', SYNTH_TO_SPEAKERS));
    expect(audio.curveType).toBe('centripetal');
    expect(audio.closed).toBe(false);

    for (const kind of ROUTE_KINDS.filter((k) => k !== 'direct' && k !== 'audio')) {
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
    for (const kind of ['usb', 'daw']) {
      expect(tubularSegmentsFor(kind, lengthOf(30)), kind).toBe(40);
    }
    // The audio cable runs round the laptop, so its length varies as much as a direct cable's.
    expect(tubularSegmentsFor('audio', lengthOf(0.5))).toBe(56);
    expect(tubularSegmentsFor('audio', lengthOf(4.62))).toBe(93);
    expect(tubularSegmentsFor('audio', lengthOf(30))).toBe(160);
  });
});

describe('audio cable route', () => {
  it('runs along the synth’s rear, turns back beside it, then crosses to the speakers', () => {
    const { pA, nA, pB, nB } = SYNTH_TO_SPEAKERS;
    const before = [pA.clone(), nA.clone(), pB.clone(), nB.clone()];
    const pts = route('audio', SYNTH_TO_SPEAKERS);
    const [start, leave, low, turnIn, turnOut, back, approach, end] = pts;

    expect(pts).toHaveLength(8);
    expect(pts.every(isFinitePoint)).toBe(true);
    expect(start.equals(pA)).toBe(true);
    expect(end.equals(pB)).toBe(true);
    expect(start).not.toBe(pA);
    expect(end).not.toBe(pB);

    // Square out of the jack and square into the speakers.
    expect(leave.distanceTo(pA.clone().addScaledVector(nA, 0.24))).toBeLessThan(1e-9);
    expect(approach.distanceTo(pB.clone().addScaledVector(nB, 0.24))).toBeLessThan(1e-9);

    // The sideways run: toward the speakers' side, low on the desk, never far behind the synth.
    expect(low.x).toBeLessThan(pA.x);
    expect(turnIn.x).toBeLessThan(low.x);
    expect(turnOut.x).toBeLessThan(turnIn.x);
    for (const p of [low, turnIn, turnOut, back]) expect(p.y).toBe(0.06);
    for (const p of [low, turnIn, turnOut]) {
      expect(p.z).toBeLessThan(pA.z);
      expect(p.z).toBeGreaterThan(pA.z - 0.7);
    }
    // Past the laptop's side (0.9 left of the synth's centre, which is 0.5 left of the jack).
    expect(turnOut.x).toBeLessThan(pA.x - 0.5 - 0.9 - 0.3);

    // Only then back toward the speakers, drifting outward and never past them.
    expect(back.z).toBeLessThan(turnOut.z);
    expect(back.z).toBeGreaterThan(approach.z);
    expect(back.x).toBeLessThan(turnOut.x);
    expect(back.x).toBeGreaterThan(approach.x);

    expect([pA, nA, pB, nB].every((p, i) => p.equals(before[i]))).toBe(true);
  });

  it('mirrors when the speakers stand on the other side', () => {
    const { pA, nA, pB, nB } = SYNTH_TO_SPEAKERS;
    const flip = (p) => v(2 * pA.x - p.x, p.y, p.z);
    const mirrored = buildRoutePoints('audio', pA, nA, flip(pB), nB);
    const pts = route('audio', SYNTH_TO_SPEAKERS);
    expect(mirrored).toHaveLength(pts.length);
    mirrored.forEach((p, i) => expect(p.distanceTo(flip(pts[i])), `point ${i}`).toBeLessThan(1e-9));
  });

  it('never bends tighter than its own thickness', () => {
    const curve = createRouteCurve('audio', route('audio', SYNTH_TO_SPEAKERS));
    expect(minBendRadius(curve)).toBeGreaterThan(CABLE_SPECS.audioDirect.radius * 1.5);
  });
});

describe('DIN cable loops', () => {
  // The interface's sockets stand well behind the synth's, as on a phone-width stage.
  const RACK_TO_INTERFACE = {
    pA: v(2.22, 0.21, -0.08),
    nA: v(0, 0, -1),
    pB: v(0.48, 0.12, -0.65),
    nB: v(0, 0, -1),
  };

  it('draws both synths’ pairs with the same two loops', () => {
    const same = (a, b) => a.every((p, i) => p.equals(b[i]));
    expect(same(route('dinOuter', RACK_TO_INTERFACE), route('din2Outer', RACK_TO_INTERFACE))).toBe(true);
    expect(same(route('dinInner', RACK_TO_INTERFACE), route('din2Inner', RACK_TO_INTERFACE))).toBe(true);
  });

  it.each(['dinOuter', 'dinInner'])('keeps the %s loop close behind the sockets', (kind) => {
    const { pA, nA, pB, nB } = RACK_TO_INTERFACE;
    const pts = route(kind, RACK_TO_INTERFACE);
    const [start, stubA, bendA, low, bendB, stubB, end] = pts;
    expect(pts).toHaveLength(7);
    expect(start.equals(pA)).toBe(true);
    expect(end.equals(pB)).toBe(true);

    // Straight out of each socket, on the socket's own axis.
    expect(stubA.clone().sub(pA).normalize().distanceTo(nA)).toBeLessThan(1e-9);
    expect(stubB.clone().sub(pB).normalize().distanceTo(nB)).toBeLessThan(1e-9);

    // The lowest point lies behind both sockets, between them.
    expect(low.z).toBeLessThan(Math.min(pA.z, pB.z));
    expect(low.x).toBeCloseTo((pA.x + pB.x) / 2, 9);

    // Each bend lies beyond its stub, and no further than half a unit behind its own socket:
    // the synth's end must not run all the way back to the loop's depth.
    expect(bendA.z).toBeLessThan(stubA.z);
    expect(bendB.z).toBeLessThan(stubB.z);
    expect(bendA.z).toBeGreaterThanOrEqual(pA.z - 0.5);
    expect(bendB.z).toBeGreaterThanOrEqual(pB.z - 0.5);
    expect(bendA.z).toBeGreaterThan(low.z);
    expect(bendB.z).toBeGreaterThan(low.z);
    for (const gap of gaps(pts)) expect(gap).toBeGreaterThan(0.08);
  });

  it('loops the outer cable wider and lower than the inner one', () => {
    const outer = route('dinOuter', RACK_TO_INTERFACE);
    const inner = route('dinInner', RACK_TO_INTERFACE);
    expect(outer[3].z).toBeLessThan(inner[3].z);
    expect(outer[3].y).toBeLessThan(inner[3].y);
  });
});
