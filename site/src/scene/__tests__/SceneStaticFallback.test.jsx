import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DETAIL_LEVELS, LABELS, SECTIONS } from '../sections.js';
import { SceneStaticFallback } from '../SceneStaticFallback.jsx';

const render = (sectionId, detailLevel) =>
  renderToStaticMarkup(<SceneStaticFallback sectionId={sectionId} detailLevel={detailLevel} />);

const num = (el, name) => Number(el.getAttribute(name) ?? 0);

/** Sum of the `translate(...)` transforms on an element and its ancestors. */
function originOf(el) {
  let x = 0;
  let y = 0;
  for (let node = el; node && node.getAttribute; node = node.parentNode) {
    const transform = node.getAttribute('transform');
    if (!transform) continue;
    const match = /^translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)$/.exec(transform);
    if (!match) throw new Error(`Unsupported transform: ${transform}`);
    x += Number(match[1]);
    y += Number(match[2]);
  }
  return { x, y };
}

/** Coordinate pairs per absolute path command (the arc's radii and flags are not points). */
const PATH_ARGS = { M: 2, L: 2, Q: 4, C: 6, A: 7, Z: 0 };

/** Vertices of a `<line>` or `<path>`, in the element's own coordinate space. */
function shapePoints(el) {
  if (el.tagName.toLowerCase() === 'line') {
    return [
      { x: num(el, 'x1'), y: num(el, 'y1'), straight: false },
      { x: num(el, 'x2'), y: num(el, 'y2'), straight: true },
    ];
  }
  const points = [];
  for (const [, command, rest] of el.getAttribute('d').matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const size = PATH_ARGS[command];
    if (size === undefined) throw new Error(`Unsupported path command: ${command}`);
    const values = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
    if (size === 0 ? values.length : values.length === 0 || values.length % size) {
      throw new Error(`Malformed path: ${el.getAttribute('d')}`);
    }
    for (let i = 0; i < values.length; i += size) {
      const args = values.slice(i, i + size);
      if (command === 'A') {
        points.push({ x: args[5], y: args[6], straight: false });
      } else {
        for (let j = 0; j < args.length; j += 2) {
          points.push({ x: args[j], y: args[j + 1], straight: command === 'L' });
        }
      }
    }
  }
  return points;
}

/** The vertices, plus points every 2 units along each straight segment. */
function trace(points) {
  const out = [];
  points.forEach((point, i) => {
    const prev = points[i - 1];
    if (prev && point.straight) {
      const steps = Math.ceil(Math.hypot(point.x - prev.x, point.y - prev.y) / 2);
      for (let s = 1; s < steps; s += 1) {
        out.push({
          x: prev.x + ((point.x - prev.x) * s) / steps,
          y: prev.y + ((point.y - prev.y) * s) / steps,
        });
      }
    }
    out.push({ x: point.x, y: point.y });
  });
  return out;
}

