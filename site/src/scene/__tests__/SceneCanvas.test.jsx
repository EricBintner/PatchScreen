import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneCanvas } from '../SceneCanvas.jsx';

// The real engine needs WebGL; these tests only watch what the wrapper asks of it.
const engine = vi.hoisted(() => ({
  setPose: vi.fn(),
  setOrbitOffset: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  loadAppScreen: vi.fn(),
  setActive: vi.fn(),
  drawNow: vi.fn(),
}));
vi.mock('../webgl/createSetupEngine.js', () => ({ createSetupEngine: () => engine }));

const poseA = { sectionId: 'one-synth', detailLevel: 'idea', tag: 'a' };
const poseB = { sectionId: 'two-synths', detailLevel: 'idea', tag: 'b' };

describe('SceneCanvas', () => {
  let host;
  let root;

  const render = (props) =>
    act(async () => {
      root.render(<SceneCanvas {...props} />);
    });
  const mounted = () => vi.waitFor(() => expect(engine.setPose).toHaveBeenCalled());

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom has no matchMedia; the wrapper asks it about reduced motion before building the engine.
    window.matchMedia = (query) => ({ matches: false, media: query });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    for (const fn of Object.values(engine)) fn.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('starts the engine and snaps to the first pose', async () => {
    await render({ pose: poseA, poseKey: 'a', ariaLabel: 'A drawing' });
    await mounted();
    expect(engine.setPose).toHaveBeenCalledTimes(1);
    expect(engine.setPose).toHaveBeenCalledWith(poseA, { immediate: true });
    expect(host.querySelector('canvas').getAttribute('aria-label')).toBe('A drawing');
  });

  it('eases to a pose with a new key and snaps to one with the same key', async () => {
    await render({ pose: poseA, poseKey: 'a' });
    await mounted();
    engine.setPose.mockClear();

    await render({ pose: poseB, poseKey: 'b' });
    expect(engine.setPose).toHaveBeenLastCalledWith(poseB);

    const resized = { ...poseB, spread: 0.5 };
    await render({ pose: resized, poseKey: 'b' });
    expect(engine.setPose).toHaveBeenLastCalledWith(resized, { immediate: true });
  });

  it('hands the engine and the container to its parent, and disposes on unmount', async () => {
    const onEngine = vi.fn();
    const containerRef = { current: null };
    await render({ pose: poseA, poseKey: 'a', onEngine, containerRef });
    await mounted();
    expect(onEngine).toHaveBeenLastCalledWith(engine);
    expect(containerRef.current).toBe(host.firstElementChild);

    act(() => root.unmount());
    expect(engine.dispose).toHaveBeenCalledTimes(1);
    expect(onEngine).toHaveBeenLastCalledWith(null);
    root = createRoot(host);
  });

  it('drops the sheet colour and corner ticks when it is not framed', async () => {
    await render({ pose: poseA, poseKey: 'a' });
    await mounted();
    expect(host.firstElementChild.className).toContain('bg-canvas');
    expect(host.querySelectorAll('span.border-t').length).toBe(2);

    await render({ pose: poseA, poseKey: 'a', framed: false });
    expect(host.firstElementChild.className).not.toContain('bg-canvas');
    expect(host.querySelectorAll('span.border-t').length).toBe(0);
  });

  it('reports its first frame once and asks for the app image when given one', async () => {
    const onReady = vi.fn();
    await render({ pose: poseA, poseKey: 'a', onReady, appScreenUrl: '/app-screen.webp' });
    await mounted();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(engine.loadAppScreen).toHaveBeenCalledWith('/app-screen.webp');

    await render({ pose: poseB, poseKey: 'b', onReady, appScreenUrl: '/app-screen.webp' });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(engine.loadAppScreen).toHaveBeenCalledTimes(1);
  });

  it('draws the first pose before it says it is ready, so nothing is revealed empty', async () => {
    const onReady = vi.fn();
    await render({ pose: poseA, poseKey: 'a', onReady });
    await mounted();
    expect(engine.drawNow).toHaveBeenCalledTimes(1);
    const order = (fn) => fn.mock.invocationCallOrder[0];
    expect(order(engine.setPose)).toBeLessThan(order(engine.drawNow));
    expect(order(engine.drawNow)).toBeLessThan(order(onReady));
  });

  it('keeps its drawing hidden until the engine has drawn, then fades it in by script', async () => {
    const drawing = () => host.querySelector('[data-scene-drawing]');
    act(() => {
      root.render(<SceneCanvas pose={poseA} poseKey="a" />);
    });
    // The engine has not arrived yet: the canvas and the chips are there, and not on show.
    expect(engine.setPose).not.toHaveBeenCalled();
    expect(drawing().className).toContain('opacity-0');
    expect(drawing().contains(host.querySelector('canvas'))).toBe(true);
    expect(drawing().querySelectorAll('[data-vis]').length).toBeGreaterThan(0);

    await act(async () => {
      await mounted();
    });
    await vi.waitFor(() => expect(drawing().className).not.toContain('opacity-0'));
    // A CSS transition is cancelled when the pinned stage is moved in the document.
    expect(drawing().className).not.toContain('transition');
    await vi.waitFor(() => expect(drawing().style.opacity).toBe(''), { timeout: 2000 });
  });

  it('leaves the sheet and whatever its parent put on the stage on show while it loads', () => {
    act(() => {
      root.render(
        <SceneCanvas pose={poseA} poseKey="a">
          <button type="button">Reset view</button>
        </SceneCanvas>,
      );
    });
    const drawing = host.querySelector('[data-scene-drawing]');
    expect(drawing.contains(host.querySelector('button'))).toBe(false);
    expect(drawing.contains(host.querySelector('span.border-t'))).toBe(false);
  });

  it('asks for no image when none is given', async () => {
    await render({ pose: poseA, poseKey: 'a' });
    await mounted();
    expect(engine.loadAppScreen).not.toHaveBeenCalled();
  });

  it('pauses the engine while the stage is off screen, when asked to', async () => {
    const io = { callback: null, observed: null, disconnected: false };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback) {
          io.callback = callback;
        }
        observe(el) {
          io.observed = el;
        }
        disconnect() {
          io.disconnected = true;
        }
      },
    );

    await render({ pose: poseA, poseKey: 'a', pauseOffscreen: true });
    await mounted();
    expect(io.observed).toBe(host.firstElementChild);

    io.callback([{ isIntersecting: false }]);
    expect(engine.setActive).toHaveBeenLastCalledWith(false);
    io.callback([{ isIntersecting: true }]);
    expect(engine.setActive).toHaveBeenLastCalledWith(true);

    // Turning the option off while off screen must not leave the engine paused.
    io.callback([{ isIntersecting: false }]);
    await render({ pose: poseA, poseKey: 'a', pauseOffscreen: false });
    expect(io.disconnected).toBe(true);
    expect(engine.setActive).toHaveBeenLastCalledWith(true);

    vi.unstubAllGlobals();
  });

  it('hides an unlabelled canvas from assistive tech', async () => {
    await render({ pose: poseA, poseKey: 'a', ariaLabel: 'A drawing' });
    await mounted();
    expect(host.querySelector('canvas').hasAttribute('aria-hidden')).toBe(false);

    await render({ pose: poseA, poseKey: 'a' });
    expect(host.querySelector('canvas').getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('canvas').hasAttribute('aria-label')).toBe(false);
  });
});
