import { Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { computeStageSpread, effectiveFrustumHeight } from '../../../scene/sceneState.js';
import { ACTOR_IDS } from '../../../scene/sections.js';
import { createActors } from '../../../scene/webgl/actors.js';
import { createSharedLineUniforms } from '../../../scene/webgl/materials.js';
import { resolveLandingPose } from '../landingPose.js';

/**
 * What the `edit` stop's close-up really shows, checked against where the devices really stand.
 *
 * Every case builds the real actors, places them the way the engine does, and projects their
 * solid parts into the `edit` camera for one shape of the landing's scene region. Nothing here
 * is a hand-copied coordinate: reshape the synth or the laptop and these numbers move with it.
 */

const DEG = Math.PI / 180;
/** Scene-region widths: a 744px-wide landscape window up to the 1440px field's 60%. */
const WIDTHS = [446, 576, 614, 768, 864];
/** Region shapes, from the engine's tallest (0.55) to a wide landscape one. */
const ASPECTS = [0.55, 0.63, 0.7, 0.85, 1, 1.3, 1.65, 2];
/** The synth's solids stay this far below the view's bottom edge, in world units. */
const SYNTH_BELOW_VIEW = 0.02;

let actors;

beforeAll(() => {
  // The readouts draw onto 2D canvases, which jsdom does not have.
  const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  try {
    actors = createActors(createSharedLineUniforms());
  } finally {
    getContext.mockRestore();
  }
});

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

/** World-space corners of every shown solid (flat-fill) mesh of an actor. */
function solidCorners(actor) {
  const points = [];
  const walk = (node) => {
    if (!node.visible) return;
    if (node.isMesh && node.geometry && node.material?.userData?.isFlatFill) {
      node.geometry.computeBoundingBox();
      const { min, max } = node.geometry.boundingBox;
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) points.push(new Vector3(x, y, z).applyMatrix4(node.matrixWorld));
        }
      }
    }
    node.children.forEach(walk);
  };
  walk(actor.root);
  return points;
}

/** The `edit` view for one region shape: its half-extents and a projector into its picture plane. */
function editView(width, aspect) {
  const pose = resolveLandingPose({ stopId: 'edit', spread: computeStageSpread(width), aspect });
  place(pose);
  const { target, azimuthDeg, elevationDeg, frustumHeight } = pose.camera;
  const az = azimuthDeg * DEG;
  const el = elevationDeg * DEG;
  const toCamera = new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
  const right = new Vector3(0, 1, 0).cross(toCamera).normalize();
  const up = toCamera.clone().cross(right).normalize();
  const centre = new Vector3(...target);
  const halfHeight = effectiveFrustumHeight(frustumHeight, aspect) / 2;
  const project = (actor) => solidCorners(actor).map((p) => ({ x: p.clone().sub(centre).dot(right), y: p.clone().sub(centre).dot(up) }));
  return { pose, halfHeight, halfWidth: halfHeight * aspect, project };
}

describe('the edit close-up', () => {
  it('keeps the synth out of the picture at every region shape', () => {
    for (const width of WIDTHS) {
      for (const aspect of ASPECTS) {
        const { halfHeight, project } = editView(width, aspect);
        const synthTop = Math.max(...project(actors.synth).map((p) => p.y));
        expect(synthTop, `region ${width}px wide, aspect ${aspect}`).toBeLessThan(-halfHeight - SYNTH_BELOW_VIEW);
      }
    }
  });

  it('keeps the whole lid in the picture', () => {
    for (const width of WIDTHS) {
      for (const aspect of ASPECTS) {
        const { halfHeight, halfWidth, project } = editView(width, aspect);
        // The lid is everything of the laptop above its hinge, which is the lowest point of the
        // screen plane; the laptop's own top is the lid's top edge.
        const laptop = project(actors.computer);
        const lidTop = Math.max(...laptop.map((p) => p.y));
        const left = Math.min(...laptop.map((p) => p.x));
        const rightEdge = Math.max(...laptop.map((p) => p.x));
        const label = `region ${width}px wide, aspect ${aspect}`;
        expect(lidTop, label).toBeLessThan(halfHeight);
        expect(left, label).toBeGreaterThan(-halfWidth);
        expect(rightEdge, label).toBeLessThan(halfWidth);
      }
    }
  });

  it('aims at the screen centre when the region is wide enough to hide the synth anyway', () => {
    for (const width of WIDTHS) {
      const { pose } = editView(width, 2);
      expect(pose.camera.target[1]).toBeCloseTo(0.62, 6);
    }
  });
});
