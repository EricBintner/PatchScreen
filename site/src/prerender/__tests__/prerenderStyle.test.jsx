// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRERENDER_STYLE } from '../entry-server.jsx';
import { SetupGuide } from '../../setup/SetupGuide.jsx';

describe('the prerendered /setup/ stage', () => {
  it('holds the flat drawing back where the page will draw the scene instead', () => {
    // Shown first, it is one picture of the desk swapped for another as soon as React runs.
    const rule = PRERENDER_STYLE.split('\n').find((line) => line.includes('[data-setup-stage]'));
    expect(rule).toBeDefined();
    expect(rule).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(rule).toContain('[data-prerender] [data-setup-stage] svg[data-cell]');
    expect(rule).toContain('opacity:0');
  });

  it('still shows it in the end if the bundle never arrives', () => {
    const rule = PRERENDER_STYLE.split('\n').find((line) => line.includes('[data-setup-stage]'));
    expect(rule).toContain('animation:prerender-reveal');
  });

  it('is marked in the markup the rule is written for', () => {
    const html = renderToStaticMarkup(<SetupGuide />);
    expect(html).toMatch(/data-setup-stage[^>]*>[\s\S]*<svg[^>]*data-cell="one-synth:idea"/);
  });
});
