import { describe, expect, it } from 'vitest';
import { ACTOR_IDS, CABLE_IDS as SECTION_CABLE_IDS } from '../../sections.js';
import { CABLE_IDS, CABLE_SPECS } from '../cables.js';

describe('cable specs', () => {
  it('uses the one cable id list from sections.js', () => {
    expect(CABLE_IDS).toBe(SECTION_CABLE_IDS);
    expect(Object.keys(CABLE_SPECS).sort()).toEqual([...CABLE_IDS].sort());
  });

  it('never attaches a cable to the tablet', () => {
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(spec.from.actor, id).not.toBe('tablet');
      expect(spec.to.actor, id).not.toBe('tablet');
      expect(ACTOR_IDS, id).toContain(spec.from.actor);
      expect(ACTOR_IDS, id).toContain(spec.to.actor);
    }
  });

  it('runs each direct cable from a synth to the computer', () => {
    expect(CABLE_SPECS.midiDirect.from.actor).toBe('synth');
    expect(CABLE_SPECS.midiDirect.to.actor).toBe('computer');
    expect(CABLE_SPECS.midi2Direct.from.actor).toBe('synth2');
    expect(CABLE_SPECS.midi2Direct.to.actor).toBe('computer');
  });

  it('keeps every cable thin', () => {
    for (const [id, spec] of Object.entries(CABLE_SPECS)) {
      expect(spec.radius, id).toBeLessThanOrEqual(0.022);
    }
  });
});
