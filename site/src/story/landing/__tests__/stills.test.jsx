// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LANDING_STOP_IDS, stillAspect } from '../landingPose.js';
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

  it('keeps the shared sheet unless asked to fit, so the story still sits where the scene will', () => {
    expect(still('hero')).toContain('viewBox="0 0 640 420"');
    expect(still('recall')).toContain('viewBox="0 0 640 420"');
  });

  it('crops a fitted still to its drawing and enlarges its labels', () => {
    const fitted = (stopId) => renderToStaticMarkup(<StopStill stopId={stopId} fit />);
    expect(fitted('hero')).toContain('viewBox="72 32 330 290"');
    expect(fitted('second')).toContain('viewBox="46 12 530 282"');
    expect(fitted('recall')).toContain('viewBox="-4 12 612 282"');
    expect(fitted('second')).toContain('font-size="14"');
    expect(fitted('second')).not.toContain('font-size="9"');
    // The app close-up fills its own sheet already.
    expect(fitted('edit')).toContain('viewBox="0 0 640 420"');
  });

  it('gives every stop the aspect of its fitted still', () => {
    expect(stillAspect('hero')).toBeCloseTo(330 / 290);
    expect(stillAspect('second')).toBeCloseTo(530 / 282);
    expect(stillAspect('recall')).toBeCloseTo(612 / 282);
    expect(stillAspect('edit')).toBeCloseTo(640 / 420);
  });
});

describe('the stacked landing page', () => {
  it('opens on the headline and the hero still, with no photo and no canvas', () => {
    const html = renderToStaticMarkup(stackedHead());
    expect(html).toContain('<h1');
    expect(html).toContain('A dedicated screen for your classic synth.');
    expect(html).toContain('data-cell="one-synth:idea"');
    expect(html).toContain('viewBox="72 32 330 290"');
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
