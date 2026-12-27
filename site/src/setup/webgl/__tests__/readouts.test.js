import { Color, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ACTOR_IDS as SECTION_ACTOR_IDS } from '../../sections.js';
import {
  ACTOR_IDS,
  createActors,
  createCharLcdReadout,
  createEnvelopeModReadout,
  createFilterCurveReadout,
  createPanelReadout,
  syncedKnobAngle,
} from '../actors.js';
import { PALETTE, createFlatFillMaterial, createSharedLineUniforms } from '../materials.js';

const litInRow = (readout, row) => readout.rows[row].filter((cell) => cell.visible).length;
const hex = (value) => new Color(value).getHex();
const colorOf = (mesh) => mesh.material.color.getHex();

function flatFills(root) {
  const fills = [];
  root.traverse((obj) => {
    if (obj.material?.userData?.isFlatFill) fills.push(obj);
  });
  return fills;
}

// The synced value follows sin(time * 2.1): highest near t = 0.748, lowest near t = 2.244.
const T_HIGH = Math.PI / 4.2;
const T_LOW = (3 * Math.PI) / 4.2;

describe('synth and screen readouts', () => {
  it('uses the one actor id list from sections.js', () => {
    expect(ACTOR_IDS).toBe(SECTION_ACTOR_IDS);
  });

  it('builds a two-row character LCD', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'accent', cols: 12 });
    expect(lcd.rows).toHaveLength(2);
    expect(lcd.rows[0]).toHaveLength(12);
    expect(lcd.rows[1]).toHaveLength(12);
  });

  it('draws every LCD cell with one shared material and geometry', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'accent', cols: 12 });
    const cells = lcd.rows.flat();
    expect(new Set(cells.map((cell) => cell.material)).size).toBe(1);
    expect(new Set(cells.map((cell) => cell.geometry)).size).toBe(1);
  });

  it('keeps the name row fixed and moves the value row while syncing', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'accent', cols: 12 });

    lcd.update(T_HIGH, { active: true, syncing: true });
    const nameHigh = litInRow(lcd, 0);
    const valueHigh = litInRow(lcd, 1);

    lcd.update(T_LOW, { active: true, syncing: true });
    const nameLow = litInRow(lcd, 0);
    const valueLow = litInRow(lcd, 1);

    expect(nameHigh).toBe(nameLow);
    expect(nameHigh).toBeGreaterThan(0);
    expect(valueHigh).toBeGreaterThan(valueLow);
    expect(valueLow).toBeGreaterThanOrEqual(1);
  });

  it('holds a steady value when not syncing', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'cyan', cols: 12 });
    lcd.update(T_HIGH, { active: true, syncing: false });
    const a = litInRow(lcd, 1);
    lcd.update(T_LOW, { active: true, syncing: false });
    expect(litInRow(lcd, 1)).toBe(a);
  });

  it('builds a panel with a header and the requested number of knobs', () => {
    const panel = createPanelReadout(1.34, 0.76, { tone: 'accent', knobs: 6 });
    expect(panel.knobs).toHaveLength(6);
    expect(panel.header.isMesh).toBe(true);
    for (const knob of panel.knobs) {
      expect(knob.group.parent).toBe(panel.group);
      expect(knob.ring.parent).toBe(knob.group);
      expect(knob.tick.parent).toBe(knob.group);
    }
    expect(() => panel.update(T_HIGH, { active: true, syncing: true })).not.toThrow();
  });

  it('shares one ring and one tick geometry across the panel knobs', () => {
    const panel = createPanelReadout(1.34, 0.76, { tone: 'accent', knobs: 6 });
    expect(new Set(panel.knobs.map((knob) => knob.ring.geometry)).size).toBe(1);
    expect(new Set(panel.knobs.map((knob) => knob.tick.geometry)).size).toBe(1);
    // Knob 0 is coloured on its own; the rest never differ from each other.
    const [first, ...rest] = panel.knobs;
    expect(new Set(rest.map((knob) => knob.ring.material)).size).toBe(1);
    expect(new Set(rest.map((knob) => knob.tick.material)).size).toBe(1);
    expect(first.ring.material).not.toBe(rest[0].ring.material);
    expect(first.tick.material).not.toBe(rest[0].tick.material);
  });

  it('turns clockwise as the synced value rises and rests just left of centre', () => {
    expect(syncedKnobAngle(T_HIGH, false)).toBe(0.35);
    expect(syncedKnobAngle(T_LOW, false)).toBe(0.35);
    // Negative z rotation is clockwise for someone facing the knob.
    expect(syncedKnobAngle(T_HIGH, true)).toBeCloseTo(-0.95, 6);
    expect(syncedKnobAngle(T_LOW, true)).toBeCloseTo(0.95, 6);
    expect(syncedKnobAngle(0, true)).toBeCloseTo(0, 6);
    expect(syncedKnobAngle(0.3, true)).toBeLessThan(syncedKnobAngle(0.1, true));
  });

  it.each([
    ['accent', PALETTE.accent],
    ['cyan', PALETTE.oledCyan],
  ])('lights and turns knob 0 of the %s panel only while syncing', (tone, lit) => {
    const panel = createPanelReadout(1.34, 0.76, { tone, knobs: 6 });
    const [first, second] = panel.knobs;

    for (const t of [0.2, T_HIGH, 1.5, T_LOW]) {
      panel.update(t, { active: true, syncing: true });
      expect(first.group.rotation.z).toBe(syncedKnobAngle(t, true));
      expect(colorOf(first.ring)).toBe(hex(lit));
      expect(colorOf(first.tick)).toBe(hex(lit));
      // The other knobs are not being turned.
      expect(second.group.rotation.z).toBe(syncedKnobAngle(t, false));
      expect(colorOf(second.ring)).toBe(hex(PALETTE.oledInk));
      expect(colorOf(second.tick)).toBe(hex(PALETTE.oledInk));
    }

    panel.update(T_HIGH, { active: true, syncing: false });
    expect(first.group.rotation.z).toBe(syncedKnobAngle(T_HIGH, false));
    expect(colorOf(first.ring)).toBe(hex(PALETTE.oledInk));
    expect(colorOf(first.tick)).toBe(hex(PALETTE.oledInk));

    panel.update(T_HIGH, { active: false, syncing: false });
    expect(colorOf(first.ring)).toBe(hex(PALETTE.oledMuted));
    expect(colorOf(second.ring)).toBe(hex(PALETTE.oledMuted));
  });

  it('colours the panel header in the pair colour only while the screen is active', () => {
    for (const [tone, lit] of [
      ['accent', PALETTE.accent],
      ['cyan', PALETTE.oledCyan],
    ]) {
      const panel = createPanelReadout(1.34, 0.76, { tone, knobs: 4 });
      panel.update(0, { active: true, syncing: false });
      expect(colorOf(panel.header), tone).toBe(hex(lit));
      panel.update(0, { active: false, syncing: false });
      expect(colorOf(panel.header), tone).toBe(hex(PALETTE.oledBorder));
    }
  });

  it('shows the filter curve on the accent panel and the envelope on the cyan one', () => {
    const accent = createPanelReadout(1.34, 0.76, { tone: 'accent' });
    const cyan = createPanelReadout(1.34, 0.76, { tone: 'cyan' });
    expect(accent.curve.kind).toBe('filter');
    expect(cyan.curve.kind).toBe('envelope');
    expect(accent.curve.group.parent).toBe(accent.group);
    expect(cyan.curve.group.parent).toBe(cyan.group);
    expect(createFilterCurveReadout(1, 0.5).kind).toBe('filter');
    expect(createEnvelopeModReadout(1, 0.5).kind).toBe('envelope');
  });

  it('pulls every flat fill on a panel toward the camera, nested curve details included', () => {
    for (const tone of ['accent', 'cyan']) {
      const panel = createPanelReadout(1.34, 0.76, { tone, knobs: 4 });
      const nested = flatFills(panel.curve.group);
      // Filter: baseline, cutoff dot, bar track, bar fill. Envelope: baseline, 4 nodes, 3 × (track, fill).
      expect(nested, tone).toHaveLength(tone === 'accent' ? 4 : 11);
      for (const mesh of flatFills(panel.group)) {
        expect(mesh.material.polygonOffset, tone).toBe(true);
        expect(mesh.material.polygonOffsetFactor, tone).toBeLessThan(0);
        expect(mesh.material.polygonOffsetUnits, tone).toBeLessThan(0);
      }
    }
  });

  it('leaves the curve readouts on the ordinary flat fill unless told otherwise', () => {
    for (const build of [createFilterCurveReadout, createEnvelopeModReadout]) {
      const fills = flatFills(build(1, 0.5).group);
      expect(fills.length).toBeGreaterThan(0);
      for (const mesh of fills) {
        expect(mesh.material.polygonOffsetFactor).toBe(1.5);
        expect(mesh.material.polygonOffsetUnits).toBe(1.5);
        expect(mesh.material.depthWrite).toBe(false);
      }
    }
    // The dimmed baseline keeps its own opacity whichever material draws it.
    for (const build of [createFilterCurveReadout, createEnvelopeModReadout]) {
      const fill = vi.fn(createFlatFillMaterial);
      build(1, 0.5, { fill });
      expect(fill.mock.calls.filter(([, options]) => options?.opacity === 0.65)).toHaveLength(1);
      for (const [, options] of fill.mock.calls) expect(options?.depthWrite).toBe(false);
    }
  });
});

