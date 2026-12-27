import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

describe('SetupGuide (scenario × detail controls)', () => {
  let host;
  let root;

  const cell = () => host.querySelector('svg[data-cell]').getAttribute('data-cell');
  const buttonsIn = (group) => [...host.querySelectorAll(`[aria-label="${group}"] button`)];
  const pressedIn = (group) =>
    Object.fromEntries(buttonsIn(group).map((b) => [b.textContent, b.getAttribute('aria-pressed')]));
  const click = (group, text) => {
    const button = buttonsIn(group).find((b) => b.textContent === text);
    expect(button, `${group} → ${text}`).toBeTruthy();
    act(() => button.click());
  };

  beforeAll(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom has no matchMedia, and GSAP ScrollTrigger (imported by the page) needs it at import.
    // Matching every query means reduced motion, so the page draws the SVG fallback.
    vi.stubGlobal('matchMedia', (query) => ({
      matches: true,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    vi.stubGlobal('scrollTo', vi.fn());

    const { SetupGuide } = await import('../SetupGuide.jsx');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<SetupGuide />));
  });

  afterAll(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('starts on one synth at the idea level', () => {
    expect(cell()).toBe('one-synth:idea');
    expect(pressedIn('Detail')).toEqual({
      'The idea': 'true',
      'How it connects': 'false',
      'In your studio': 'false',
    });
  });

  it('changes the detail level without changing the scenario', () => {
    click('Detail', 'How it connects');

    expect(cell()).toBe('one-synth:connect');
    expect(pressedIn('Detail')).toEqual({
      'The idea': 'false',
      'How it connects': 'true',
      'In your studio': 'false',
    });
    expect(pressedIn('Studio scenarios')).toEqual({
      'One synth': 'true',
      'Two synths': 'false',
      'With a DAW': 'false',
    });
  });

  it('keeps the detail level when the scenario changes', () => {
    click('Studio scenarios', 'Two synths');

    expect(cell()).toBe('two-synths:connect');
    expect(pressedIn('Studio scenarios')).toEqual({
      'One synth': 'false',
      'Two synths': 'true',
      'With a DAW': 'false',
    });
    expect(pressedIn('Detail')['How it connects']).toBe('true');
    // The scenario switcher also scrolls its card into view.
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
  });

  it('moves on to the studio level in the same scenario', () => {
    click('Detail', 'In your studio');

    expect(cell()).toBe('two-synths:studio');
    expect(pressedIn('Detail')).toEqual({
      'The idea': 'false',
      'How it connects': 'false',
      'In your studio': 'true',
    });
  });
});
