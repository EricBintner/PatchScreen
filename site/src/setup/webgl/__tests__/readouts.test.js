import { describe, expect, it } from 'vitest';
import { ACTOR_IDS as SECTION_ACTOR_IDS } from '../../sections.js';
import { ACTOR_IDS, createCharLcdReadout, createPanelReadout } from '../actors.js';

const cellsInRow = (readout, row) =>
  readout.group.children.filter((child) => child.userData.lcdRow === row);
const litInRow = (readout, row) => cellsInRow(readout, row).filter((cell) => cell.visible).length;

// The synced value follows sin(time * 2.1): highest near t = 0.748, lowest near t = 2.244.
const T_HIGH = Math.PI / 4.2;
const T_LOW = (3 * Math.PI) / 4.2;

describe('synth and screen readouts', () => {
  it('uses the one actor id list from sections.js', () => {
    expect(ACTOR_IDS).toBe(SECTION_ACTOR_IDS);
  });

  it('builds a two-row character LCD', () => {
    const lcd = createCharLcdReadout(0.74, 0.22, { tone: 'accent', cols: 12 });
    expect(cellsInRow(lcd, 0)).toHaveLength(12);
    expect(cellsInRow(lcd, 1)).toHaveLength(12);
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
    const knobs = panel.group.children.filter((child) => child.userData.panelKnob);
    const headers = panel.group.children.filter((child) => child.userData.panelHeader);
    expect(knobs).toHaveLength(6);
    expect(headers).toHaveLength(1);
    expect(() => panel.update(T_HIGH, { active: true, syncing: true })).not.toThrow();
  });
});
