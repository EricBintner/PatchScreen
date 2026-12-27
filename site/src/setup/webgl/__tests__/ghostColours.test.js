import { Color } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createActors } from '../actors.js';
import { PALETTE, createSharedLineUniforms } from '../materials.js';

/**
 * The ghosts (the optional DAW monitor, the speakers, the controller keys) are context, not part
 * of either synth-and-screen pair, so they are drawn in graphite only. Vermilion and cyan belong
 * to the pairs.
 */
const GHOSTS = ['workstation', 'audio', 'largeKeys2'];
const PAIR_COLOURS = {
  vermilion: PALETTE.accent,
  cyan: PALETTE.cyan,
  'screen cyan': PALETTE.oledCyan,
};

// Everything switched on, as in the busiest cell: the DAW playing, the controller keys in use.
const ACTIVE = {
  screenActive: true,
  knobSyncActive: true,
  synth2KnobSyncActive: true,
  keys2Active: true,
  dawActive: true,
  usbActive: true,
  dinOutToInActive: true,
  dinInToOutActive: true,
  synth2DinOutToInActive: true,
  synth2DinInToOutActive: true,
};

/** Every colour a material paints with: its own, and any colour among a shader's uniforms. */
function coloursOf(material) {
  const colours = [];
  if (material.color?.isColor) colours.push(material.color);
  for (const uniform of Object.values(material.uniforms ?? {})) {
    if (uniform?.value?.isColor) colours.push(uniform.value);
  }
  return colours;
}

function paintedColours(root) {
  const found = [];
  root.traverse((node) => {
    if (!node.material) return;
    for (const material of [node.material].flat()) {
      for (const colour of coloursOf(material)) found.push({ node, hex: colour.getHex() });
    }
  });
  return found;
}

describe('ghost actors', () => {
  let actors;

  beforeAll(() => {
    // Label plaques are drawn to 2D canvases, which jsdom cannot do: accept and ignore every call.
    const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    try {
      actors = createActors(createSharedLineUniforms());
    } finally {
      getContext.mockRestore();
    }
  });

  it.each(GHOSTS)('draws the %s in graphite only, at rest and while active', (id) => {
    const actor = actors[id];
    let checked = 0;
    // At rest, then at several moments of an active run (the DAW playhead moves with time).
    const moments = [[0, {}], ...[0, 0.4, 1.3, 2.7, 5.1].map((time) => [time, ACTIVE])];
    for (const [time, state] of moments) {
      actor.update(time, state);
      for (const { node, hex } of paintedColours(actor.root)) {
        for (const [name, colour] of Object.entries(PAIR_COLOURS)) {
          expect(hex, `${id} paints ${node.name || node.type} in ${name}`).not.toBe(
            new Color(colour).getHex(),
          );
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
