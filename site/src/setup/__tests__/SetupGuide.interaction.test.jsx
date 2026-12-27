import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

describe('SetupGuide (scenario × detail controls)', () => {
  let SetupGuide;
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

    ({ SetupGuide } = await import('../SetupGuide.jsx'));
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  // Every test gets a freshly mounted page, so each one stands on its own and they can run in
  // any order.
  beforeEach(() => {
    window.scrollTo.mockClear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<SetupGuide />));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('starts on one synth at the idea level', () => {
    expect(cell()).toBe('one-synth:idea');
    expect(pressedIn('Detail')).toEqual({
      'The idea': 'true',
      'How it connects': 'false',
      'In your studio': 'false',
    });
    expect(pressedIn('Studio scenarios')).toEqual({
      'One synth': 'true',
      'Two synths': 'false',
      'With a DAW': 'false',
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
    // Only the scenario switcher scrolls the page.
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('keeps the detail level when the scenario changes', () => {
    click('Detail', 'How it connects');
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
    click('Studio scenarios', 'Two synths');
    click('Detail', 'How it connects');
    click('Detail', 'In your studio');

    expect(cell()).toBe('two-synths:studio');
    expect(pressedIn('Detail')).toEqual({
      'The idea': 'false',
      'How it connects': 'false',
      'In your studio': 'true',
    });
    expect(pressedIn('Studio scenarios')['Two synths']).toBe('true');
  });

  it('reaches every cell of the grid from a fresh page', () => {
    const scenarios = { 'One synth': 'one-synth', 'Two synths': 'two-synths', 'With a DAW': 'with-daw' };
    const levels = { 'The idea': 'idea', 'How it connects': 'connect', 'In your studio': 'studio' };
    for (const [scenarioLabel, scenarioId] of Object.entries(scenarios)) {
      for (const [levelLabel, levelId] of Object.entries(levels)) {
        click('Studio scenarios', scenarioLabel);
        click('Detail', levelLabel);
        expect(cell()).toBe(`${scenarioId}:${levelId}`);
      }
    }
  });
});
