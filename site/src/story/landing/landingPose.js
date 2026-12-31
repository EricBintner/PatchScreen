import { resolveScenePose } from '../../scene/sceneState.js';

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
/** How far the `sync` stop pushes in: its view is this fraction of the resting view's height. */
const SYNC_ZOOM = 0.62;
/** Height the `sync` camera aims at, between the synth's panel and the laptop screen. */
const SYNC_TARGET_Y = 0.45;
/** Square on the laptop lid, which leans back 19.5°, with the 1.62 × 1.04 lid filling the view. */
const EDIT_CAMERA = Object.freeze({ azimuthDeg: 4, elevationDeg: 19, frustumHeight: 1.2 });

export function landingScenario(stopId) {
  return SCENARIO[stopId] ?? SCENARIO.hero;
}

/**
 * Pure scene pose for one landing stop: a `/setup/` cell with the camera, chips and screen
 * content the stop needs. Devices and cables are never touched, so nothing moves between
 * stops that share a scenario except the camera.
 *  - stopId: one of LANDING_STOP_IDS (anything else is the hero)
 *  - spread: 0..1.25 desk spacing from the stage width (computeStageSpread)
 */
export function resolveLandingPose({ stopId, spread = 0 } = {}) {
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
      pose.camera = { ...base.camera, target: screen, ...EDIT_CAMERA };
      pose.callouts = [];
      pose.screens = { computer: 'app' };
    }
  }

  if (id === 'second') pose.wifiLink = { ...base.wifiLink, active: true };
  if (id === 'close') pose.callouts = [];

  return pose;
}
