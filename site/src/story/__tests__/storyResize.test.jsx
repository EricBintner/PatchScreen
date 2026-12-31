import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { defineChapter } from '../chapter';
import { buildTimeline, stopAt } from '../stageEngine';
import { Story } from '../Story.jsx';

// ScrollTrigger asks matchMedia about touch when it registers, which is at import; jsdom has none.
vi.hoisted(() => {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
});


/**
 * A resize or a rotation partway through the story must leave the visitor at the same place in
 * it. The pinned stage is rebuilt when its size changes, and while the old pin is gone the page
 * is only as tall as the stage and the footer, so the browser pulls the scroll back to the top.
 *
 * jsdom lays nothing out, so this file models the two things a browser does that matter here:
 * the page is as tall as the pin's spacer makes it, and a scroll position past the end of the
 * page is clamped. Everything else is the real Story, the real hook and the real ScrollTrigger.
 */

const FOOTER = 81;
const STOPS = [
  { id: 'one', dwell: 0.6, copy: 'side', actors: {} },
  { id: 'two', travel: 1, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'three', travel: 1, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'four', travel: 1, dwell: 0.7, copy: 'side', actors: {} },
];
/** A place inside the third stop's dwell. */
const PLACE = 0.72;
const stopIdAt = (progress) => STOPS[stopAt(progress, buildTimeline(STOPS))].id;

let field;
let scroll;
let observers;
let told;

function Backdrop({ stopId }) {
  told.push(stopId);
  return <div data-backdrop={stopId} />;
}

const chapter = defineChapter({
  id: 'resize-test',
  stops: STOPS,
  actors: [],
  slots: { side: 'side-slot' },
  copy: { one: { title: 'One' }, two: { title: 'Two' }, three: { title: 'Three' }, four: { title: 'Four' } },
  Backdrop,
});

/** The page is the stage, whatever the pin's spacer adds under it, and the footer. */
function maxScroll() {
  const spacer = document.querySelector('.pin-spacer');
  return FOOTER + (spacer ? parseFloat(spacer.style.paddingBottom) || 0 : 0);
}
function clampScroll() {
  scroll = Math.max(0, Math.min(scroll, maxScroll()));
  return scroll;
}

const wait = (ms) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe('a resize partway through the story', () => {
  let host;
  let root;
  const originals = {};

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    field = { width: 1000, height: 704 };
    scroll = 0;
    observers = [];
    told = [];
    window.innerWidth = 1000;
    window.innerHeight = 768;

    // Any layout read settles the page first, as a browser's would. Everything measured here
    // starts at the top of the page, so it sits as far above the viewport as the page is scrolled.
    originals.rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function rect() {
      const top = -clampScroll();
      return { x: 0, y: top, top, left: 0, right: field.width, bottom: top + field.height, width: field.width, height: field.height };
    };
    originals.removeChild = Node.prototype.removeChild;
    Node.prototype.removeChild = function removeChild(child) {
      const removed = originals.removeChild.call(this, child);
      clampScroll();
      return removed;
    };
    for (const key of ['pageYOffset', 'scrollY']) {
      Object.defineProperty(window, key, { configurable: true, get: clampScroll });
    }
    for (const el of [document.documentElement, document.body]) {
      Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => window.innerHeight + maxScroll() });
    }
    // Left in place after the test: ScrollTrigger still has timers that scroll, and this file
    // has its own window.
    window.scrollTo = (x, y) => {
      scroll = typeof x === 'object' ? x.top : y;
      clampScroll();
    };
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe() {}
      disconnect() {
        observers = observers.filter((o) => o !== this);
      }
    });

    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    ScrollTrigger.getAll().forEach((t) => t.kill());
    Element.prototype.getBoundingClientRect = originals.rect;
    Node.prototype.removeChild = originals.removeChild;
    for (const key of ['pageYOffset', 'scrollY']) delete window[key];
    for (const el of [document.documentElement, document.body]) delete el.scrollHeight;
    vi.unstubAllGlobals();
  });

  const story = () => ScrollTrigger.getAll()[0];
  const stage = () => host.querySelector('[data-story-stage]');

  /** Mounts the story and scrolls to PLACE. */
  async function mountAtPlace() {
    act(() => root.render(<Story chapter={chapter} />));
    await wait(60);
    const st = story();
    expect(st.end - st.start).toBeGreaterThan(1000);
    window.scrollTo(0, st.start + PLACE * (st.end - st.start));
    act(() => ScrollTrigger.update());
    expect(st.progress).toBeCloseTo(PLACE, 2);
    expect(stage().dataset.stop).toBe(stopIdAt(PLACE));
    expect(host.querySelector('[data-backdrop]').dataset.backdrop).toBe(stopIdAt(PLACE));
    return st;
  }

  /** The stage's box changes; the debounced measurement then rebuilds the timeline. */
  async function resizeField(next, innerHeight = window.innerHeight) {
    field = next;
    window.innerWidth = next.width;
    window.innerHeight = innerHeight;
    observers.forEach((o) => o.callback());
    await wait(260);
  }

  it('models a browser: without the pin the page is short and the scroll is pulled back', async () => {
    const st = await mountAtPlace();
    expect(scroll).toBeGreaterThan(1000);
    act(() => st.kill());
    expect(window.scrollY).toBeLessThanOrEqual(FOOTER);
  });

  it('keeps the visitor at the same stop when the window gets wider', async () => {
    const before = await mountAtPlace();
    told.length = 0;

    await resizeField({ width: 1100, height: 704 });

    const after = story();
    expect(after).not.toBe(before);
    expect(after.progress).toBeCloseTo(PLACE, 2);
    expect(scroll).toBeCloseTo(after.start + PLACE * (after.end - after.start), -1);
    expect(stage().dataset.stop).toBe(stopIdAt(PLACE));
    expect(host.querySelector('[data-backdrop]').dataset.backdrop).toBe(stopIdAt(PLACE));
    // The backdrop is never sent to another stop on the way.
    expect(told.filter((id) => id !== stopIdAt(PLACE))).toEqual([]);
  });

  it('keeps the same stop when the height changes too, as a rotation does', async () => {
    const before = await mountAtPlace();
    const beforeRange = before.end - before.start;

    await resizeField({ width: 768, height: 960 }, 1024);

    const after = story();
    expect(after.end - after.start).toBeGreaterThan(beforeRange);
    expect(after.progress).toBeCloseTo(PLACE, 2);
    expect(stage().dataset.stop).toBe(stopIdAt(PLACE));
  });

  it('holds the place when ScrollTrigger refreshes for the new window before the rebuild lands', async () => {
    const st = await mountAtPlace();

    // The window has its new height, ScrollTrigger's own resize refresh has run, and the stage
    // has not been measured again yet.
    window.innerHeight = 1024;
    act(() => ScrollTrigger.refresh());
    expect(st.progress).toBeCloseTo(PLACE, 2);
    expect(stage().dataset.stop).toBe(stopIdAt(PLACE));

    await resizeField({ width: 768, height: 960 }, 1024);
    expect(story().progress).toBeCloseTo(PLACE, 2);
    expect(stage().dataset.stop).toBe(stopIdAt(PLACE));
  });

  it('leaves a visitor at the top of the page at the top', async () => {
    act(() => root.render(<Story chapter={chapter} />));
    await wait(60);
    await resizeField({ width: 1100, height: 704 });
    expect(scroll).toBe(0);
    expect(story().progress).toBeCloseTo(0, 5);
    expect(stage().dataset.stop).toBe('one');
  });
});
