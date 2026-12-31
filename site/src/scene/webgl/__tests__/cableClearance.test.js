import { Box3, Matrix4, Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { resolveScenePose } from '../../sceneState.js';
import { ACTOR_IDS, CABLE_IDS, DETAIL_LEVELS, SECTIONS } from '../../sections.js';
import { createActors } from '../actors.js';
import { CABLE_SPECS, buildRoutePoints, createRouteCurve } from '../cables.js';
import { createSharedLineUniforms } from '../materials.js';

/**
 * Where the cables really run, checked against where the devices really stand.
 *
 * Every case builds the real actors, places them the way the engine does for one cell of the
 * scenario × detail grid at one stage width, and draws each visible cable's real curve between
 * its real sockets. Nothing here is a hand-copied coordinate: move a device, a socket or a route
 * and these numbers move with it.
 */

// Desk spacings from a phone-width stage (0) to the widest one (1.25), with a tablet-width stage
// (0.24, 0.44) and three desktop ones in between.
const SPREADS = [0, 0.24, 0.44, 0.76, 1.06, 1.25];
const CELLS = SECTIONS.flatMap((section) =>
  DETAIL_LEVELS.map((level) => ({ sectionId: section.id, detailLevel: level.id })),
);
const HEROES = ['synth', 'computer', 'synth2', 'tablet'];
const SAMPLES = 600;
const DEG = Math.PI / 180;

/** Nothing may be drawn touching the tablet: on the desk, a cable keeps this far from it. */
const TABLET_PLAN_MARGIN = 0.1;
/** ...and in the picture, this far from its outline (a cable is at most 0.044 thick). */
const TABLET_PICTURE_MARGIN = 0.1;
/** Audio never goes through the computer: its cable passes the laptop with room to spare. */
const AUDIO_LAPTOP_MARGIN = 0.25;
/**
 * The audio cable also stays off the optional DAW monitor: clear of it on the desk (on a desktop
 * stage it has to pass between the monitor and the loop of the laptop's USB cable, which leaves
 * little room), and clear of the monitor's outline in the picture.
 */
const AUDIO_DAW_PLAN_MARGIN = 0.1;
const AUDIO_DAW_PICTURE_MARGIN = 0.15;

/**
 * Overlaps that predate this test and are left alone here: on narrow stages the keyboard synth's
 * own DIN pair drapes over the front of its laptop's deck on the way to the MIDI interface.
 */
const KNOWN_DRAPES = new Set(['dinOutToIn>computer', 'dinInToOut>computer']);

let actors;

beforeAll(() => {
  // Label plaques are drawn to 2D canvases, which jsdom cannot do: accept and ignore every call.
  const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  try {
    actors = createActors(createSharedLineUniforms());
  } finally {
    getContext.mockRestore();
  }
});

/** Puts every actor where the engine would for this pose, once its tweens have settled. */
function place(pose) {
  for (const id of ACTOR_IDS) {
    const target = pose.actors[id];
    const actor = actors[id];
    actor.setVariant?.(target.variant);
    actor.root.position.set(...target.position);
    actor.root.rotation.y = target.rotationYDeg * DEG;
    actor.setOpacity(target.visible ? target.opacity : 0);
    actor.root.updateMatrixWorld(true);
  }
}

/** Calls `visit` with every solid (flat-filled) mesh of the actor that is currently shown. */
function eachShownSolid(actor, visit) {
  const walk = (node) => {
    if (!node.visible) return;
    if (node.isMesh && node.material?.userData?.isFlatFill) visit(node);
    node.children.forEach(walk);
  };
  walk(actor.root);
}

/**
 * The actor's footprint on the desk: the bounding box of its shown solids in its own frame
 * (so a turned laptop keeps a tight box), plus the matrix that brings a world point into it.
 */
function footprintOf(actor) {
  const toLocal = new Matrix4().copy(actor.root.matrixWorld).invert();
  const box = new Box3();
  const part = new Box3();
  const m = new Matrix4();
  eachShownSolid(actor, (mesh) => {
    mesh.geometry.computeBoundingBox();
    part.copy(mesh.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(toLocal, mesh.matrixWorld));
    box.union(part);
  });
  return { box, toLocal };
}

/** Distance on the desk (x/z only) from a world point to a footprint; negative when over it. */
function planDistance(point, { box, toLocal }, scratch) {
  scratch.copy(point).applyMatrix4(toLocal);
  const dx = Math.max(box.min.x - scratch.x, scratch.x - box.max.x);
  const dz = Math.max(box.min.z - scratch.z, scratch.z - box.max.z);
  return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
}

/** Flattens world points onto the resting camera's picture plane, in world units. */
function pictureOf(camera) {
  const az = camera.azimuthDeg * DEG;
  const el = camera.elevationDeg * DEG;
  const toCamera = new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
  const right = new Vector3(0, 1, 0).cross(toCamera).normalize();
  const up = toCamera.clone().cross(right).normalize();
  return (point) => [point.dot(right), point.dot(up)];
}

function convexHull(points) {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (pts) => {
    const chain = [];
    for (const p of pts) {
      while (chain.length >= 2 && cross(chain.at(-2), chain.at(-1), p) <= 0) chain.pop();
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return half(sorted).concat(half(sorted.reverse()));
}

/** Distance from a 2D point to a convex outline (counter-clockwise); negative when inside. */
function outlineDistance(p, outline) {
  let inside = true;
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    if (ex * (p[1] - a[1]) - ey * (p[0] - a[0]) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey));
  }
  return inside ? -best : best;
}

/** The outline each shown solid of the actor draws in the picture (one convex outline apiece). */
function outlinesOf(actor, picture) {
  const outlines = [];
  const vertex = new Vector3();
  eachShownSolid(actor, (mesh) => {
    const position = mesh.geometry.attributes.position;
    const points = [];
    for (let i = 0; i < position.count; i++) {
      points.push(picture(vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)));
    }
    outlines.push(convexHull(points));
  });
  return outlines;
}

