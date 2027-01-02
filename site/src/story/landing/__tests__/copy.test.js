import { describe, expect, it } from 'vitest';
import { COPY } from '../copy.jsx';

describe('landing copy', () => {
  // A computer has no MIDI socket: a synth reaches it over USB, or through a MIDI interface.
  it('says how a synth really connects to a computer', () => {
    expect(COPY.hero.body).toContain('over USB or through a MIDI interface');
    expect(COPY.hero.body).not.toMatch(/MIDI cable/i);
  });
});
