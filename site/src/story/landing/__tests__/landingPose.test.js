import { describe, expect, it } from 'vitest';
import { resolveScenePose } from '../../../scene/sceneState.js';
import { APP_SCREEN_URL, LANDING_STOP_IDS, landingScenario, resolveLandingPose } from '../landingPose.js';

const SPREADS = [0, 0.35, 0.75, 1.25];
const at = (stopId, spread) => resolveLandingPose({ stopId, spread });
const litCables = (pose) =>
  Object.entries(pose.cables)
    .filter(([, cable]) => cable.opacity > 0)
    .map(([id]) => id)
    .sort();

describe('resolveLandingPose', () => {
  it('names six stops in story order and one app picture', () => {
    expect([...LANDING_STOP_IDS]).toEqual(['hero', 'sync', 'edit', 'second', 'recall', 'close']);
    expect(APP_SCREEN_URL).toBe('/app-screen.webp');
  });

  it('resolves every stop to a finite camera, and an unknown stop to the hero', () => {
    for (const spread of SPREADS) {
      for (const stopId of LANDING_STOP_IDS) {
        const pose = at(stopId, spread);
        expect(pose.stopId).toBe(stopId);
        const { target, azimuthDeg, elevationDeg, distance, frustumHeight } = pose.camera;
        for (const n of [...target, azimuthDeg, elevationDeg, distance, frustumHeight]) {
          expect(Number.isFinite(n)).toBe(true);
        }
      }
      expect(at('nope', spread)).toEqual(at('hero', spread));
      expect(resolveLandingPose({ spread })).toEqual(at('hero', spread));
    }
  });

  it('never moves a device between stops that share a scenario', () => {
    for (const spread of SPREADS) {
      for (const stopId of LANDING_STOP_IDS) {
        const base = resolveScenePose({ sectionId: landingScenario(stopId), detailLevel: 'idea', spread });
        const pose = at(stopId, spread);
        expect(pose.actors).toEqual(base.actors);
        expect(pose.cables).toEqual(base.cables);
      }
    }
  });

  it('shows the real app at the edit stop and nowhere else', () => {
    for (const stopId of LANDING_STOP_IDS) {
      expect(at(stopId, 0.75).screens.computer).toBe(stopId === 'edit' ? 'app' : 'panel');
    }
  });

  it('draws one direct cable per synth and nothing else', () => {
    for (const spread of SPREADS) {
      for (const stopId of LANDING_STOP_IDS) {
        const multi = landingScenario(stopId) !== 'one-synth';
        expect(litCables(at(stopId, spread))).toEqual(multi ? ['midi2Direct', 'midiDirect'] : ['midiDirect']);
      }
    }
  });

  it('shows the DAW only at the recall stop, as a half-strength ghost with no cable', () => {
    for (const stopId of LANDING_STOP_IDS) {
      const pose = at(stopId, 0.75);
      expect(pose.actors.workstation.opacity).toBe(stopId === 'recall' ? 0.5 : 0);
      expect(pose.cables.dawVirtual.opacity).toBe(0);
      expect(pose.actors.audio.visible).toBe(false);
      expect(pose.actors.largeKeys2.visible).toBe(false);
    }
  });

  it('turns the Wi-Fi link on at the second-synth stop only', () => {
    for (const stopId of LANDING_STOP_IDS) {
      expect(at(stopId, 0.75).wifiLink.active).toBe(stopId === 'second');
    }
    expect(at('second', 0.75).wifiLink.toActor).toBe('tablet');
  });

  it('opens and closes on the same view, and pushes in without turning for the sync stop', () => {
    for (const spread of SPREADS) {
      const hero = at('hero', spread);
      const sync = at('sync', spread);
      expect(at('close', spread).camera).toEqual(hero.camera);
      expect(sync.camera.azimuthDeg).toBe(hero.camera.azimuthDeg);
      expect(sync.camera.elevationDeg).toBe(hero.camera.elevationDeg);
      expect(sync.camera.frustumHeight).toBeLessThan(hero.camera.frustumHeight);
    }
  });

  it('squares the edit camera on the laptop screen and labels only what each stop needs', () => {
    for (const spread of SPREADS) {
      const edit = at('edit', spread);
      const [cx, , cz] = edit.actors.computer.position;
      expect(edit.camera.target[0]).toBeCloseTo(cx, 6);
      expect(edit.camera.target[1]).toBeCloseTo(0.62, 6);
      expect(edit.camera.target[2]).toBeCloseTo(cz - 0.66, 6);
      expect(edit.camera.perspFactor).toBe(0);
    }
    // A tall region shows more height, so the aim rises: never on a wide region, and never less
    // as the region gets taller. (editFraming.test.js checks what that keeps out of the picture.)
    const editY = (aspect) => resolveLandingPose({ stopId: 'edit', spread: 0.75, aspect }).camera.target[1];
    expect(editY(2)).toBeCloseTo(0.62, 6);
    expect(editY(1.65)).toBeCloseTo(0.62, 6);
    const tall = [1, 0.85, 0.7, 0.55].map(editY);
    for (let i = 1; i < tall.length; i++) expect(tall[i]).toBeGreaterThanOrEqual(tall[i - 1]);
    expect(tall[0]).toBeGreaterThanOrEqual(0.62);
    expect(tall[tall.length - 1]).toBeGreaterThan(0.62);
    expect(resolveLandingPose({ stopId: 'hero', aspect: 0.85 })).toEqual(resolveLandingPose({ stopId: 'hero' }));
    const ids = (stopId) => at(stopId, 0.75).callouts.map((c) => c.id);
    expect(ids('hero')).toEqual(['screen-a', 'lcd-a']);
    expect(ids('sync')).toEqual(['screen-a', 'lcd-a']);
    expect(ids('edit')).toEqual([]);
    expect(ids('second')).toEqual(['screen-a', 'screen-b']);
    expect(ids('recall')).toEqual(['screen-a', 'screen-b', 'daw']);
    expect(ids('close')).toEqual([]);
  });
});
