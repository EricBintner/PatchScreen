import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fadeIn } from '../fadeIn.js';

describe('fadeIn', () => {
  let el;
  let frames;
  let now;

  /** Runs the next animation frame, `ms` after the last one. */
  const frame = (ms) => {
    now += ms;
    const callbacks = frames;
    frames = [];
    for (const { callback } of callbacks) callback(now);
  };
  const opacity = () => Number(el.style.opacity);

  beforeEach(() => {
    el = document.createElement('div');
    frames = [];
    now = 1000;
    let nextId = 1;
    vi.stubGlobal('requestAnimationFrame', (callback) => {
      const id = nextId++;
      frames.push({ id, callback });
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id) => {
      frames = frames.filter((entry) => entry.id !== id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hides the element at once and brings it up over the duration', () => {
    fadeIn(el, 300);
    expect(el.style.opacity).toBe('0');

    frame(16);
    expect(opacity()).toBe(0);
    frame(16);
    const early = opacity();
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.2);

    for (let i = 0; i < 8; i += 1) frame(16);
    expect(opacity()).toBeGreaterThan(early);
    expect(opacity()).toBeLessThan(1);

    for (let i = 0; i < 12; i += 1) frame(16);
    expect(el.style.opacity).toBe('');
    expect(frames).toHaveLength(0);
  });

  it('counts a stalled frame as one ordinary frame, so a pause cannot skip the fade', () => {
    fadeIn(el, 300);
    // The first WebGL frame can hold the browser for most of a second before the next frame.
    frame(700);
    expect(opacity()).toBe(0);
    frame(16);
    frame(900);
    const afterStall = opacity();
    expect(afterStall).toBeGreaterThan(0);
    expect(afterStall).toBeLessThan(0.35);

    // It still takes its ordinary frames to finish.
    for (let i = 0; i < 10; i += 1) frame(16);
    expect(opacity()).toBeLessThan(1);
    expect(el.style.opacity).not.toBe('');
  });

  it('stops where it is when cancelled', () => {
    const cancel = fadeIn(el, 300);
    frame(16);
    frame(16);
    frame(16);
    const held = el.style.opacity;
    cancel();
    expect(frames).toHaveLength(0);
    frame(16);
    expect(el.style.opacity).toBe(held);
  });

  it('shows the element at once where there are no animation frames', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    fadeIn(el, 300);
    expect(el.style.opacity).toBe('');
  });
});