function worldSocket({ actor: actorId, socket }) {
  const actor = actors[actorId];
  const { pos, normal } = actor.sockets[socket];
  return {
    pos: pos.clone().applyMatrix4(actor.root.matrixWorld),
    normal: normal.clone().applyQuaternion(actor.root.getWorldQuaternion(new Quaternion())).normalize(),
  };
}

/** One cell at one spread: actors placed, plus every visible cable drawn as dense samples. */
function stage({ sectionId, detailLevel }, spread) {
  const pose = resolveScenePose({ sectionId, detailLevel, spread });
  place(pose);
  const cables = CABLE_IDS.filter((id) => pose.cables[id].opacity > 0).map((id) => {
    const spec = CABLE_SPECS[id];
    const from = worldSocket(spec.from);
    const to = worldSocket(spec.to);
    const curve = createRouteCurve(
      spec.routeKind,
      buildRoutePoints(spec.routeKind, from.pos, from.normal, to.pos, to.normal),
    );
    const samples = [];
    for (let i = 0; i <= SAMPLES; i++) samples.push(curve.getPoint(i / SAMPLES));
    return { id, spec, to, curve, samples };
  });
  const shown = (id) => pose.actors[id].visible;
  return { pose, cables, shown };
}

const plugsInto = (cable, actorId) =>
  cable.spec.from.actor === actorId || cable.spec.to.actor === actorId;

const where = (cell, spread, cable, actorId) =>
  `${cable.id} near ${actorId} in ${cell.sectionId}:${cell.detailLevel} at spread ${spread}`;

/** Runs `check` for every cell at every spread. */
function everyStage(check) {
  for (const spread of SPREADS) {
    for (const cell of CELLS) check(stage(cell, spread), cell, spread);
  }
}

function closestOnDesk(cable, footprint) {
  const scratch = new Vector3();
  let closest = Infinity;
  for (const point of cable.samples) closest = Math.min(closest, planDistance(point, footprint, scratch));
  return closest;
}

function closestInPicture(cable, outlines, picture) {
  let closest = Infinity;
  for (const point of cable.samples) {
    const p = picture(point);
    for (const outline of outlines) closest = Math.min(closest, outlineDistance(p, outline));
  }
  return closest;
}