describe('hardware knob and its on-screen twin', () => {
  // Roughly where the scene camera sits: in front of the desk, a little to the right, looking down.
  function viewerCamera() {
    const camera = new OrthographicCamera(-3, 3, 3, -3, 0.1, 100);
    const az = (16 * Math.PI) / 180;
    const el = (27 * Math.PI) / 180;
    camera.position.set(
      15 * Math.cos(el) * Math.sin(az),
      15 * Math.sin(el),
      15 * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(0, 0.3, 0);
    camera.updateMatrixWorld(true);
    return camera;
  }

  function buildActors() {
    // Label plaques are drawn to 2D canvases, which jsdom cannot do: accept and ignore every call.
    const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    try {
      return createActors(createSharedLineUniforms());
    } finally {
      getContext.mockRestore();
    }
  }

  const STATE = { screenActive: true, knobSyncActive: true, synth2KnobSyncActive: true };

  /**
   * Which way a knob's tick sweeps on screen as the synced value rises from lowest to highest:
   * negative is clockwise for the viewer, positive counter-clockwise.
   */
  function sweepOnScreen(actor, tick, camera, phaseOffset = 0) {
    const at = (time) => {
      actor.update(time - phaseOffset, STATE);
      actor.root.updateMatrixWorld(true);
      return tick.getWorldPosition(new Vector3()).project(camera);
    };
    const low = at(T_LOW);
    const mid = at(2 * T_HIGH); // sin(π) = 0: half way
    const high = at(T_HIGH);
    return (mid.x - low.x) * (high.y - mid.y) - (mid.y - low.y) * (high.x - mid.x);
  }

  it('turns the same way, for the viewer, on every synth variant and on both screens', () => {
    const actors = buildActors();
    const camera = viewerCamera();

    const laptopTick = actors.computer.root.getObjectByName('panelKnobTick:0');
    const tabletTick = actors.tablet.root.getObjectByName('panelKnobTick:0');
    expect(laptopTick).toBeDefined();
    expect(tabletTick).toBeDefined();
    const laptop = sweepOnScreen(actors.computer, laptopTick, camera);
    const tablet = sweepOnScreen(actors.tablet, tabletTick, camera, 1.65);
    expect(laptop).toBeLessThan(0);
    expect(tablet).toBeLessThan(0);

    for (const [actor, phaseOffset] of [
      [actors.synth, 0],
      [actors.synth2, 1.65],
    ]) {
      for (const variant of ['keyboard', 'groovebox', 'rack']) {
        actor.setVariant(variant);
        const tick = actor.root
          .getObjectByName(`synth:${variant}`)
          .getObjectByName('heroKnobTick');
        expect(tick, `${actor.id} ${variant}`).toBeDefined();
        expect(sweepOnScreen(actor, tick, camera, phaseOffset), `${actor.id} ${variant}`).toBeLessThan(0);
      }
    }
  });

  it('rests the hardware knob at the same angle as its on-screen twin', () => {
    const actors = buildActors();
    const idle = { screenActive: true, knobSyncActive: false, synth2KnobSyncActive: false };
    for (const actor of [actors.synth, actors.synth2]) {
      for (const [variant, axis] of [
        ['keyboard', 'y'],
        ['groovebox', 'y'],
        ['rack', 'z'],
      ]) {
        actor.setVariant(variant);
        actor.update(T_HIGH, idle);
        const knob = actor.root.getObjectByName(`synth:${variant}`).getObjectByName('heroKnob');
        expect(knob.rotation[axis], `${actor.id} ${variant}`).toBe(syncedKnobAngle(0, false));
      }
    }
  });
});
