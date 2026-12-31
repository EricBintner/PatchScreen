// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DETAIL_LEVELS, SECTIONS } from '../../scene/sections.js';
import { SetupGuide } from '../SetupGuide.jsx';

describe('SetupGuide (server render)', () => {
  let html = '';

  beforeAll(() => {
    html = renderToStaticMarkup(<SetupGuide />);
  });

  it('leads with the dedicated-screen message', () => {
    expect(html).toContain('A dedicated screen');
    expect(html).toContain('for your classic synth.');
    expect(html).toContain('See it with one synth, with two, or alongside your DAW.');
  });

  it('prints all three scenario cards', () => {
    for (const section of SECTIONS) {
      expect(html).toContain(section.title);
      expect(html).toContain(section.description);
      expect(html).toContain(`id="scenario-${section.id}"`);
    }
  });

  it('offers exactly two controls: scenario and detail', () => {
    expect(html).toContain('aria-label="Studio scenarios"');
    expect(html).toContain('aria-label="Detail"');
    for (const level of DETAIL_LEVELS) {
      expect(html).toContain(`>${level.label}</button>`);
    }
    expect(html).not.toContain('aria-label="View mode"');
    expect(html).not.toContain('MIDI Keys');
    expect(html).not.toContain('Drum Pad');
    expect(html).not.toContain('Rear Ports');
  });

  it('starts on one synth at the idea level', () => {
    expect(html).toContain('data-cell="one-synth:idea"');
  });

  it('never uses the retired plumbing words', () => {
    for (const term of ['Hub', 'Aux', 'Main Synth', '1:1', 'Local Devices', 'Wireless UI']) {
      expect(new RegExp(`\\b${term}\\b`, 'i').test(html), term).toBe(false);
    }
  });
});
