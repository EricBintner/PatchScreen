import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupCanvas } from '../SetupCanvas.jsx';
import { DRAG_START_PX, classifyDragStart } from '../orbitGesture.js';
import { SECTIONS } from '../../scene/sections.js';

// The real engine needs WebGL; these tests only watch what the wrapper asks of it.
const engine = vi.hoisted(() => ({
  setPose: vi.fn(),
  setOrbitOffset: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock('../../scene/webgl/createSetupEngine.js', () => ({ createSetupEngine: () => engine }));

const LENIS_ATTR = 'data-lenis-prevent-touch';

function makePose(overrides = {}) {
  return { sectionId: 'one-synth', detailLevel: 'connect', orbiting: false, ...overrides };
}

describe('classifyDragStart', () => {
  it('waits until the pointer has moved 6px', () => {
    expect(DRAG_START_PX).toBe(6);
    expect(classifyDragStart({ dx: 0, dy: 0, pointerType: 'mouse' })).toBe('wait');
    expect(classifyDragStart({ dx: 5, dy: 0, pointerType: 'mouse' })).toBe('wait');
    expect(classifyDragStart({ dx: 3, dy: -4, pointerType: 'touch' })).toBe('wait');
    expect(classifyDragStart({ dx: 0, dy: 5.9, pointerType: 'touch' })).toBe('wait');
  });

  it('treats a mostly vertical touch as a page scroll', () => {
    expect(classifyDragStart({ dx: 2, dy: 9, pointerType: 'touch' })).toBe('scroll');
    expect(classifyDragStart({ dx: -5, dy: -6, pointerType: 'touch' })).toBe('scroll');
  });

  it('orbits on a horizontal touch and on any mouse or pen drag', () => {
    expect(classifyDragStart({ dx: 9, dy: 2, pointerType: 'touch' })).toBe('orbit');
    expect(classifyDragStart({ dx: -6, dy: 6, pointerType: 'touch' })).toBe('orbit');
    expect(classifyDragStart({ dx: 0, dy: 6, pointerType: 'mouse' })).toBe('orbit');
    expect(classifyDragStart({ dx: 1, dy: -12, pointerType: 'pen' })).toBe('orbit');
  });
});

describe('SetupCanvas orbit drag', () => {
  let host;
  let root;
  let container;
  let captured;
  let onOrbitStart;
  let onOrbitReset;

  async function mount(pose) {
    await act(async () => {
      root.render(<SetupCanvas pose={pose} onOrbitStart={onOrbitStart} onOrbitReset={onOrbitReset} />);
    });
    await vi.waitFor(() => expect(engine.setPose).toHaveBeenCalled());
    container = host.firstElementChild;
    container.setPointerCapture = vi.fn((id) => captured.add(id));
    container.releasePointerCapture = vi.fn((id) => captured.delete(id));
    container.hasPointerCapture = (id) => captured.has(id);
    engine.setOrbitOffset.mockClear();
  }

  function setPose(pose) {
    act(() => {
      root.render(<SetupCanvas pose={pose} onOrbitStart={onOrbitStart} onOrbitReset={onOrbitReset} />);
    });
  }

  function pointer(type, init = {}, target = container) {
    act(() => {
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
          ...init,
        }),
      );
    });
  }

  const lastOffset = () => engine.setOrbitOffset.mock.calls.at(-1)?.[0];

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom has no matchMedia; the wrapper asks it about reduced motion before building the engine.
    window.matchMedia = (query) => ({ matches: false, media: query });
    for (const fn of Object.values(engine)) fn.mockClear();
    captured = new Set();
    onOrbitStart = vi.fn();
    onOrbitReset = vi.fn();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('does not start orbiting on a plain click', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 103, clientY: 101 });
    pointer('pointerup', { clientX: 103, clientY: 101 });

    expect(onOrbitStart).not.toHaveBeenCalled();
    expect(container.setPointerCapture).not.toHaveBeenCalled();
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
    expect(container.hasAttribute(LENIS_ATTR)).toBe(false);
    expect(container.className).toContain('cursor-grab');
    expect(container.className).not.toContain('cursor-grabbing');
  });

  it('starts orbiting once a mouse drag passes the threshold, measured from there', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    expect(onOrbitStart).not.toHaveBeenCalled();

    pointer('pointermove', { clientX: 110, clientY: 100 });
    expect(onOrbitStart).toHaveBeenCalledTimes(1);
    expect(container.setPointerCapture).toHaveBeenCalledWith(1);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(true);
    expect(container.className).toContain('cursor-grabbing');

    pointer('pointermove', { clientX: 160, clientY: 120 });
    expect(lastOffset().yawDeg).toBeCloseTo(-50 * 0.28);
    expect(lastOffset().pitchDeg).toBeCloseTo(20 * 0.22);

    pointer('pointerup', { clientX: 160, clientY: 120 });
    expect(container.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(false);
    expect(container.className).not.toContain('cursor-grabbing');

    engine.setOrbitOffset.mockClear();
    pointer('pointermove', { clientX: 300, clientY: 300 });
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
  });

  it('does not ask to start orbit again when the pose is already orbiting', async () => {
    await mount(makePose({ orbiting: true }));
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 120, clientY: 100 });
    pointer('pointermove', { clientX: 130, clientY: 100 });

    expect(onOrbitStart).not.toHaveBeenCalled();
    expect(lastOffset().yawDeg).toBeCloseTo(-10 * 0.28);
  });

  it('leaves a vertical touch to the page scroll', async () => {
    await mount(makePose());
    const touch = { pointerType: 'touch', pointerId: 7 };
    pointer('pointerdown', { ...touch, clientX: 100, clientY: 100 });
    pointer('pointermove', { ...touch, clientX: 102, clientY: 112 });
    // Disarmed: turning sideways later in the same touch must not start an orbit.
    pointer('pointermove', { ...touch, clientX: 160, clientY: 114 });

    expect(onOrbitStart).not.toHaveBeenCalled();
    expect(container.setPointerCapture).not.toHaveBeenCalled();
    expect(container.hasAttribute(LENIS_ATTR)).toBe(false);
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
  });

  it('orbits on a horizontal touch and frees the scroll again on cancel', async () => {
    await mount(makePose());
    const touch = { pointerType: 'touch', pointerId: 7 };
    pointer('pointerdown', { ...touch, clientX: 100, clientY: 100 });
    pointer('pointermove', { ...touch, clientX: 112, clientY: 103 });

    expect(onOrbitStart).toHaveBeenCalledTimes(1);
    expect(container.setPointerCapture).toHaveBeenCalledWith(7);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(true);

    pointer('pointercancel', touch);
    expect(container.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(false);
    expect(container.className).not.toContain('cursor-grabbing');
  });

  it('never blocks vertical touch panning', async () => {
    await mount(makePose());
    expect(container.style.touchAction).toBe('pan-y');
    setPose(makePose({ detailLevel: 'idea' }));
    expect(container.style.touchAction).toBe('pan-y');
  });

  it('ignores drags away from the connect level', async () => {
    await mount(makePose({ detailLevel: 'studio' }));
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 160, clientY: 100 });

    expect(onOrbitStart).not.toHaveBeenCalled();
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
  });

  it('drops an armed drag if the mouse button was released elsewhere', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 160, clientY: 100, buttons: 0 });
    pointer('pointermove', { clientX: 200, clientY: 100, buttons: 0 });

    expect(onOrbitStart).not.toHaveBeenCalled();
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
  });

  it('keeps the first drag alive until the orbiting pose arrives', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 110, clientY: 100 });
    expect(onOrbitStart).toHaveBeenCalledTimes(1);

    // A fresh pose that is still not orbiting (e.g. a resize) lands before the orbit one.
    setPose(makePose({ spread: 0.2 }));
    pointer('pointermove', { clientX: 130, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-20 * 0.28);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(true);

    setPose(makePose({ orbiting: true }));
    pointer('pointermove', { clientX: 140, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-30 * 0.28);
    expect(container.className).toContain('cursor-grabbing');
  });

  // The engine applies the offset in every pose, so none may be left behind outside orbit.
  it('squares the view up when a drag ends before the orbiting pose ever arrived', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 110, clientY: 100 });
    pointer('pointermove', { clientX: 150, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-40 * 0.28);

    pointer('pointerup', { clientX: 150, clientY: 100 });
    expect(lastOffset()).toEqual({ yawDeg: 0, pitchDeg: 0 });

    // Nothing is left for a later flat pose to undo, and the next drag starts from square.
    engine.setOrbitOffset.mockClear();
    setPose(makePose({ spread: 0.2 }));
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 110, clientY: 100 });
    pointer('pointermove', { clientX: 120, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-10 * 0.28);
  });

  it('keeps the rotation when a drag ends while the pose is orbiting', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 110, clientY: 100 });
    setPose(makePose({ orbiting: true }));
    pointer('pointermove', { clientX: 150, clientY: 100 });
    pointer('pointerup', { clientX: 150, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-40 * 0.28);

    // The next drag carries on from where the last one left the view.
    pointer('pointerdown', { clientX: 200, clientY: 100 });
    pointer('pointermove', { clientX: 210, clientY: 100 });
    pointer('pointermove', { clientX: 220, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-50 * 0.28);
  });

  it('drops an armed drag if a hovering pen comes back without contact', async () => {
    await mount(makePose());
    const pen = { pointerType: 'pen', pointerId: 3 };
    pointer('pointerdown', { ...pen, clientX: 100, clientY: 100 });
    pointer('pointermove', { ...pen, clientX: 160, clientY: 100, buttons: 0 });

    expect(onOrbitStart).not.toHaveBeenCalled();
  });

  it('cancels a live drag when orbit is reset underneath it', async () => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 110, clientY: 100 });
    setPose(makePose({ orbiting: true }));
    pointer('pointermove', { clientX: 150, clientY: 100 });
    expect(lastOffset().yawDeg).toBeCloseTo(-40 * 0.28);

    setPose(makePose({ orbiting: false }));
    expect(lastOffset()).toEqual({ yawDeg: 0, pitchDeg: 0 });
    expect(container.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(false);
    expect(container.className).not.toContain('cursor-grabbing');

    engine.setOrbitOffset.mockClear();
    pointer('pointermove', { clientX: 220, clientY: 100 });
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
    expect(onOrbitStart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the scenario', { sectionId: 'two-synths' }],
    ['the detail level', { detailLevel: 'studio' }],
  ])('cancels a live drag when %s changes', async (_what, change) => {
    await mount(makePose());
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 110, clientY: 100 });
    expect(container.hasAttribute(LENIS_ATTR)).toBe(true);

    setPose(makePose(change));
    expect(container.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(container.hasAttribute(LENIS_ATTR)).toBe(false);
    expect(container.className).not.toContain('cursor-grabbing');

    engine.setOrbitOffset.mockClear();
    pointer('pointermove', { clientX: 220, clientY: 100 });
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();
    expect(onOrbitStart).toHaveBeenCalledTimes(1);
  });

  it('lets a drag begin on the hint, and hides the hint from assistive tech', async () => {
    await mount(makePose());
    const hint = [...container.querySelectorAll('span')].find((el) => el.textContent === 'Drag to rotate');
    expect(hint.getAttribute('aria-hidden')).toBe('true');

    pointer('pointerdown', { clientX: 100, clientY: 100 }, hint);
    pointer('pointermove', { clientX: 120, clientY: 100 });
    expect(onOrbitStart).toHaveBeenCalledTimes(1);
  });

  it('does not arm a drag from the Reset view button', async () => {
    await mount(makePose({ orbiting: true }));
    const reset = container.querySelector('button');
    expect(reset.textContent).toBe('Reset view');

    pointer('pointerdown', { clientX: 100, clientY: 100 }, reset);
    pointer('pointermove', { clientX: 160, clientY: 100 });
    expect(engine.setOrbitOffset).not.toHaveBeenCalled();

    act(() => reset.click());
    expect(onOrbitReset).toHaveBeenCalledTimes(1);
  });

  it('labels the canvas with the scenario and the detail level on show', async () => {
    await mount(makePose({ detailLevel: 'idea' }));
    const label = () => container.querySelector('canvas').getAttribute('aria-label');
    const idea = label();
    setPose(makePose({ detailLevel: 'connect' }));
    const connect = label();
    setPose(makePose({ detailLevel: 'studio' }));
    const studio = label();

    expect(idea).toBe(
      'Interactive technical setup diagram: A classic keyboard synth with its own full screen on a laptop, showing the idea',
    );
    expect(connect).toMatch(/how it connects/);
    expect(studio).toMatch(/shown in your studio$/);
    expect(new Set([idea, connect, studio]).size).toBe(3);

    // The scenario is described in the words kept in sections.js, the same ones the fallback uses.
    const labels = [idea, connect, studio];
    for (const section of SECTIONS) {
      setPose(makePose({ sectionId: section.id, detailLevel: 'connect' }));
      expect(label()).toBe(
        `Interactive technical setup diagram: ${section.ariaLabel}, showing how it connects`,
      );
      labels.push(label());
    }
    setPose(makePose({ sectionId: 'two-synths', detailLevel: 'connect', orbiting: true }));
    expect(label()).toBe(
      `Interactive 3D setup diagram: ${SECTIONS[1].ariaLabel}, showing how it connects`,
    );

    for (const text of labels) {
      expect(text).not.toMatch(/\b(hub|aux|main synth|1:1|local devices)\b/i);
    }
  });
});
