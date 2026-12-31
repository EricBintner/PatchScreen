import gsap from 'gsap';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveScenePose } from '../../sceneState.js';
import { createSetupEngine } from '../createSetupEngine.js';

// jsdom has no WebGL: swap the renderer for one that only remembers what it was handed, and the
// texture loader for one that answers at once.
const gl = vi.hoisted(() => ({ camera: null, scene: null, loads: [] }));
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal();
  class WebGLRenderer {
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render(scene, camera) {
      gl.scene = scene;
      gl.camera = camera;
    }
    dispose() {}
  }
  class TextureLoader {
    load(url, onLoad) {
      gl.loads.push(url);
      const texture = new actual.Texture();
      onLoad?.(texture);
      return texture;
    }
  }
  return { ...actual, WebGLRenderer, TextureLoader };
});

const RAD2DEG = 180 / Math.PI;

/** Where the last rendered camera sat around the pose's target, in degrees. */
function cameraAngles(pose) {
  const [tx, ty, tz] = pose.camera.target;
  const { x, y, z } = gl.camera.position;
  const dx = x - tx;
  const dy = y - ty;
  const dz = z - tz;
  return {
    azimuthDeg: Math.atan2(dx, dz) * RAD2DEG,
    elevationDeg: Math.atan2(dy, Math.hypot(dx, dz)) * RAD2DEG,
  };
}

/** Jump every running tween to the same point of its run, so a frame can be read mid-ease. */
function seekTweens(progress) {
  for (const tween of gsap.globalTimeline.getChildren(true, true, false)) tween.progress(progress);
}

describe('setup engine camera', () => {
  let engine;
  let getContext;

  const flat = resolveScenePose({ sectionId: 'one-synth', detailLevel: 'connect' });
  // Same camera as `flat`, so any difference between the two comes from the orbit offset alone.
  const orbiting = { ...flat, orbiting: true };

  function mount({ reducedMotion }) {
    engine = createSetupEngine({ canvas: document.createElement('canvas'), reducedMotion });
    engine.resize(800, 450, 1);
    return engine;
  }

  /** Renders one frame synchronously (resize does, once a pose is set). */
  const renderFrame = () => engine.resize(800, 450, 1);

  beforeEach(() => {
    gl.camera = null;
    // Label plaques are drawn to 2D canvases, which jsdom cannot do: accept and ignore every call.
    const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
    getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  });

  afterEach(() => {
    engine?.dispose();
    engine = null;
    getContext.mockRestore();
  });

  it('adds the orbit offset to the camera whether or not the pose is orbiting', () => {
    mount({ reducedMotion: true });
    engine.setPose(flat, { immediate: true });
    const rest = cameraAngles(flat);
    expect(rest.azimuthDeg).toBeCloseTo(flat.camera.azimuthDeg, 4);
    expect(rest.elevationDeg).toBeCloseTo(flat.camera.elevationDeg, 4);

    engine.setOrbitOffset({ yawDeg: 20, pitchDeg: 10 });
    const turned = cameraAngles(flat);
    expect(turned.azimuthDeg).toBeCloseTo(rest.azimuthDeg + 20, 4);
    expect(turned.elevationDeg).toBeCloseTo(rest.elevationDeg + 10, 4);

    engine.setOrbitOffset({ yawDeg: 0, pitchDeg: 0 });
    expect(cameraAngles(flat).azimuthDeg).toBeCloseTo(rest.azimuthDeg, 4);
  });

  it('clamps the orbit offset to ±40° of yaw and ±24° of pitch', () => {
    mount({ reducedMotion: true });
    engine.setPose(orbiting, { immediate: true });
    const rest = cameraAngles(orbiting);

    engine.setOrbitOffset({ yawDeg: 90, pitchDeg: 90 });
    expect(cameraAngles(orbiting).azimuthDeg).toBeCloseTo(rest.azimuthDeg + 40, 4);
    expect(cameraAngles(orbiting).elevationDeg).toBeCloseTo(rest.elevationDeg + 24, 4);

    engine.setOrbitOffset({ yawDeg: -90, pitchDeg: -10 });
    expect(cameraAngles(orbiting).azimuthDeg).toBeCloseTo(rest.azimuthDeg - 40, 4);
    expect(cameraAngles(orbiting).elevationDeg).toBeCloseTo(rest.elevationDeg - 10, 4);
  });

  it('eases the view back when orbit ends instead of snapping', () => {
    mount({ reducedMotion: false });
    engine.setPose(orbiting, { immediate: true });
    const rest = cameraAngles(orbiting);

    engine.setOrbitOffset({ yawDeg: 20, pitchDeg: 0 });
    seekTweens(1);
    renderFrame();
    expect(cameraAngles(orbiting).azimuthDeg).toBeCloseTo(rest.azimuthDeg + 20, 4);

    // What SetupCanvas does on "Reset view": the flat pose, then the offset back to zero.
    engine.setPose(flat);
    engine.setOrbitOffset({ yawDeg: 0, pitchDeg: 0 });
    renderFrame();
    expect(cameraAngles(flat).azimuthDeg).toBeCloseTo(rest.azimuthDeg + 20, 1);

    seekTweens(0.5);
    renderFrame();
    const midway = cameraAngles(flat).azimuthDeg;
    expect(midway).toBeGreaterThan(rest.azimuthDeg + 0.5);
    expect(midway).toBeLessThan(rest.azimuthDeg + 19.5);

    seekTweens(1);
    renderFrame();
    expect(cameraAngles(flat).azimuthDeg).toBeCloseTo(rest.azimuthDeg, 4);
  });
});

