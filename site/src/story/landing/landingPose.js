import { effectiveFrustumHeight, resolveScenePose } from '../../scene/sceneState.js';
import { fitAspect } from '../../scene/fitFrames.js';

/** The app picture the laptop shows at the `edit` stop. `site/README.md` says how to retake it. */
export const APP_SCREEN_URL = '/app-screen.webp';

/** The landing page's stops, in story order. */
export const LANDING_STOP_IDS = Object.freeze(['hero', 'sync', 'edit', 'second', 'recall', 'close']);

/** Which `/setup/` scenario each stop shows. Every stop draws it at the `idea` level. */
const SCENARIO = Object.freeze({
  hero: 'one-synth',
  sync: 'one-synth',
  edit: 'one-synth',
  second: 'two-synths',
  recall: 'with-daw',
  close: 'one-synth',
});

/**
 * The laptop's `screen` socket in the laptop's own space (scene/webgl/actors.js). The laptop is
 * not turned in the one-synth scenario, so adding its position gives the world position.
 */
const LAPTOP_SCREEN = Object.freeze([0, 0.62, -0.66]);
/**
 * The resting view is framed for a wide stage; the landing's scene region is nearly square, so
 * one synth and its laptop sit small in it. The `hero` and `close` stops show this fraction of
 * the resting view's height.
 */
const HERO_ZOOM = 0.74;
/** How far the `sync` stop pushes in, as a fraction of the resting view's height. */
const SYNC_ZOOM = 0.54;
/** Height the `sync` camera aims at, between the synth's panel and the laptop screen. */
const SYNC_TARGET_Y = 0.45;
/** Square on the laptop lid, which leans back 19.5°, with the 1.62 × 1.04 lid filling the view. */
const EDIT_CAMERA = Object.freeze({ azimuthDeg: 4, elevationDeg: 19, frustumHeight: 1.2 });
/**
 * The part of the synth that reaches highest in the `edit` view, in the synth's own space: its
 * height and its distance behind the synth's centre. Measured from the built actor;
 * editFraming.test.js projects the real synth and fails if this stops being true.
 */
const SYNTH_HIGH_POINT = Object.freeze({ y: 0.44, z: -0.446 });
/** The synth stays at least this far below the bottom of the `edit` view (its outlines are thick). */
const EDIT_BOTTOM_MARGIN = 0.06;

/**
 * How far above the screen's centre the `edit` camera aims. A tall scene region shows more
 * height (effectiveFrustumHeight), enough to bring the synth in front of the laptop into the
 * bottom of the view; lifting the aim by the overshoot keeps it out. The laptop's hinge is
 * above the synth in the view, so the lid never leaves with it.
 */
function editTargetLift(screen, synthPosition, aspect) {
  if (!(aspect > 0)) return 0;
  const azimuth = (EDIT_CAMERA.azimuthDeg * Math.PI) / 180;
  const elevation = (EDIT_CAMERA.elevationDeg * Math.PI) / 180;
  const halfHeight = effectiveFrustumHeight(EDIT_CAMERA.frustumHeight, aspect) / 2;
  // How far below the screen's centre the synth's highest point sits in the picture.
  const below =
    (screen[1] - SYNTH_HIGH_POINT.y) * Math.cos(elevation) +
    (synthPosition[2] + SYNTH_HIGH_POINT.z - screen[2]) * Math.cos(azimuth) * Math.sin(elevation);
  return Math.max(0, halfHeight - below + EDIT_BOTTOM_MARGIN) / Math.cos(elevation);
}

export function landingScenario(stopId) {
  return SCENARIO[stopId] ?? SCENARIO.hero;
}

/**
 * Pure scene pose for one landing stop: a `/setup/` cell with the camera, chips and screen
 * content the stop needs. Devices and cables are never touched, so nothing moves between
 * stops that share a scenario except the camera.
 *  - stopId: one of LANDING_STOP_IDS (anything else is the hero)
 *  - spread: 0..1.25 desk spacing from the stage width (computeStageSpread)
 *  - aspect: the scene region's width / height; only the `edit` view depends on it
 */
export function resolveLandingPose({ stopId, spread = 0, aspect = 16 / 9 } = {}) {
  const id = Object.hasOwn(SCENARIO, stopId) ? stopId : 'hero';
  const base = resolveScenePose({ sectionId: SCENARIO[id], detailLevel: 'idea', spread });
  const pose = { ...base, stopId: id, screens: { computer: 'panel' } };

  if (id === 'sync' || id === 'edit') {
    const [cx, , cz] = base.actors.computer.position;
    const screen = [cx + LAPTOP_SCREEN[0], LAPTOP_SCREEN[1], cz + LAPTOP_SCREEN[2]];
    if (id === 'sync') {
      const [sx, , sz] = base.actors.synth.position;
      pose.camera = {
        ...base.camera,
        target: [(sx + screen[0]) / 2, SYNC_TARGET_Y, (sz + screen[2]) / 2],
        frustumHeight: base.camera.frustumHeight * SYNC_ZOOM,
      };
    } else {
      pose.camera = {
        ...base.camera,
        target: [screen[0], screen[1] + editTargetLift(screen, base.actors.synth.position, aspect), screen[2]],
        ...EDIT_CAMERA,
      };
      pose.callouts = [];
      pose.screens = { computer: 'app' };
    }
  }

  if (id === 'hero' || id === 'close') {
    pose.camera = { ...base.camera, frustumHeight: base.camera.frustumHeight * HERO_ZOOM };
  }
  if (id === 'second') pose.wifiLink = { ...base.wifiLink, active: true };
  if (id === 'close') pose.callouts = [];

  return pose;
}

/**
 * Width over height of a stop's still once fitted to its drawing, so the stacked page's box can
 * hug the picture on a phone. The `edit` stop's still is the app close-up, drawn to its own sheet.
 */
export function stillAspect(stopId) {
  return stopId === 'edit' ? 640 / 420 : fitAspect(landingScenario(stopId));
}
