import { describe, it, expect } from 'vitest';
import { injectPrerender } from '../inject';

describe('injectPrerender', () => {
  it('injects style and body cleanly into an empty #root template', () => {
    const template = '<html><head></head><body><div id="root"></div></body></html>';
    const out = injectPrerender(template, '<main>ok</main>', '.x{color:red}');
    expect(out).toContain('<style data-prerender-style>.x{color:red}</style>');
    expect(out).toContain('<div id="root"><div data-prerender><main>ok</main></div></div>');
  });

  it('throws when #root is missing', () => {
    expect(() => injectPrerender('<html><head></head><body></body></html>', '<main>x</main>', '')).toThrow();
  });
});