describe('setup engine app screen and activity', () => {
  let engine;
  let getContext;

  const flat = resolveScenePose({ sectionId: 'one-synth', detailLevel: 'idea' });
  const withApp = { ...flat, screens: { computer: 'app' } };
  const appScreen = () => gl.scene.getObjectByName('laptopAppScreen');

  function mount() {
    engine = createSetupEngine({ canvas: document.createElement('canvas'), reducedMotion: true });
    engine.resize(800, 450, 1);
    return engine;
  }

  beforeEach(() => {
    gl.camera = null;
    gl.scene = null;
    gl.loads = [];
    const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
    getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  });

  afterEach(() => {
    engine?.dispose();
    engine = null;
    getContext.mockRestore();
  });

  it('shows the app image on the laptop only while the pose asks for it', () => {
    mount();
    engine.loadAppScreen('/app-screen.webp');
    engine.loadAppScreen('/app-screen.webp');
    expect(gl.loads).toEqual(['/app-screen.webp']);

    engine.setPose(flat, { immediate: true });
    expect(appScreen().visible).toBe(false);
    expect(appScreen().material.opacity).toBe(0);

    engine.setPose(withApp, { immediate: true });
    expect(appScreen().visible).toBe(true);
    expect(appScreen().material.opacity).toBe(1);
    expect(appScreen().material.map).not.toBeNull();

    engine.setPose(flat, { immediate: true });
    expect(appScreen().visible).toBe(false);
  });

  it('fades the app image in when it arrives, instead of showing it in one frame', () => {
    engine = createSetupEngine({ canvas: document.createElement('canvas'), reducedMotion: false });
    engine.resize(800, 450, 1);
    engine.loadAppScreen('/app-screen.webp');

    engine.setPose(withApp, { immediate: true });
    expect(appScreen().material.opacity).toBe(0);

    seekTweens(0.5);
    engine.setPose(withApp, { immediate: true });
    expect(appScreen().material.opacity).toBeGreaterThan(0);
    expect(appScreen().material.opacity).toBeLessThan(1);

    seekTweens(1);
    engine.setPose(withApp, { immediate: true });
    expect(appScreen().material.opacity).toBe(1);
  });

  it('keeps the drawn panel when no image has loaded', () => {
    mount();
    engine.setPose(withApp, { immediate: true });
    expect(appScreen().visible).toBe(false);
    expect(appScreen().material.opacity).toBe(0);
  });

  it('stops asking for frames while inactive and asks again on return', () => {
    mount();
    engine.setPose(flat, { immediate: true });
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame');
    const caf = vi.spyOn(globalThis, 'cancelAnimationFrame');

    engine.setActive(false);
    engine.setActive(false);
    expect(caf).toHaveBeenCalledTimes(1);
    expect(raf).not.toHaveBeenCalled();

    engine.setActive(true);
    engine.setActive(true);
    expect(raf).toHaveBeenCalledTimes(1);

    raf.mockRestore();
    caf.mockRestore();
  });
});
