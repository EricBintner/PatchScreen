import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeStageSpread, resolveScenePose } from '../../scene/sceneState.js';

// The canvas needs WebGL; these tests watch what the stage shows around it and what it is given.
const canvas = vi.hoisted(() => ({ props: null }));
vi.mock('../SetupCanvas.jsx', () => ({
  SetupCanvas: (props) => {
    canvas.props = props;
    return <div data-canvas="" />;
  },
}));

describe('SetupGuide (loading the scene)', () => {
  let SetupGuide;
  let host;
  let root;
  let size;
  let observers;

  const render = () => act(() => root.render(<SetupGuide />));
  const stage = () => host.querySelector('[data-setup-stage]');

  beforeAll(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // No query matches: motion is allowed, so the page draws the WebGL scene.
    vi.stubGlobal('matchMedia', (query) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    vi.stubGlobal('scrollTo', vi.fn());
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
    ({ SetupGuide } = await import('../SetupGuide.jsx'));
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    canvas.props = null;
    observers = [];
    size = { width: 849, height: 736 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      left: 0,
      top: 0,
      right: size.width,
      bottom: size.height,
      ...size,
    }));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('starts the scene with the stage already measured, so it is never drawn and then moved', () => {
    render();
    const spread = Math.round(computeStageSpread(849) * 50) / 50;
    expect(spread).toBeGreaterThan(0);
    expect(canvas.props.pose).toEqual(
      resolveScenePose({ sectionId: 'one-synth', detailLevel: 'idea', orbitActive: false, spread }),
    );
  });

  it('draws nothing on the stage before it has a size: neither the scene nor the flat drawing', () => {
    size = { width: 0, height: 0 };
    render();
    expect(canvas.props).toBeNull();
    expect(stage().querySelector('svg[data-cell]')).toBeNull();
    // The controls are there all the same.
    expect(stage().querySelectorAll('button').length).toBeGreaterThan(0);

    act(() => {
      for (const callback of observers) callback([{ contentRect: { width: 849, height: 736 } }]);
    });
    expect(canvas.props.pose.sectionId).toBe('one-synth');
  });

  it('shows the flat drawing if the scene fails', () => {
    render();
    act(() => canvas.props.onError(new Error('no WebGL')));
    expect(host.querySelector('[data-canvas]')).toBeNull();
    expect(stage().querySelector('svg[data-cell="one-synth:idea"]')).not.toBeNull();
  });
});
