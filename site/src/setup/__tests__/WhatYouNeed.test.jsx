// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { REQUIREMENTS } from '../requirements.js';
import { WhatYouNeed } from '../WhatYouNeed.jsx';
import { SetupGuide } from '../SetupGuide.jsx';

describe('WhatYouNeed', () => {
  let html = '';

  beforeAll(() => {
    html = renderToStaticMarkup(<WhatYouNeed />);
  });

  it('is a labelled section that can be linked to', () => {
    expect(html).toContain('id="what-you-need"');
    expect(html).toContain('What you need');
    expect(html).toMatch(/<section[^>]*aria-labelledby="what-you-need-title"/);
    expect(html).toContain('id="what-you-need-title"');
  });

  it('covers a USB synth, a 5-pin synth and the choice of interface', () => {
    expect(REQUIREMENTS.map((r) => r.id)).toEqual(['usb', 'din', 'interface']);
    for (const requirement of REQUIREMENTS) {
      expect(html).toContain(requirement.term);
    }
    expect(html).toContain('USB cable');
    expect(html).toContain('MIDI In and MIDI Out');
    expect(html).toMatch(/unbranded/);
  });

  it('prints each requirement as a term with its description', () => {
    expect(html.match(/<dt/g)).toHaveLength(REQUIREMENTS.length);
    expect(html.match(/<dd/g)).toHaveLength(REQUIREMENTS.length);
  });

  it('never uses the retired plumbing words', () => {
    for (const term of ['Hub', 'Aux', 'Main Synth', '1:1', 'Local Devices', 'Wireless UI']) {
      expect(new RegExp(`\\b${term}\\b`, 'i').test(html), term).toBe(false);
    }
  });

  it('is on the setup page, after the scenarios and before the download box', () => {
    const page = renderToStaticMarkup(<SetupGuide />);
    const scenarios = page.indexOf('id="scenario-with-daw"');
    const note = page.indexOf('id="what-you-need"');
    const download = page.indexOf('Get PatchScreen');
    expect(scenarios).toBeGreaterThan(-1);
    expect(note).toBeGreaterThan(scenarios);
    expect(download).toBeGreaterThan(note);
  });
});
