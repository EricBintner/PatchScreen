import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DETAIL_LEVELS, LABELS, SECTIONS } from '../sections.js';
import { SetupStaticFallback } from '../SetupStaticFallback.jsx';

const render = (sectionId, detailLevel) =>
  renderToStaticMarkup(<SetupStaticFallback sectionId={sectionId} detailLevel={detailLevel} />);

describe('SetupStaticFallback', () => {
  it('renders every scenario × detail cell and tags it', () => {
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const html = render(section.id, level.id);
        expect(html).toContain(`data-cell="${section.id}:${level.id}"`);
        expect(html).toContain(LABELS.screenA);
      }
    }
  });

  it('shows the built-in display callout only with one synth', () => {
    expect(render('one-synth', 'idea')).toContain(LABELS.lcd);
    expect(render('two-synths', 'idea')).not.toContain(LABELS.lcd);
    expect(render('with-daw', 'idea')).not.toContain(LABELS.lcd);
  });

  it('adds the second pair from two synths onward', () => {
    expect(render('one-synth', 'studio')).not.toContain(LABELS.screenB);
    expect(render('two-synths', 'idea')).toContain(LABELS.screenB);
    expect(render('with-daw', 'idea')).toContain(LABELS.screenB);
  });

  it('shows the DAW only in the DAW scenario, and its link only above the idea level', () => {
    expect(render('two-synths', 'studio')).not.toContain(LABELS.daw);
    expect(render('with-daw', 'idea')).toContain(LABELS.daw);
    expect(render('with-daw', 'idea')).not.toContain('data-part="daw-link"');
    expect(render('with-daw', 'connect')).toContain('data-part="daw-link"');
  });

  it('reveals wiring at connect and studio context at studio', () => {
    for (const section of SECTIONS) {
      expect(render(section.id, 'idea')).not.toContain(LABELS.iface);
      expect(render(section.id, 'idea')).toContain('data-part="direct-cable"');
      expect(render(section.id, 'connect')).toContain(LABELS.iface);
      expect(render(section.id, 'connect')).not.toContain('data-part="direct-cable"');
      expect(render(section.id, 'connect')).not.toContain(LABELS.audio);
      expect(render(section.id, 'studio')).toContain(LABELS.audio);
    }
    expect(render('one-synth', 'connect')).not.toContain('data-part="wifi"');
    expect(render('two-synths', 'idea')).not.toContain('data-part="wifi"');
    expect(render('two-synths', 'connect')).toContain('data-part="wifi"');
    expect(render('one-synth', 'studio')).not.toContain('data-part="controller"');
    expect(render('two-synths', 'studio')).toContain('data-part="controller"');
  });

  it('never uses the retired plumbing words', () => {
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const html = render(section.id, level.id);
        for (const term of ['Hub', 'Aux', 'Main Synth', '1:1', '2D', '3D']) {
          expect(new RegExp(`\\b${term}\\b`).test(html), `${term} in ${section.id}:${level.id}`).toBe(
            false,
          );
        }
      }
    }
  });
});
