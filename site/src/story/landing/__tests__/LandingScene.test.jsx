import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeStageSpread } from '../../../scene/sceneState.js';
import { LandingScene } from '../LandingScene.jsx';
import { resolveLandingPose } from '../landingPose.js';

// The canvas needs WebGL; these tests watch what the region shows around it and what it is given.
const canvas = vi.hoisted(() => ({ props: null }));
vi.mock('../../../scene/SceneCanvas', () => ({
  SceneCanvas: (props) => {
    canvas.props = props;
    return <div data-canvas="" />;
  },
}));

describe('LandingScene', () => {
  let host;
  let root;
  let size;
  let observers;

  const render = (stopId = 'hero') =>
    act(() => {
      root.render(<LandingScene stopId={stopId} />);
    });
  const resizeTo = (width, height) =>
    act(() => {
      size = { width, height };
      for (const callback of observers) callback([{ contentRect: { width, height } }]);
    });
  const region = () => host.querySelector('[data-landing-scene]');
  const still = () => host.querySelector('svg');
  const canvasLayer = () => host.querySelector('[data-canvas]')?.parentElement ?? null;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    canvas.props = null;
    size = { width: 768, height: 736 };
    observers = [];
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      left: 0,
      top: 0,
      right: size.width,
      bottom: size.height,
      ...size,
    }));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback) {
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows no drawing while the scene loads, so nothing stands where the scene will not', () => {
    render();
    expect(region()).not.toBeNull();
    expect(still()).toBeNull();
    expect(canvasLayer().className).toContain('opacity-0');
  });

  it('hands the scene its measured pose from the start', () => {
    render();
    const spread = Math.round(computeStageSpread(768) * 50) / 50;
    expect(spread).toBeGreaterThan(0);
    expect(canvas.props.pose).toEqual(resolveLandingPose({ stopId: 'hero', spread, aspect: 1.05 }));
  });

  it('does not start the scene before its region has a size', () => {
    size = { width: 0, height: 0 };
    render();
    expect(canvas.props).toBeNull();
    expect(still()).toBeNull();

    resizeTo(768, 736);
    expect(canvas.props.pose.stopId).toBe('hero');
  });

  it('fades the scene in once it has drawn, with no still behind it', async () => {
    render();
    act(() => canvas.props.onReady());
    const layer = canvasLayer();
    expect(layer.className).not.toContain('opacity-0');
    expect(layer.style.opacity).toBe('0');
    expect(still()).toBeNull();

    await vi.waitFor(() => expect(layer.style.opacity).toBe(''), { timeout: 2000 });
  });

  it('fades by script, so the pin moving the stage in the document cannot cut the fade short', async () => {
    render();
    act(() => canvas.props.onReady());
    const layer = canvasLayer();
    // A CSS transition is cancelled when its element leaves the document, even for an instant.
    expect(layer.className).not.toContain('transition');

    await vi.waitFor(() => expect(Number(layer.style.opacity)).toBeGreaterThan(0));
    const parent = host.parentElement;
    parent.removeChild(host);
    parent.appendChild(host);
    expect(Number(layer.style.opacity)).toBeLessThan(1);

    await vi.waitFor(() => expect(layer.style.opacity).toBe(''), { timeout: 2000 });
  });

  it('shows the stop still instead if the scene fails', () => {
    render('recall');
    act(() => canvas.props.onError(new Error('no WebGL')));
    expect(host.querySelector('[data-canvas]')).toBeNull();
    expect(still()).not.toBeNull();
    expect(host.querySelector('[data-cell="with-daw:idea"]')).not.toBeNull();
  });

  it('names the picture once, on the region', () => {
    render();
    expect(region().getAttribute('role')).toBe('img');
    expect(region().getAttribute('aria-label')).toContain('PatchScreen setup drawing');
  });
});
