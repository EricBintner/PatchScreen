// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LANDING_STOP_IDS } from '../landingPose.js';
import { StopStill } from '../StopStill.jsx';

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
