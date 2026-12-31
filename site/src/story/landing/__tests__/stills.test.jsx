// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LANDING_STOP_IDS } from '../landingPose.js';
import { StopStill } from '../StopStill.jsx';
import { PANELS, stackedHead } from '../panels.jsx';
import { COPY } from '../copy.jsx';

const still = (stopId) => renderToStaticMarkup(<StopStill stopId={stopId} />);

describe('landing stills', () => {
  it('draws every stop without a canvas', () => {
    const cell = {
      hero: 'one-synth:idea',
      sync: 'one-synth:idea',
      second: 'two-synths:idea',
      recall: 'with-daw:idea',
      close: 'one-synth:idea',
    };
    for (const stopId of LANDING_STOP_IDS) {
      const html = still(stopId);
      expect(html).toContain('<svg');
      expect(html).not.toContain('<canvas');
      if (stopId !== 'edit') expect(html).toContain(`data-cell="${cell[stopId]}"`);
    }
  });

  it('shows the app picture inside a drawn laptop at the edit stop', () => {
    const html = still('edit');
    expect(html).toContain('data-still="app-screen"');
    expect(html).toContain('href="/app-screen.webp"');
  });

  it('shows the Wi-Fi link at the second-synth stop only', () => {
    expect(still('second')).toContain('data-part="wifi"');
    expect(still('recall')).not.toContain('data-part="wifi"');
    expect(still('hero')).not.toContain('data-part="wifi"');
  });

  it('draws the landing stills bare', () => {
    expect(still('hero')).not.toContain('bg-canvas');
  });
});

describe('the stacked landing page', () => {
  it('opens on the headline and the hero still, with no photo and no canvas', () => {
    const html = renderToStaticMarkup(stackedHead());
    expect(html).toContain('<h1');
    expect(html).toContain('A dedicated screen for your classic synth.');
    expect(html).toContain('data-cell="one-synth:idea"');
    expect(html).toContain('How it connects');
    expect(html).not.toContain('hero-setup.jpg');
    expect(html).not.toContain('<canvas');
  });

  it('has one panel per middle stop, each with its copy and its still', () => {
    expect(PANELS.map((p) => p.id)).toEqual(['sync', 'edit', 'second', 'recall']);
    for (const panel of PANELS) {
      expect(panel.title).toBe(COPY[panel.id].title);
      expect(panel.body).toBe(COPY[panel.id].body);
      expect(renderToStaticMarkup(panel.render())).toContain('<svg');
    }
  });

  it('says the DAW is optional', () => {
    expect(COPY.recall.body).toContain('no DAW needed');
  });
});