describe('cable clearance on the real stage', () => {
  it('draws something to check in every cell', () => {
    everyStage(({ cables, shown }, cell) => {
      expect(cables.length, `${cell.sectionId}:${cell.detailLevel}`).toBeGreaterThan(0);
      expect(shown('synth') && shown('computer')).toBe(true);
    });
  });

  it('never runs a cable over the tablet, or within a margin of it, on the desk', () => {
    let checked = 0;
    everyStage(({ cables, shown }, cell, spread) => {
      if (!shown('tablet')) return;
      const footprint = footprintOf(actors.tablet);
      for (const cable of cables) {
        expect(closestOnDesk(cable, footprint), where(cell, spread, cable, 'tablet')).toBeGreaterThan(
          TABLET_PLAN_MARGIN,
        );
        checked += 1;
      }
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('never draws a cable touching the tablet in the picture', () => {
    let checked = 0;
    everyStage(({ pose, cables, shown }, cell, spread) => {
      if (!shown('tablet')) return;
      const picture = pictureOf(pose.camera);
      const outlines = outlinesOf(actors.tablet, picture);
      for (const cable of cables) {
        expect(
          closestInPicture(cable, outlines, picture),
          where(cell, spread, cable, 'tablet'),
        ).toBeGreaterThan(TABLET_PICTURE_MARGIN);
        checked += 1;
      }
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('never runs a cable over a synth, laptop or tablet it does not plug into', () => {
    let checked = 0;
    everyStage(({ cables, shown }, cell, spread) => {
      for (const heroId of HEROES.filter(shown)) {
        const footprint = footprintOf(actors[heroId]);
        for (const cable of cables) {
          if (plugsInto(cable, heroId) || KNOWN_DRAPES.has(`${cable.id}>${heroId}`)) continue;
          expect(closestOnDesk(cable, footprint), where(cell, spread, cable, heroId)).toBeGreaterThan(0);
          checked += 1;
        }
      }
    });
    expect(checked).toBeGreaterThan(0);
  });

  it('runs the audio cable round the laptop, never across it', () => {
    let checked = 0;
    everyStage(({ pose, cables }, cell, spread) => {
      const audio = cables.find((cable) => cable.id === 'audioDirect');
      if (!audio) return;
      const onDesk = closestOnDesk(audio, footprintOf(actors.computer));
      expect(onDesk, where(cell, spread, audio, 'computer')).toBeGreaterThan(AUDIO_LAPTOP_MARGIN);
      const picture = pictureOf(pose.camera);
      const inPicture = closestInPicture(audio, outlinesOf(actors.computer, picture), picture);
      expect(inPicture, `picture: ${where(cell, spread, audio, 'computer')}`).toBeGreaterThan(0);
      checked += 1;
    });
    // "In your studio" for each of the three scenarios, at every spread.
    expect(checked).toBe(3 * SPREADS.length);
  });

  it('keeps the audio cable off the DAW monitor', () => {
    let checked = 0;
    everyStage(({ pose, cables, shown }, cell, spread) => {
      const audio = cables.find((cable) => cable.id === 'audioDirect');
      if (!audio || !shown('workstation')) return;
      const onDesk = closestOnDesk(audio, footprintOf(actors.workstation));
      expect(onDesk, where(cell, spread, audio, 'workstation')).toBeGreaterThan(AUDIO_DAW_PLAN_MARGIN);
      const picture = pictureOf(pose.camera);
      const inPicture = closestInPicture(audio, outlinesOf(actors.workstation, picture), picture);
      expect(inPicture, `picture: ${where(cell, spread, audio, 'workstation')}`).toBeGreaterThan(
        AUDIO_DAW_PICTURE_MARGIN,
      );
      checked += 1;
    });
    expect(checked).toBe(SPREADS.length);
  });

  it('brings the audio plug square into the speakers', () => {
    everyStage(({ cables }, cell, spread) => {
      const audio = cables.find((cable) => cable.id === 'audioDirect');
      if (!audio) return;
      // The plug points along the cable's last tangent; the socket's normal points back out at it.
      const skewDeg = Math.acos(Math.min(1, -audio.curve.getTangent(1).dot(audio.to.normal))) / DEG;
      expect(skewDeg, where(cell, spread, audio, 'audio')).toBeLessThan(8);
    });
  });
});