describe('SceneStaticFallback', () => {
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

  it('keeps every line, path and box clear of the tablet', () => {
    const MARGIN = 10;
    let checked = 0;
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const cell = `${section.id}:${level.id}`;
        const host = document.createElement('div');
        host.innerHTML = render(section.id, level.id);
        const tablet = host.querySelector('[data-part="tablet"]');
        if (section.id === 'one-synth') {
          expect(tablet, cell).toBeNull();
          continue;
        }
        expect(tablet, `tablet group in ${cell}`).not.toBeNull();

        const body = tablet.querySelector('rect');
        const origin = originOf(tablet);
        const zone = {
          left: origin.x + num(body, 'x') - MARGIN,
          top: origin.y + num(body, 'y') - MARGIN,
          right: origin.x + num(body, 'x') + num(body, 'width') + MARGIN,
          bottom: origin.y + num(body, 'y') + num(body, 'height') + MARGIN,
        };
        const inZone = ({ x, y }) =>
          x >= zone.left && x <= zone.right && y >= zone.top && y <= zone.bottom;

        for (const el of host.querySelectorAll('line, path, rect')) {
          if (tablet.contains(el)) continue;
          const o = originOf(el);
          const what = `${cell} <${el.tagName.toLowerCase()}> ${el.getAttribute('d') ?? ''}`.trim();
          if (el.tagName.toLowerCase() === 'rect') {
            const left = o.x + num(el, 'x');
            const top = o.y + num(el, 'y');
            const overlaps =
              left <= zone.right &&
              left + num(el, 'width') >= zone.left &&
              top <= zone.bottom &&
              top + num(el, 'height') >= zone.top;
            expect(overlaps, what).toBe(false);
          } else {
            for (const point of trace(shapePoints(el))) {
              const abs = { x: o.x + point.x, y: o.y + point.y };
              expect(inZone(abs), `${what} at ${abs.x},${abs.y}`).toBe(false);
            }
          }
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('plugs the controller keys into the laptop, not the MIDI interface', () => {
    for (const sectionId of ['two-synths', 'with-daw']) {
      const host = document.createElement('div');
      host.innerHTML = render(sectionId, 'studio');
      const absolute = (el) => {
        const o = originOf(el);
        return shapePoints(el).map(({ x, y }) => ({ x: o.x + x, y: o.y + y }));
      };
      const inside = (point, box, slack = 0) =>
        point.x >= box.left - slack &&
        point.x <= box.right + slack &&
        point.y >= box.top - slack &&
        point.y <= box.bottom + slack;

      const controller = host.querySelector('[data-part="controller"]');
      const cable = absolute(controller.querySelector('path'));
      const keys = controller.querySelector('rect');
      const keysOrigin = originOf(keys);
      const keysBox = {
        left: keysOrigin.x + num(keys, 'x'),
        top: keysOrigin.y + num(keys, 'y'),
        right: keysOrigin.x + num(keys, 'x') + num(keys, 'width'),
        bottom: keysOrigin.y + num(keys, 'y') + num(keys, 'height'),
      };

      const base = absolute(host.querySelector('[data-part="laptop-base"]'));
      const baseBox = {
        left: Math.min(...base.map((p) => p.x)),
        right: Math.max(...base.map((p) => p.x)),
        top: Math.min(...base.map((p) => p.y)),
        bottom: Math.max(...base.map((p) => p.y)),
      };

      const box = host.querySelector('[data-part="interface"] rect');
      const boxOrigin = originOf(box);
      const interfaceBox = {
        left: boxOrigin.x + num(box, 'x'),
        top: boxOrigin.y + num(box, 'y'),
        right: boxOrigin.x + num(box, 'x') + num(box, 'width'),
        bottom: boxOrigin.y + num(box, 'y') + num(box, 'height'),
      };

      // It starts on the controller keys and ends on the laptop's base...
      expect(inside(cable[0], keysBox), `${sectionId}: starts on the keys`).toBe(true);
      expect(inside(cable.at(-1), baseBox), `${sectionId}: ends on the laptop`).toBe(true);
      // ...and neither ends on the MIDI interface nor touches it on the way.
      for (const point of trace(shapePoints(controller.querySelector('path')))) {
        const o = originOf(controller.querySelector('path'));
        const abs = { x: o.x + point.x, y: o.y + point.y };
        expect(inside(abs, interfaceBox, 4), `${sectionId}: ${abs.x},${abs.y} on the interface`).toBe(false);
      }
    }
  });

  it('keeps wires off the labels', () => {
    // Monospace advance (0.6em) plus the 0.04em tracking, at the 9-unit label size.
    const ADVANCE = 9 * 0.64;
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const cell = `${section.id}:${level.id}`;
        const host = document.createElement('div');
        host.innerHTML = render(section.id, level.id);
        const boxes = [...host.querySelectorAll('text')].map((text) => {
          const o = originOf(text);
          const width = text.textContent.length * ADVANCE;
          const anchor = text.getAttribute('text-anchor');
          const startX =
            o.x + num(text, 'x') - (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0);
          const baseline = o.y + num(text, 'y');
          return {
            label: text.textContent,
            left: startX,
            right: startX + width,
            top: baseline - 8,
            bottom: baseline + 2,
          };
        });
        expect(boxes.length, cell).toBeGreaterThan(0);

        for (const el of host.querySelectorAll('line, path')) {
          const o = originOf(el);
          for (const point of trace(shapePoints(el))) {
            const x = o.x + point.x;
            const y = o.y + point.y;
            for (const box of boxes) {
              const hit = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
              expect(hit, `${cell}: a wire crosses “${box.label}” at ${x},${y}`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('keeps every box on the sheet', () => {
    const INSET = 4;
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const cell = `${section.id}:${level.id}`;
        const host = document.createElement('div');
        host.innerHTML = render(section.id, level.id);
        const [, , sheetW, sheetH] = host.querySelector('svg').getAttribute('viewBox').split(' ').map(Number);
        for (const rect of host.querySelectorAll('rect')) {
          const o = originOf(rect);
          const left = o.x + num(rect, 'x');
          const top = o.y + num(rect, 'y');
          const where = `${cell} rect at ${left},${top}`;
          expect(left, where).toBeGreaterThanOrEqual(INSET);
          expect(top, where).toBeGreaterThanOrEqual(INSET);
          expect(left + num(rect, 'width'), where).toBeLessThanOrEqual(sheetW - INSET);
          expect(top + num(rect, 'height'), where).toBeLessThanOrEqual(sheetH - INSET);
        }
      }
    }
  });

  it('says in its label how much of the studio is drawn', () => {
    const labelOf = (sectionId, detailLevel) =>
      /<svg[^>]*aria-label="([^"]*)"/.exec(render(sectionId, detailLevel))[1];
    for (const section of SECTIONS) {
      const labels = DETAIL_LEVELS.map((level) => labelOf(section.id, level.id));
      expect(new Set(labels).size, section.id).toBe(DETAIL_LEVELS.length);
    }
    expect(labelOf('one-synth', 'connect')).toMatch(/how it connects$/);
    expect(labelOf('two-synths', 'studio')).toMatch(/in your studio$/);
  });

  it('says in its label which scenario is drawn, in the words kept in sections.js', () => {
    // React escapes the apostrophe-free labels as they are, so the markup can be compared directly.
    for (const section of SECTIONS) {
      expect(section.ariaLabel, section.id).toBeTruthy();
      for (const level of DETAIL_LEVELS) {
        expect(render(section.id, level.id)).toContain(
          `aria-label="${section.ariaLabel}, ${level.ariaClause}"`,
        );
      }
    }
    // An unknown scenario is drawn, and described, as the first one.
    expect(render('nope', 'idea')).toContain(`aria-label="${SECTIONS[0].ariaLabel}, showing the idea"`);
    expect(render('nope', 'idea')).toContain('data-cell="one-synth:idea"');
  });

  it('never uses the retired plumbing words', () => {
    for (const section of SECTIONS) {
      for (const level of DETAIL_LEVELS) {
        const html = render(section.id, level.id);
        for (const term of ['Hub', 'Aux', 'Main Synth', '1:1', 'Local Devices', '2D', '3D']) {
          expect(
            new RegExp(`\\b${term}\\b`, 'i').test(html),
            `${term} in ${section.id}:${level.id}`,
          ).toBe(false);
        }
      }
    }
  });
});

describe('SceneStaticFallback options for the landing page', () => {
  it('bare drops the sheet colour and the corner ticks, and keeps the drawing', () => {
    const framed = render('one-synth', 'idea');
    expect(framed).toContain('bg-canvas');
    expect(framed).toContain('border-hairline-strong');

    const bare = renderToStaticMarkup(<SceneStaticFallback sectionId="one-synth" detailLevel="idea" bare />);
    expect(bare).not.toContain('bg-canvas');
    expect(bare).not.toContain('border-hairline-strong');
    expect(bare).toContain('data-cell="one-synth:idea"');
  });

  it('wifi draws the link at the idea level, without the interface', () => {
    expect(render('two-synths', 'idea')).not.toContain('data-part="wifi"');
    expect(render('two-synths', 'connect')).toContain('data-part="wifi"');

    const html = renderToStaticMarkup(<SceneStaticFallback sectionId="two-synths" detailLevel="idea" wifi />);
    expect(html).toContain('data-part="wifi"');
    expect(html).not.toContain('data-part="interface"');
    expect(html).toContain('data-part="direct-cable"');
  });
});
