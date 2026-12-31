import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  Shape,
  TubeGeometry,
  Vector3,
} from 'three';
import {
  PALETTE,
  applyActorOpacity,
  createColor,
  createFlatFillMaterial,
  createLabelTexture,
  createOutlineMaterial,
  createThickEdges,
} from './materials.js';
import { ACTOR_IDS } from '../sections.js';

export { ACTOR_IDS };

function addBoxPart(
  parent,
  sharedUniforms,
  {
    w,
    h,
    d,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    color = PALETTE.canvas,
    edgeColor = PALETTE.ink,
    lineWidth = 1.6,
    opacity = 1,
    edges = true,
    renderOrder = 2,
    polygonOffsetFactor = 1.5,
  }
) {
  const geo = new BoxGeometry(w, h, d);
  const fill = new Mesh(
    geo,
    createFlatFillMaterial(color, {
      opacity,
      polygonOffsetFactor,
      polygonOffsetUnits: polygonOffsetFactor,
    })
  );
  fill.position.set(x, y, z);
  fill.rotation.set(rx, ry, rz);
  parent.add(fill);

  if (edges) {
    const ink = createThickEdges(geo, sharedUniforms, {
      thresholdAngle: 24,
      color: edgeColor,
      lineWidth,
      opacity,
      renderOrder,
    });
    ink.position.copy(fill.position);
    ink.rotation.copy(fill.rotation);
    parent.add(ink);
  }
  return fill;
}

function addCylPart(
  parent,
  sharedUniforms,
  {
    radiusTop,
    radiusBottom = radiusTop,
    height,
    radialSegments = 20,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    color = PALETTE.canvas,
    edgeColor = PALETTE.ink,
    lineWidth = 1.45,
    outlinePx = 1.45,
    hull = true,
    edges = true,
    opacity = 1,
    renderOrder = 2,
  }
) {
  const group = new Group();
  group.position.set(x, y, z);
  group.rotation.set(rx, ry, rz);

  const geo = new CylinderGeometry(radiusTop, radiusBottom, height, radialSegments);
  const fill = new Mesh(geo, createFlatFillMaterial(color, { opacity }));
  group.add(fill);

  if (hull) {
    const hullMat = createOutlineMaterial(sharedUniforms, {
      color: edgeColor,
      outlinePx,
      opacity,
    });
    const hullMesh = new Mesh(geo, hullMat);
    hullMesh.renderOrder = 1;
    group.add(hullMesh);
  }

  if (edges) {
    const ink = createThickEdges(geo, sharedUniforms, {
      thresholdAngle: 28,
      color: edgeColor,
      lineWidth,
      opacity,
      renderOrder,
    });
    group.add(ink);
  }

  parent.add(group);
  return group;
}

function addLabelPlate(
  parent,
  text,
  {
    w,
    h,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    fg = PALETTE.ink,
    bg = 'transparent',
    texW = 256,
    texH = 72,
    font = '700 40px ui-monospace, SFMono-Regular, Menlo, monospace',
    opacity = 1,
    renderOrder = 4,
  }
) {
  const tex = createLabelTexture(text, { width: texW, height: texH, fg, bg, font });
  const geo = new PlaneGeometry(w, h);
  const mat = createFlatFillMaterial('#FFFFFF', {
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: DoubleSide,
  });
  mat.color.set('#FFFFFF');
  mat.map = tex;
  mat.needsUpdate = true;

  const mesh = new Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.renderOrder = renderOrder;
  parent.add(mesh);
  return mesh;
}

function createRoundedRectShape(w, h, r) {
  const s = new Shape();
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.min(r, hw, hh);
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return s;
}

/**
 * Adds a crisp IKEA X mark built from two crossed flat bars.
 */
function addCrossMark(
  parent,
  { size = 0.16, thickness = 0.028, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, color = PALETTE.accent }
) {
  const group = new Group();
  group.position.set(x, y, z);
  group.rotation.set(rx, ry, rz);

  const barGeo = new PlaneGeometry(size, thickness);
  const barMat = createFlatFillMaterial(color, {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: DoubleSide,
  });

  const a = new Mesh(barGeo, barMat);
  a.rotation.z = Math.PI / 4;
  a.renderOrder = 6;
  const b = new Mesh(barGeo, barMat);
  b.rotation.z = -Math.PI / 4;
  b.renderOrder = 6;

  group.add(a, b);
  parent.add(group);
  return group;
}

/**
 * Builds a recessed 5-pin DIN socket facing local +Z (5 pin dots in a 180-degree semicircle arc).
 */
function addDinSocket(parent, sharedUniforms, { x, y, z, ry = 0, activeColor = PALETTE.accent }) {
  const group = new Group();
  group.position.set(x, y, z);
  group.rotation.y = ry;

  // Outer collar ring (machined rim)
  addCylPart(group, sharedUniforms, {
    radiusTop: 0.105,
    radiusBottom: 0.108,
    height: 0.036,
    radialSegments: 24,
    rx: Math.PI / 2,
    z: 0.012,
    color: PALETTE.raised,
    lineWidth: 1.4,
    outlinePx: 1.2,
  });

  // Dark inner bore
  const boreGeo = new CircleGeometry(0.082, 24);
  const boreMat = createFlatFillMaterial(PALETTE.oled, {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const bore = new Mesh(boreGeo, boreMat);
  bore.position.z = 0.0315;
  bore.renderOrder = 3;
  group.add(bore);

  // Keyway notch at bottom (standard DIN orientation when pins span upper 180° arc)
  const notchGeo = new PlaneGeometry(0.022, 0.016);
  const notch = new Mesh(notchGeo, createFlatFillMaterial(PALETTE.well, { depthWrite: false }));
  notch.position.set(0, -0.073, 0.033);
  notch.renderOrder = 4;
  group.add(notch);

  // 5 pin dots in a 180-degree semicircle arc (180° -> 0° upper semicircle: 45° spacing)
  const pinGeo = new CircleGeometry(0.0105, 10);
  const pinMat = createFlatFillMaterial(PALETTE.oledInk, { depthWrite: false });
  const pinRadius = 0.048;
  for (let i = 0; i < 5; i++) {
    const angle = Math.PI - (i * Math.PI) / 4; // 180, 135, 90, 45, 0 deg
    const dot = new Mesh(pinGeo, pinMat);
    dot.position.set(Math.cos(angle) * pinRadius, Math.sin(angle) * pinRadius * 0.96, 0.034);
    dot.renderOrder = 5;
    group.add(dot);
  }

  // Surgical vermilion active port halo ring (hidden unless active)
  const ringGeo = new RingGeometry(0.118, 0.145, 28);
  const ringMat = createFlatFillMaterial(activeColor, {
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: DoubleSide,
  });
  ringMat.userData.hiddenByState = true;
  const ring = new Mesh(ringGeo, ringMat);
  ring.position.z = 0.033;
  ring.renderOrder = 6;
  group.add(ring);

  parent.add(group);
  return { group, activeRingMat: ringMat };
}

/**
 * Angle of a knob that follows the synced value, shared by the hardware knob and its on-screen
 * twin so the two cannot drift apart. The value rises with sin(time * 2.1), exactly as the LCD
 * value and the panel curve do, and the knob turns clockwise as it rises: for a viewer facing
 * the knob's rotation axis a negative angle is clockwise. Idle knobs rest just left of centre.
 */
export function syncedKnobAngle(time, syncing) {
  return syncing ? -Math.sin(time * 2.1) * 0.95 : 0.35;
}

/**
 * Builds a minimalist crisp filter curve with a cutoff dot and a level bar. Drawn inside the
 * keyboard synth's panel on the laptop screen (see createPanelReadout).
 * `fill` makes every flat-fill material here; pass a screen-mark factory on tilted screens.
 */
export function createFilterCurveReadout(
  width,
  height,
  { zOffset = 0.004, fill = createFlatFillMaterial } = {}
) {
  const group = new Group();
  const segments = 24;
  const positions = new Float32Array((segments + 1) * 3);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));

  const mat = new LineBasicMaterial({
    color: createColor(PALETTE.oledInk),
    transparent: true,
    opacity: 1,
    toneMapped: false,
  });
  mat.userData.baseOpacity = 1;
  mat.userData.isOpacityUniform = false;

  const line = new Line(geo, mat);
  line.position.z = zOffset;
  line.renderOrder = 5;
  group.add(line);

  // Subtle horizontal baseline
  const baseGeo = new PlaneGeometry(width * 0.92, height * 0.035);
  const baseMat = fill(PALETTE.oledMuted, {
    opacity: 0.65,
    depthWrite: false,
  });
  const base = new Mesh(baseGeo, baseMat);
  base.position.set(0, -height * 0.24, zOffset - 0.001);
  base.renderOrder = 4;
  group.add(base);

  // Active filter cutoff dot riding the curve
  const dotGeo = new CircleGeometry(Math.min(width, height) * 0.085, 16);
  const dotMat = fill(PALETTE.accent, {
    depthWrite: false,
  });
  const dot = new Mesh(dotGeo, dotMat);
  dot.position.z = zOffset + 0.002;
  dot.renderOrder = 6;
  group.add(dot);

  // Sync progress bar underneath
  const barTrack = new Mesh(
    new PlaneGeometry(width * 0.86, height * 0.08),
    fill(PALETTE.oledBorder, { depthWrite: false })
  );
  barTrack.position.set(0, -height * 0.36, zOffset - 0.001);
  barTrack.renderOrder = 4;
  group.add(barTrack);

  const barFill = new Mesh(
    new PlaneGeometry(width * 0.86, height * 0.08),
    fill(PALETTE.accent, { depthWrite: false })
  );
  barFill.position.set(0, -height * 0.36, zOffset + 0.001);
  barFill.renderOrder = 5;
  group.add(barFill);

  const update = (time, { active = true, syncing = false } = {}) => {
    const pos = geo.getAttribute('position');
    const cutoff = syncing ? 0.56 + Math.sin(time * 2.1) * 0.19 : 0.62;
    const res = syncing ? 0.26 + Math.cos(time * 1.4) * 0.08 : 0.16;

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const x = (u - 0.5) * width * 0.88;
      let yNorm;
      if (u < cutoff) {
        const peak = Math.exp(-Math.pow((u - (cutoff - 0.06)) / 0.09, 2)) * res;
        yNorm = 0.22 + peak;
      } else {
        const fall = (u - cutoff) / Math.max(0.18, 1 - cutoff);
        yNorm = 0.22 - Math.min(0.45, fall * 0.58);
      }
      pos.setXYZ(i, x, yNorm * height, 0);
    }
    pos.needsUpdate = true;

    dot.position.set((cutoff - 0.5) * width * 0.88, (0.22 + res * 0.85) * height, zOffset + 0.002);
    const barScale = Math.max(0.15, Math.min(1, cutoff));
    barFill.scale.x = barScale;
    barFill.position.x = -(1 - barScale) * width * 0.43;

    mat.color.set(active ? PALETTE.oledInk : PALETTE.oledMuted);
    dotMat.color.set(syncing ? PALETTE.accent : active ? PALETTE.oledInk : PALETTE.oledMuted);
    barFill.material.color.set(syncing ? PALETTE.accent : active ? PALETTE.oledInk : PALETTE.oledMuted);
  };

  update(0, { active: false, syncing: false });
  return { kind: 'filter', group, update };
}

/**
 * Builds a minimalist crisp 4-stage ADSR envelope with node dots and three mini mod bars.
 * Drawn inside the rack synth's panel on the tablet screen (see createPanelReadout), so the
 * two panels are told apart by shape as well as by colour.
 * `fill` makes every flat-fill material here; pass a screen-mark factory on tilted screens.
 */
export function createEnvelopeModReadout(
  width,
  height,
  { zOffset = 0.004, fill = createFlatFillMaterial } = {}
) {
  const group = new Group();
  const envPts = 5;
  const positions = new Float32Array(envPts * 3);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));

  const mat = new LineBasicMaterial({
    color: createColor(PALETTE.oledInk),
    transparent: true,
    opacity: 1,
    toneMapped: false,
  });
  mat.userData.baseOpacity = 1;
  mat.userData.isOpacityUniform = false;

  const line = new Line(geo, mat);
  line.position.z = zOffset;
  line.renderOrder = 5;
  group.add(line);

  // Subtle horizontal baseline under envelope
  const base = new Mesh(
    new PlaneGeometry(width * 0.92, height * 0.032),
    fill(PALETTE.oledMuted, { opacity: 0.65, depthWrite: false })
  );
  base.position.set(0, -height * 0.14, zOffset - 0.001);
  base.renderOrder = 4;
  group.add(base);

  // Seated ADSR node dots (Attack peak, Decay/Sustain knee, Sustain hold, Release end)
  const dotRadius = Math.min(width, height) * 0.068;
  const nodeGeo = new CircleGeometry(dotRadius, 14);
  const nodeMats = [];
  const nodes = [];
  for (let i = 0; i < 4; i++) {
    const m = fill(PALETTE.oledCyan, { depthWrite: false });
    const mesh = new Mesh(nodeGeo, m);
    mesh.position.z = zOffset + 0.002;
    mesh.renderOrder = 6;
    group.add(mesh);
    nodeMats.push(m);
    nodes.push(mesh);
  }

  // Three mini horizontal mod bars beneath the envelope
  const barW = width * 0.27;
  const barH = height * 0.075;
  const barFills = [];
  for (let i = 0; i < 3; i++) {
    const bx = (i - 1) * width * 0.31;
    const by = -height * 0.34;
    const track = new Mesh(
      new PlaneGeometry(barW, barH),
      fill(PALETTE.oledBorder, { depthWrite: false })
    );
    track.position.set(bx, by, zOffset - 0.001);
    track.renderOrder = 4;
    group.add(track);

    const fillMat = fill(PALETTE.oledCyan, { depthWrite: false });
    const barFill = new Mesh(new PlaneGeometry(barW, barH), fillMat);
    barFill.position.set(bx, by, zOffset + 0.001);
    barFill.renderOrder = 5;
    group.add(barFill);
    barFills.push({ mesh: barFill, mat: fillMat, baseX: bx });
  }

  const update = (time, { active = true, syncing = false } = {}) => {
    const wSpan = width * 0.86;
    const x0 = -wSpan * 0.5;
    const yBase = -height * 0.12;
    const yPeak = height * 0.42;

    const a = syncing ? 0.18 + Math.sin(time * 1.9) * 0.055 : 0.2;
    const d = syncing ? 0.38 + Math.cos(time * 1.4) * 0.06 : 0.4;
    const susLvl = syncing ? 0.52 + Math.sin(time * 1.15) * 0.16 : 0.56;
    const sEnd = 0.72;
    const rEnd = syncing ? 0.96 - Math.sin(time * 1.6) * 0.04 : 0.94;
    const ySus = yBase + (yPeak - yBase) * susLvl;

    const pos = geo.getAttribute('position');
    pos.setXYZ(0, x0, yBase, 0);
    pos.setXYZ(1, x0 + wSpan * a, yPeak, 0);
    pos.setXYZ(2, x0 + wSpan * d, ySus, 0);
    pos.setXYZ(3, x0 + wSpan * sEnd, ySus, 0);
    pos.setXYZ(4, x0 + wSpan * rEnd, yBase, 0);
    pos.needsUpdate = true;

    nodes[0].position.set(x0 + wSpan * a, yPeak, zOffset + 0.002);
    nodes[1].position.set(x0 + wSpan * d, ySus, zOffset + 0.002);
    nodes[2].position.set(x0 + wSpan * sEnd, ySus, zOffset + 0.002);
    nodes[3].position.set(x0 + wSpan * rEnd, yBase, zOffset + 0.002);

    const lineCol = active ? PALETTE.oledInk : PALETTE.oledMuted;
    const dotCol = syncing ? PALETTE.oledCyan : active ? PALETTE.oledInk : PALETTE.oledMuted;
    mat.color.set(lineCol);
    for (const m of nodeMats) m.color.set(dotCol);

    const vals = [
      Math.max(0.2, Math.min(0.95, a * 2.8)),
      Math.max(0.2, Math.min(0.95, susLvl)),
      Math.max(0.2, Math.min(0.95, 1.0 - (rEnd - sEnd) * 1.4)),
    ];
    for (let i = 0; i < 3; i++) {
      const bf = barFills[i];
      const sc = vals[i];
      bf.mesh.scale.x = sc;
      bf.mesh.position.x = bf.baseX - (1 - sc) * barW * 0.5;
      bf.mat.color.set(dotCol);
    }
  };

  update(0, { active: false, syncing: false });
  return { kind: 'envelope', group, update };
}

/**
 * Flat fill for marks drawn on a screen face. Ordinary flat fills are pushed away from the
 * camera (positive polygon offset), which hides them on a tilted surface such as the tablet.
 * These are pulled toward the camera instead, the same way the screen glass itself is.
 *
 * Marks share this one negative offset, so what puts one mark in front of another is its
 * renderOrder and its small z step, not depthWrite: `depthWrite: false` is only the starting
 * value, and applyActorOpacity turns depthWrite back on for every flat fill above 0.12 opacity.
 */
function createScreenMarkMaterial(hex, options = {}) {
  return createFlatFillMaterial(hex, {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    ...options,
  });
}

/**
 * The synth's own built-in display: a backlit two-row character LCD. Row 0 is a fixed
 * parameter name, row 1 is a value that changes while the knob turns. At this scale the
 * characters are blocks, which is the point: it is the "before" the big screen replaces.
 */
export function createCharLcdReadout(
  width,
  height,
  { zOffset = 0.004, tone = 'accent', cols = 12 } = {}
) {
  const group = new Group();
  const lit = tone === 'cyan' ? PALETTE.cyan : PALETTE.accent;

  const backMat = createScreenMarkMaterial(lit);
  const back = new Mesh(new PlaneGeometry(width, height), backMat);
  back.position.z = zOffset;
  back.renderOrder = 4;
  group.add(back);

  const cellPitch = (width * 0.9) / cols;
  const cellGeo = new PlaneGeometry(cellPitch * 0.72, height * 0.3);
  // Cells are switched on and off by visibility and never recoloured, so they share one material.
  const cellMat = createScreenMarkMaterial(PALETTE.oled);
  const rows = [[], []];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = new Mesh(cellGeo, cellMat);
      cell.position.set(
        -width * 0.45 + cellPitch * (col + 0.5),
        (row === 0 ? 1 : -1) * height * 0.2,
        zOffset + 0.002
      );
      cell.renderOrder = 5;
      group.add(cell);
      rows[row].push(cell);
    }
  }

  // Fixed "name" pattern for row 0: two words with a gap, like "CUTOFF FRQ".
  const NAME = [1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0];

  const update = (time, { active = true, syncing = false } = {}) => {
    backMat.color.set(active ? lit : PALETTE.oledBorder);
    const level = syncing ? 0.56 + Math.sin(time * 2.1) * 0.19 : 0.62;
    const valueCells = Math.max(1, Math.min(cols, Math.round(level * (cols - 2))));
    for (let col = 0; col < cols; col++) {
      rows[0][col].visible = Boolean(NAME[col % NAME.length]);
      rows[1][col].visible = col < valueCells;
    }
  };

  update(0, { active: false, syncing: false });
  return { group, update, rows };
}

/**
 * The big screen's view of one synth: a header bar in the pair colour, the live curve (filter
 * curve for the accent pair, envelope for the cyan pair), and a row of knobs. Knob 0 mirrors
 * the hardware knob that is being turned.
 */
export function createPanelReadout(
  width,
  height,
  { zOffset = 0.006, tone = 'accent', knobs = 6 } = {}
) {
  const group = new Group();
  // The brighter cyan keeps the rack pair legible on the dark screen; it still reads as cyan.
  const lit = tone === 'cyan' ? PALETTE.oledCyan : PALETTE.accent;

  const headerMat = createScreenMarkMaterial(lit);
  const header = new Mesh(new PlaneGeometry(width, height * 0.09), headerMat);
  header.position.set(0, height * 0.455, zOffset);
  header.renderOrder = 5;
  group.add(header);

  // The curve's own fills are screen marks too, or the tilted tablet's glass would cover them.
  const curveOptions = { zOffset, fill: createScreenMarkMaterial };
  const curve =
    tone === 'cyan'
      ? createEnvelopeModReadout(width * 0.92, height * 0.5, curveOptions)
      : createFilterCurveReadout(width * 0.92, height * 0.5, curveOptions);
  curve.group.position.y = height * 0.1;
  group.add(curve.group);

  const radius = Math.min(height * 0.085, (width / knobs) * 0.3);
  const ringGeo = new RingGeometry(radius * 0.72, radius, 20);
  const tickGeo = new PlaneGeometry(radius * 0.18, radius * 0.7);
  // Knob 0 lights up on its own while it turns; the others always share one colour.
  const makeRingMat = () => createScreenMarkMaterial(PALETTE.oledMuted, { side: DoubleSide });
  const makeTickMat = () => createScreenMarkMaterial(PALETTE.oledMuted);
  const heroRingMat = makeRingMat();
  const heroTickMat = makeTickMat();
  const idleRingMat = makeRingMat();
  const idleTickMat = makeTickMat();

  const knobHandles = [];
  for (let i = 0; i < knobs; i++) {
    const knob = new Group();
    knob.name = `panelKnob:${i}`;
    knob.position.set(
      -width * 0.42 + (width * 0.84 * (i + 0.5)) / knobs,
      -height * 0.36,
      zOffset + 0.001
    );

    const ring = new Mesh(ringGeo, i === 0 ? heroRingMat : idleRingMat);
    ring.renderOrder = 5;
    knob.add(ring);

    const tick = new Mesh(tickGeo, i === 0 ? heroTickMat : idleTickMat);
    tick.name = `panelKnobTick:${i}`;
    tick.position.set(0, radius * 0.35, 0.001);
    tick.renderOrder = 6;
    knob.add(tick);

    group.add(knob);
    knobHandles.push({ group: knob, ring, tick });
  }

  const update = (time, { active = true, syncing = false } = {}) => {
    curve.update(time, { active, syncing });
    headerMat.color.set(active ? lit : PALETTE.oledBorder);
    const idleColor = active ? PALETTE.oledInk : PALETTE.oledMuted;
    const heroColor = syncing ? lit : idleColor;
    heroRingMat.color.set(heroColor);
    heroTickMat.color.set(heroColor);
    idleRingMat.color.set(idleColor);
    idleTickMat.color.set(idleColor);
    for (let i = 0; i < knobHandles.length; i++) {
      knobHandles[i].group.rotation.z = syncedKnobAngle(time, i === 0 && syncing);
    }
  };

  update(0, { active: false, syncing: false });
  return { group, update, header, curve, knobs: knobHandles };
}

/* -------------------------------------------------------------------------- */
/*                                1. SYNTH                                    */
/* -------------------------------------------------------------------------- */

/**
 * Shared crisp rear panel (-Z) for all synth variants so 5-pin DIN semicircle
 * sockets, twin 1/4" audio jacks, and the legacy USB X stay razor-sharp when the stage is orbited.
 */
function buildSynthRearPanel(
  parent,
  sharedUniforms,
  {
    rearZ,
    yCenter = 0.255,
    bayWidth = 2.38,
    bayHeight = 0.42,
    xSpread = 1,
    dinScale = 0.92,
    labelGap = 0.182,
    labelH = 0.072,
  }
) {
  // Recessed well plate centered around sockets + clear upper silkscreen label band
  const bayCenterY = yCenter + (labelGap - 0.1) * 0.52;
  addBoxPart(parent, sharedUniforms, {
    w: bayWidth,
    h: bayHeight,
    d: 0.02,
    x: 0,
    y: bayCenterY,
    z: rearZ - 0.002,
    color: PALETTE.well,
    lineWidth: 1.4,
    renderOrder: 2,
  });

  const labelY = yCenter + labelGap;
  const midiInX = -0.62 * xSpread;
  const midiOutX = -0.14 * xSpread;
  const audioX = 0.47 * xSpread;
  const audioHalf = 0.11 * xSpread;
  const oldUsbX = 0.96 * xSpread;

  const midiInSock = addDinSocket(parent, sharedUniforms, {
    x: midiInX,
    y: yCenter,
    z: rearZ - 0.006,
    ry: Math.PI,
  });
  midiInSock.group.scale.setScalar(dinScale);
  addLabelPlate(parent, 'IN', {
    w: 0.24 * Math.max(0.88, dinScale),
    h: labelH,
    x: midiInX,
    y: labelY,
    z: rearZ - 0.016,
    ry: Math.PI,
    fg: PALETTE.ink,
    font: '700 44px ui-monospace, SFMono-Regular, Menlo, monospace',
  });

  const midiOutSock = addDinSocket(parent, sharedUniforms, {
    x: midiOutX,
    y: yCenter,
    z: rearZ - 0.006,
    ry: Math.PI,
  });
  midiOutSock.group.scale.setScalar(dinScale);
  addLabelPlate(parent, 'OUT', {
    w: 0.26 * Math.max(0.88, dinScale),
    h: labelH,
    x: midiOutX,
    y: labelY,
    z: rearZ - 0.016,
    ry: Math.PI,
    fg: PALETTE.ink,
    font: '700 42px ui-monospace, SFMono-Regular, Menlo, monospace',
  });

  // Twin 1/4" TRS analog audio output jacks. They never light: the speakers and their cable are
  // ghosts, and ghosts never take a pair colour.
  for (const ax of [audioX - audioHalf, audioX + audioHalf]) {
    addCylPart(parent, sharedUniforms, {
      radiusTop: 0.068 * dinScale,
      radiusBottom: 0.072 * dinScale,
      height: 0.032,
      radialSegments: 16,
      x: ax,
      y: yCenter,
      z: rearZ - 0.016,
      rx: Math.PI / 2,
      color: PALETTE.raised,
      lineWidth: 1.3,
      outlinePx: 1.15,
    });
    const hole = new Mesh(
      new CircleGeometry(0.038 * dinScale, 16),
      createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
    );
    hole.position.set(ax, yCenter, rearZ - 0.0335);
    hole.rotation.y = Math.PI;
    hole.renderOrder = 4;
    parent.add(hole);
  }
  addLabelPlate(parent, 'AUDIO', {
    w: 0.34 * Math.max(0.88, dinScale),
    h: labelH * 0.96,
    x: audioX,
    y: labelY,
    z: rearZ - 0.016,
    ry: Math.PI,
    fg: PALETTE.inkSecondary,
    font: '700 38px ui-monospace, SFMono-Regular, Menlo, monospace',
  });

  // Legacy USB 1.0 rectangular jack with crisp vermilion X overlay
  addBoxPart(parent, sharedUniforms, {
    w: 0.145 * dinScale,
    h: 0.135 * dinScale,
    d: 0.025,
    x: oldUsbX,
    y: yCenter,
    z: rearZ - 0.012,
    color: PALETTE.raised,
    lineWidth: 1.3,
  });
  const usbHole = new Mesh(
    new PlaneGeometry(0.092 * dinScale, 0.082 * dinScale),
    createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
  );
  usbHole.position.set(oldUsbX, yCenter, rearZ - 0.026);
  usbHole.rotation.y = Math.PI;
  usbHole.renderOrder = 4;
  parent.add(usbHole);

  addCrossMark(parent, {
    size: 0.21 * dinScale,
    thickness: 0.032 * dinScale,
    x: oldUsbX,
    y: yCenter,
    z: rearZ - 0.034,
    ry: Math.PI,
    color: PALETTE.accent,
  });

  return {
    midiInRing: midiInSock.activeRingMat,
    midiOutRing: midiOutSock.activeRingMat,
    socketPositions: {
      midiIn: new Vector3(midiInX, yCenter, rearZ - 0.042 * dinScale),
      midiOut: new Vector3(midiOutX, yCenter, rearZ - 0.042 * dinScale),
      audioOut: new Vector3(audioX, yCenter, rearZ - 0.042 * dinScale),
      legacyUsb: new Vector3(oldUsbX, yCenter, rearZ - 0.042 * dinScale),
    },
  };
}

function buildSynthActor(sharedUniforms, { id = 'synth', phaseOffset = 0 } = {}) {
  const root = new Group();
  root.name = `actor:${id}`;
  const isSecondary = id === 'synth2';

  const variantControllers = {};

  /* -------- Variant A: Groovebox (command-station wedge, default) -------- */
  {
    const group = new Group();
    group.name = 'synth:groovebox';

    const W = 2.6;
    const D = 1.65;
    const footH = 0.03;
    const frontH = 0.24;
    const rearH = 0.62;
    const slopeAngle = Math.atan2(rearH - frontH, D);

    for (const sx of [-1.1, 1.1]) {
      for (const sz of [-0.62, 0.62]) {
        addCylPart(group, sharedUniforms, {
          radiusTop: 0.085,
          radiusBottom: 0.095,
          height: footH,
          radialSegments: 14,
          x: sx,
          y: footH / 2,
          z: sz,
          color: PALETTE.ink,
          hull: false,
          edges: false,
        });
      }
    }

    const profile = new Shape();
    profile.moveTo(-D / 2, footH);
    profile.lineTo(D / 2, footH);
    profile.lineTo(D / 2, frontH);
    profile.lineTo(-D / 2, rearH);
    profile.closePath();

    const bodyGeo = new ExtrudeGeometry(profile, { depth: W, bevelEnabled: false });
    bodyGeo.translate(0, 0, -W / 2);
    bodyGeo.rotateY(-Math.PI / 2);
    bodyGeo.computeBoundingSphere();

    group.add(new Mesh(bodyGeo, createFlatFillMaterial(PALETTE.canvas)));
    group.add(
      createThickEdges(bodyGeo, sharedUniforms, {
        thresholdAngle: 20,
        color: PALETTE.ink,
        lineWidth: 2.0,
        renderOrder: 3,
      })
    );

    for (const side of [-1, 1]) {
      const cheekGeo = new ExtrudeGeometry(profile, { depth: 0.055, bevelEnabled: false });
      cheekGeo.translate(0, 0, -0.0275);
      cheekGeo.rotateY(-Math.PI / 2);
      cheekGeo.computeBoundingSphere();
      const cheek = new Mesh(cheekGeo, createFlatFillMaterial(PALETTE.raised));
      cheek.position.x = side * (W / 2 + 0.0275);
      group.add(cheek);
      const cheekInk = createThickEdges(cheekGeo, sharedUniforms, {
        thresholdAngle: 20,
        color: PALETTE.ink,
        lineWidth: 1.65,
        renderOrder: 3,
      });
      cheekInk.position.copy(cheek.position);
      group.add(cheekInk);
    }

    const deckGroup = new Group();
    deckGroup.position.set(0, (frontH + rearH) / 2, 0);
    deckGroup.rotation.x = slopeAngle;
    group.add(deckGroup);

    addBoxPart(deckGroup, sharedUniforms, {
      w: 2.42,
      h: 0.012,
      d: 1.46,
      y: 0.004,
      color: PALETTE.raised,
      lineWidth: 1.25,
      renderOrder: 2,
    });

    addBoxPart(deckGroup, sharedUniforms, {
      w: 0.96,
      h: 0.016,
      d: 0.42,
      x: -0.62,
      y: 0.012,
      z: -0.34,
      color: PALETTE.oledBorder,
      lineWidth: 1.4,
      renderOrder: 3,
    });
    const oledGlass = new Mesh(
      new PlaneGeometry(0.88, 0.34),
      createFlatFillMaterial(PALETTE.oled, {
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    oledGlass.rotation.x = -Math.PI / 2;
    oledGlass.position.set(-0.62, 0.022, -0.34);
    oledGlass.renderOrder = 4;
    deckGroup.add(oledGlass);

    const oledReadout = createCharLcdReadout(0.82, 0.28, {
      zOffset: 0.005,
      tone: isSecondary ? 'cyan' : 'accent',
    });
    oledReadout.group.rotation.x = -Math.PI / 2;
    oledReadout.group.position.set(-0.62, 0.023, -0.34);
    deckGroup.add(oledReadout.group);

    const heroKnobGroup = new Group();
    heroKnobGroup.name = 'heroKnob';
    let heroKnobRingMat = null;
    let heroTickMat = null;

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const isHero = row === 0 && col === 0;
        const knobHolder = new Group();
        knobHolder.position.set(0.16 + col * 0.28, 0.012, -0.44 + row * 0.33);

        if (isHero) {
          const ringGeo = new RingGeometry(0.088, 0.116, 22);
          heroKnobRingMat = createFlatFillMaterial(PALETTE.accent, {
            opacity: 0,
            depthWrite: false,
            side: DoubleSide,
          });
          heroKnobRingMat.userData.hiddenByState = true;
          const ring = new Mesh(ringGeo, heroKnobRingMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.004;
          ring.renderOrder = 5;
          knobHolder.add(ring);
        }

        const spinner = isHero ? heroKnobGroup : knobHolder;
        addCylPart(spinner, sharedUniforms, {
          radiusTop: 0.068,
          radiusBottom: 0.078,
          height: 0.085,
          radialSegments: 16,
          y: 0.042,
          color: PALETTE.canvas,
          lineWidth: 1.25,
          outlinePx: 1.2,
        });

        const tickMat = createFlatFillMaterial(isHero ? PALETTE.accent : PALETTE.ink, {
          depthWrite: false,
        });
        if (isHero) heroTickMat = tickMat;
        const tick = new Mesh(new BoxGeometry(0.018, 0.008, 0.046), tickMat);
        if (isHero) tick.name = 'heroKnobTick';
        tick.position.set(0, 0.088, -0.028);
        spinner.add(tick);

        if (isHero) knobHolder.add(heroKnobGroup);
        deckGroup.add(knobHolder);
      }
    }

    addCylPart(deckGroup, sharedUniforms, {
      radiusTop: 0.16,
      radiusBottom: 0.175,
      height: 0.055,
      radialSegments: 24,
      x: -0.92,
      y: 0.036,
      z: 0.09,
      color: PALETTE.canvas,
      lineWidth: 1.45,
      outlinePx: 1.35,
    });

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 8; col++) {
        addBoxPart(deckGroup, sharedUniforms, {
          w: 0.21,
          h: 0.026,
          d: 0.145,
          x: -0.98 + col * 0.28,
          y: 0.022,
          z: 0.34 + row * 0.21,
          color: row === 0 && col < 3 ? PALETTE.well : PALETTE.canvas,
          lineWidth: 1.15,
          renderOrder: 3,
        });
      }
    }

    const rear = buildSynthRearPanel(group, sharedUniforms, {
      rearZ: -D / 2,
      yCenter: 0.255,
      bayWidth: 2.38,
      bayHeight: 0.42,
      xSpread: 1,
      dinScale: 0.92,
      labelGap: 0.182,
      labelH: 0.072,
    });

    root.add(group);
    variantControllers.groovebox = {
      group,
      rear,
      oledReadout,
      knobSpinner: heroKnobGroup,
      knobRingMat: heroKnobRingMat,
      knobTickMat: heroTickMat,
      spinAxis: 'y',
      sockets: {
        midiIn: { pos: rear.socketPositions.midiIn, normal: new Vector3(0, 0, -1) },
        midiOut: { pos: rear.socketPositions.midiOut, normal: new Vector3(0, 0, -1) },
        audioOut: { pos: rear.socketPositions.audioOut, normal: new Vector3(0, 0, -1) },
        legacyUsb: { pos: rear.socketPositions.legacyUsb, normal: new Vector3(0, 0, -1) },
        top: { pos: new Vector3(0, rearH + 0.06, 0), normal: new Vector3(0, 1, 0) },
        front: { pos: new Vector3(0, frontH * 0.65, D / 2 + 0.04), normal: new Vector3(0, 0, 1) },
      },
    };
  }

  /* -------- Variant B: 2U 19-Inch Rackmount Synth -------- */
  {
    const group = new Group();
    group.name = 'synth:rack';

    const W = 2.38;
    const D = 1.18;
    const H = 0.5;
    const footH = 0.025;
    const frontZ = D / 2;
    const rearZ = -D / 2;

    // Subtle chassis feet
    for (const sx of [-1.02, 1.02]) {
      for (const sz of [-0.42, 0.42]) {
        addCylPart(group, sharedUniforms, {
          radiusTop: 0.075,
          radiusBottom: 0.085,
          height: footH,
          radialSegments: 12,
          x: sx,
          y: footH / 2,
          z: sz,
          color: PALETTE.ink,
          hull: false,
          edges: false,
        });
      }
    }

    // Main 2U steel/aluminum chassis block
    addBoxPart(group, sharedUniforms, {
      w: W,
      h: H,
      d: D,
      y: footH + H / 2,
      color: PALETTE.canvas,
      lineWidth: 2.0,
      renderOrder: 3,
    });

    // Left & right 19" rack ears with screw mounting slots
    for (const side of [-1, 1]) {
      const earX = side * (W / 2 + 0.085);
      addBoxPart(group, sharedUniforms, {
        w: 0.17,
        h: H + 0.01,
        d: 0.055,
        x: earX,
        y: footH + H / 2,
        z: frontZ - 0.026,
        color: PALETTE.raised,
        lineWidth: 1.7,
        renderOrder: 3,
      });
      for (const sy of [footH + 0.12, footH + H - 0.12]) {
        const slot = new Mesh(
          new PlaneGeometry(0.082, 0.042),
          createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
        );
        slot.position.set(earX, sy, frontZ + 0.004);
        slot.renderOrder = 4;
        group.add(slot);
      }
    }

    // Recessed front faceplate (+Z)
    addBoxPart(group, sharedUniforms, {
      w: W - 0.14,
      h: H - 0.09,
      d: 0.018,
      y: footH + H / 2,
      z: frontZ + 0.006,
      color: PALETTE.raised,
      lineWidth: 1.25,
    });

    // Front OLED display window
    addBoxPart(group, sharedUniforms, {
      w: 0.88,
      h: 0.28,
      d: 0.014,
      x: -0.58,
      y: footH + H / 2,
      z: frontZ + 0.014,
      color: PALETTE.oledBorder,
      lineWidth: 1.35,
      renderOrder: 3,
    });
    const rackGlass = new Mesh(
      new PlaneGeometry(0.8, 0.22),
      createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
    );
    rackGlass.position.set(-0.58, footH + H / 2, frontZ + 0.023);
    rackGlass.renderOrder = 4;
    group.add(rackGlass);

    const oledReadout = createCharLcdReadout(0.74, 0.18, {
      zOffset: 0.004,
      tone: isSecondary ? 'cyan' : 'accent',
    });
    oledReadout.group.position.set(-0.58, footH + H / 2, frontZ + 0.024);
    group.add(oledReadout.group);

    // Stepped rotary encoder wheel on front faceplate (animates when knobSyncActive)
    const wheelHolder = new Group();
    wheelHolder.position.set(0.14, footH + H / 2, frontZ + 0.018);
    const wheelRingMat = createFlatFillMaterial(PALETTE.accent, {
      opacity: 0,
      depthWrite: false,
      side: DoubleSide,
    });
    wheelRingMat.userData.hiddenByState = true;
    const wheelRing = new Mesh(new RingGeometry(0.128, 0.156, 24), wheelRingMat);
    wheelRing.position.z = 0.002;
    wheelRing.renderOrder = 5;
    wheelHolder.add(wheelRing);

    const wheelSpinner = new Group();
    wheelSpinner.name = 'heroKnob';
    addCylPart(wheelSpinner, sharedUniforms, {
      radiusTop: 0.108,
      radiusBottom: 0.115,
      height: 0.072,
      radialSegments: 22,
      z: 0.036,
      rx: Math.PI / 2,
      color: PALETTE.canvas,
      lineWidth: 1.35,
      outlinePx: 1.25,
    });
    const wheelTickMat = createFlatFillMaterial(PALETTE.accent, { depthWrite: false });
    const wheelTick = new Mesh(new BoxGeometry(0.022, 0.056, 0.012), wheelTickMat);
    wheelTick.name = 'heroKnobTick';
    wheelTick.position.set(0, 0.058, 0.076);
    wheelSpinner.add(wheelTick);
    wheelHolder.add(wheelSpinner);
    group.add(wheelHolder);

    // Column + row of front patch-select buttons
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 4; c++) {
        addBoxPart(group, sharedUniforms, {
          w: 0.135,
          h: 0.095,
          d: 0.032,
          x: 0.48 + c * 0.18,
          y: footH + 0.165 + r * 0.165,
          z: frontZ + 0.022,
          color: r === 1 && c === 0 ? PALETTE.well : PALETTE.canvas,
          lineWidth: 1.1,
          renderOrder: 3,
        });
      }
    }

    // Top deck vent slits & rack label (make it unmistakably a 19" rack unit from above)
    for (let i = 0; i < 6; i++) {
      const vent = new Mesh(
        new PlaneGeometry(0.06, 0.56),
        createFlatFillMaterial(PALETTE.well, { depthWrite: false })
      );
      vent.rotation.x = -Math.PI / 2;
      vent.position.set(0.24 + i * 0.13, footH + H + 0.004, -0.02);
      vent.renderOrder = 3;
      group.add(vent);
    }

    const rear = buildSynthRearPanel(group, sharedUniforms, {
      rearZ,
      yCenter: 0.215,
      bayWidth: 2.18,
      bayHeight: 0.4,
      xSpread: 0.92,
      dinScale: 0.86,
      labelGap: 0.175,
      labelH: 0.068,
    });

    group.visible = false;
    root.add(group);
    variantControllers.rack = {
      group,
      rear,
      oledReadout,
      knobSpinner: wheelSpinner,
      knobRingMat: wheelRingMat,
      knobTickMat: wheelTickMat,
      spinAxis: 'z',
      sockets: {
        midiIn: { pos: rear.socketPositions.midiIn, normal: new Vector3(0, 0, -1) },
        midiOut: { pos: rear.socketPositions.midiOut, normal: new Vector3(0, 0, -1) },
        audioOut: { pos: rear.socketPositions.audioOut, normal: new Vector3(0, 0, -1) },
        legacyUsb: { pos: rear.socketPositions.legacyUsb, normal: new Vector3(0, 0, -1) },
        top: { pos: new Vector3(0, footH + H + 0.06, 0), normal: new Vector3(0, 1, 0) },
        front: { pos: new Vector3(0, footH + H * 0.5, frontZ + 0.06), normal: new Vector3(0, 0, 1) },
      },
    };
  }

  /* -------- Variant C: 49-Key Hardware Synthesizer -------- */
  {
    const group = new Group();
    group.name = 'synth:keyboard';

    const W = 2.86;
    const D = 1.38;
    const footH = 0.025;
    const frontZ = D / 2;
    const rearZ = -D / 2;
    const upperH = 0.33;

    // Subtle chassis feet
    for (const sx of [-1.2, 1.2]) {
      for (const sz of [-0.5, 0.5]) {
        addCylPart(group, sharedUniforms, {
          radiusTop: 0.08,
          radiusBottom: 0.09,
          height: footH,
          radialSegments: 12,
          x: sx,
          y: footH / 2,
          z: sz,
          color: PALETTE.ink,
          hull: false,
          edges: false,
        });
      }
    }

    // Lower full-width base tray under keybed & upper deck
    addBoxPart(group, sharedUniforms, {
      w: W,
      h: 0.12,
      d: D,
      y: footH + 0.06,
      color: PALETTE.canvas,
      lineWidth: 2.0,
      renderOrder: 3,
    });

    // Upper rear control housing
    addBoxPart(group, sharedUniforms, {
      w: W,
      h: upperH,
      d: 0.68,
      y: footH + upperH / 2,
      z: -0.35,
      color: PALETTE.canvas,
      lineWidth: 1.9,
      renderOrder: 3,
    });

    // End cheeks framing both sides cleanly
    for (const side of [-1, 1]) {
      addBoxPart(group, sharedUniforms, {
        w: 0.06,
        h: 0.18,
        d: D + 0.01,
        x: side * (W / 2 + 0.03),
        y: footH + 0.09,
        color: PALETTE.raised,
        lineWidth: 1.6,
        renderOrder: 3,
      });
    }

    // Left pitch-bend & mod wheel bay
    addBoxPart(group, sharedUniforms, {
      w: 0.38,
      h: 0.045,
      d: 0.54,
      x: -1.16,
      y: footH + 0.138,
      z: 0.35,
      color: PALETTE.well,
      lineWidth: 1.2,
    });
    for (const wx of [-1.23, -1.09]) {
      addCylPart(group, sharedUniforms, {
        radiusTop: 0.095,
        radiusBottom: 0.095,
        height: 0.05,
        radialSegments: 16,
        x: wx,
        y: footH + 0.165,
        z: 0.36,
        rz: Math.PI / 2,
        color: PALETTE.ink,
        edgeColor: PALETTE.ink,
        hull: false,
        edges: false,
      });
    }

    // Front 49-key-style white key bed (18 crisp visual key divisions)
    const keyBedW = 2.26;
    const keyBedX = 0.19;
    const keyBedD = 0.58;
    const keyBedZ = 0.35;
    addBoxPart(group, sharedUniforms, {
      w: keyBedW,
      h: 0.06,
      d: keyBedD,
      x: keyBedX,
      y: footH + 0.145,
      z: keyBedZ,
      color: PALETTE.oledInk,
      lineWidth: 1.4,
      renderOrder: 3,
    });

    const whiteCount = 18;
    const keyW = keyBedW / whiteCount;
    for (let i = 1; i < whiteCount; i++) {
      const div = new Mesh(
        new PlaneGeometry(0.011, keyBedD - 0.01),
        createFlatFillMaterial(PALETTE.ink, { depthWrite: false })
      );
      div.rotation.x = -Math.PI / 2;
      div.position.set(keyBedX - keyBedW / 2 + i * keyW, footH + 0.178, keyBedZ);
      div.renderOrder = 4;
      group.add(div);
    }

    // Dark raised 2+3 accidental (black) keys in classic piano grouping
    const blackPattern = [1, 1, 0, 1, 1, 1, 0];
    for (let i = 0; i < whiteCount - 1; i++) {
      if (!blackPattern[i % 7]) continue;
      addBoxPart(group, sharedUniforms, {
        w: keyW * 0.62,
        h: 0.056,
        d: keyBedD * 0.58,
        x: keyBedX - keyBedW / 2 + (i + 1) * keyW,
        y: footH + 0.204,
        z: keyBedZ - keyBedD * 0.2,
        color: PALETTE.ink,
        edgeColor: PALETTE.ink,
        edges: false,
        renderOrder: 5,
      });
    }

    // Upper control panel OLED display
    addBoxPart(group, sharedUniforms, {
      w: 0.88,
      h: 0.016,
      d: 0.34,
      x: -0.78,
      y: footH + upperH + 0.008,
      z: -0.35,
      color: PALETTE.oledBorder,
      lineWidth: 1.35,
      renderOrder: 3,
    });
    const keysGlass = new Mesh(
      new PlaneGeometry(0.8, 0.26),
      createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
    );
    keysGlass.rotation.x = -Math.PI / 2;
    keysGlass.position.set(-0.78, footH + upperH + 0.018, -0.35);
    keysGlass.renderOrder = 4;
    group.add(keysGlass);

    const oledReadout = createCharLcdReadout(0.74, 0.22, {
      zOffset: 0.005,
      tone: isSecondary ? 'cyan' : 'accent',
    });
    oledReadout.group.rotation.x = -Math.PI / 2;
    oledReadout.group.position.set(-0.78, footH + upperH + 0.019, -0.35);
    group.add(oledReadout.group);

    // Upper parameter knobs (index 0 is animated hero filter knob)
    const keysHeroSpinner = new Group();
    keysHeroSpinner.name = 'heroKnob';
    let keysHeroRingMat = null;
    let keysHeroTickMat = null;
    for (let i = 0; i < 6; i++) {
      const isHero = i === 0;
      const kh = new Group();
      kh.position.set(-0.08 + i * 0.26, footH + upperH, -0.34);

      if (isHero) {
        keysHeroRingMat = createFlatFillMaterial(PALETTE.accent, {
          opacity: 0,
          depthWrite: false,
          side: DoubleSide,
        });
        keysHeroRingMat.userData.hiddenByState = true;
        const ring = new Mesh(new RingGeometry(0.084, 0.112, 22), keysHeroRingMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.004;
        ring.renderOrder = 5;
        kh.add(ring);
      }

      const spinner = isHero ? keysHeroSpinner : kh;
      addCylPart(spinner, sharedUniforms, {
        radiusTop: 0.064,
        radiusBottom: 0.072,
        height: 0.078,
        radialSegments: 16,
        y: 0.039,
        color: PALETTE.canvas,
        lineWidth: 1.2,
        outlinePx: 1.15,
      });
      const tickMat = createFlatFillMaterial(isHero ? PALETTE.accent : PALETTE.ink, {
        depthWrite: false,
      });
      if (isHero) keysHeroTickMat = tickMat;
      const tick = new Mesh(new BoxGeometry(0.018, 0.008, 0.042), tickMat);
      if (isHero) tick.name = 'heroKnobTick';
      tick.position.set(0, 0.081, -0.025);
      spinner.add(tick);
      if (isHero) kh.add(keysHeroSpinner);
      group.add(kh);
    }

    const rear = buildSynthRearPanel(group, sharedUniforms, {
      rearZ,
      yCenter: 0.145,
      bayWidth: 2.52,
      bayHeight: 0.3,
      xSpread: 1.06,
      dinScale: 0.72,
      labelGap: 0.148,
      labelH: 0.06,
    });

    group.visible = false;
    root.add(group);
    variantControllers.keyboard = {
      group,
      rear,
      oledReadout,
      knobSpinner: keysHeroSpinner,
      knobRingMat: keysHeroRingMat,
      knobTickMat: keysHeroTickMat,
      spinAxis: 'y',
      sockets: {
        midiIn: { pos: rear.socketPositions.midiIn, normal: new Vector3(0, 0, -1) },
        midiOut: { pos: rear.socketPositions.midiOut, normal: new Vector3(0, 0, -1) },
        audioOut: { pos: rear.socketPositions.audioOut, normal: new Vector3(0, 0, -1) },
        legacyUsb: { pos: rear.socketPositions.legacyUsb, normal: new Vector3(0, 0, -1) },
        top: { pos: new Vector3(0, footH + upperH + 0.12, -0.34), normal: new Vector3(0, 1, 0) },
        front: { pos: new Vector3(0, footH + 0.12, frontZ + 0.04), normal: new Vector3(0, 0, 1) },
      },
    };
  }

  let variant = 'groovebox';
  let currentOpacity = 1;
  const activeSockets = {
    midiIn: {
      pos: variantControllers.groovebox.sockets.midiIn.pos.clone(),
      normal: variantControllers.groovebox.sockets.midiIn.normal.clone(),
    },
    midiOut: {
      pos: variantControllers.groovebox.sockets.midiOut.pos.clone(),
      normal: variantControllers.groovebox.sockets.midiOut.normal.clone(),
    },
    audioOut: {
      pos: variantControllers.groovebox.sockets.audioOut.pos.clone(),
      normal: variantControllers.groovebox.sockets.audioOut.normal.clone(),
    },
    legacyUsb: {
      pos: variantControllers.groovebox.sockets.legacyUsb.pos.clone(),
      normal: variantControllers.groovebox.sockets.legacyUsb.normal.clone(),
    },
    top: {
      pos: variantControllers.groovebox.sockets.top.pos.clone(),
      normal: variantControllers.groovebox.sockets.top.normal.clone(),
    },
    front: {
      pos: variantControllers.groovebox.sockets.front.pos.clone(),
      normal: variantControllers.groovebox.sockets.front.normal.clone(),
    },
  };

  function applyVariantVisibility() {
    for (const key of Object.keys(variantControllers)) {
      variantControllers[key].group.visible = key === variant;
    }
  }

  function setVariant(nextVariant) {
    const resolved = variantControllers[nextVariant] ? nextVariant : 'groovebox';
    if (resolved === variant) return;
    variant = resolved;
    const src = variantControllers[variant].sockets;
    for (const k of Object.keys(activeSockets)) {
      activeSockets[k].pos.copy(src[k].pos);
      activeSockets[k].normal.copy(src[k].normal);
    }
    applyActorOpacity(root, currentOpacity);
    applyVariantVisibility();
  }

  return {
    id,
    root,
    sockets: activeSockets,
    setVariant,
    getVariant: () => variant,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
      applyVariantVisibility();
    },
    getOpacity: () => currentOpacity,
    update(time, state) {
      const ctrl = variantControllers[variant];
      const syncing = Boolean(isSecondary ? state.synth2KnobSyncActive : state.knobSyncActive);
      const active = Boolean(state.screenActive || syncing);
      const phasedTime = time + phaseOffset;
      ctrl.oledReadout.update(phasedTime, { active, syncing });

      // Same helper as the on-screen knob. All three variants take it unchanged: the keyboard and
      // groovebox knobs turn about +y on a top face seen from above, the rack wheel about +z on a
      // front face seen from the front, so the viewer faces the axis each time, as on the screens.
      const spinAngle = syncedKnobAngle(phasedTime, syncing);
      if (ctrl.spinAxis === 'z') {
        ctrl.knobSpinner.rotation.z = spinAngle;
      } else {
        ctrl.knobSpinner.rotation.y = spinAngle;
      }
      const activeKnobColor = isSecondary ? PALETTE.cyan : PALETTE.accent;
      if (ctrl.knobRingMat) {
        ctrl.knobRingMat.color.set(activeKnobColor);
        ctrl.knobRingMat.userData.hiddenByState = !syncing;
        ctrl.knobRingMat.opacity = syncing ? currentOpacity : 0;
      }
      if (ctrl.knobTickMat) {
        ctrl.knobTickMat.color.set(syncing ? activeKnobColor : PALETTE.ink);
      }

      const dinInActive = Boolean(
        isSecondary ? state.synth2DinOutToInActive : state.dinOutToInActive
      );
      const dinOutActive = Boolean(
        isSecondary ? state.synth2DinInToOutActive : state.dinInToOutActive
      );

      ctrl.rear.midiInRing.userData.hiddenByState = !dinInActive;
      ctrl.rear.midiInRing.opacity = dinInActive ? currentOpacity : 0;
      ctrl.rear.midiOutRing.userData.hiddenByState = !dinOutActive;
      ctrl.rear.midiOutRing.opacity = dinOutActive ? currentOpacity : 0;
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                              2. INTERFACE                                  */
/* -------------------------------------------------------------------------- */
function buildInterfaceActor(sharedUniforms) {
  const root = new Group();
  root.name = 'actor:interface';

  const H = 0.24;

  // ---- Variant A: Single-Port Buffered USB-MIDI Interface (default) ----
  const singleGroup = new Group();
  const sW = 0.88;
  const sD = 0.54;

  addBoxPart(singleGroup, sharedUniforms, {
    w: sW,
    h: H,
    d: sD,
    y: H / 2,
    color: PALETTE.canvas,
    lineWidth: 1.85,
  });
  addBoxPart(singleGroup, sharedUniforms, {
    w: sW - 0.12,
    h: 0.012,
    d: sD - 0.16,
    y: H + 0.002,
    color: PALETTE.raised,
    lineWidth: 1.15,
  });
  addLabelPlate(singleGroup, 'MIDI I/F', {
    w: 0.62,
    h: 0.16,
    x: -0.05,
    y: H + 0.012,
    z: 0,
    rx: -Math.PI / 2,
    fg: PALETTE.ink,
    font: '700 40px ui-monospace, SFMono-Regular, Menlo, monospace',
  });

  const singleLedMat = createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false });
  const singleLed = new Mesh(new CircleGeometry(0.036, 16), singleLedMat);
  singleLed.rotation.x = -Math.PI / 2;
  singleLed.position.set(0.28, H + 0.014, -0.09);
  singleLed.renderOrder = 5;
  singleGroup.add(singleLed);

  const singleDinOut = addDinSocket(singleGroup, sharedUniforms, {
    x: -0.2,
    y: H / 2,
    z: -sD / 2 - 0.002,
    ry: Math.PI,
  });
  const singleDinIn = addDinSocket(singleGroup, sharedUniforms, {
    x: 0.2,
    y: H / 2,
    z: -sD / 2 - 0.002,
    ry: Math.PI,
  });

  addBoxPart(singleGroup, sharedUniforms, {
    w: 0.03,
    h: 0.085,
    d: 0.16,
    x: sW / 2 + 0.012,
    y: H / 2,
    z: 0,
    color: PALETTE.oledBorder,
    lineWidth: 1.25,
  });
  const singleUsbSlot = new Mesh(
    new PlaneGeometry(0.11, 0.042),
    createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
  );
  singleUsbSlot.position.set(sW / 2 + 0.029, H / 2, 0);
  singleUsbSlot.rotation.y = Math.PI / 2;
  singleUsbSlot.renderOrder = 4;
  singleGroup.add(singleUsbSlot);
  root.add(singleGroup);

  // ---- Variant B: Dual-Port (2-Port) Buffered USB-MIDI Interface ----
  const dualGroup = new Group();
  const dW = 1.44;
  const dD = 0.62;

  addBoxPart(dualGroup, sharedUniforms, {
    w: dW,
    h: H,
    d: dD,
    y: H / 2,
    color: PALETTE.canvas,
    lineWidth: 1.9,
  });
  addBoxPart(dualGroup, sharedUniforms, {
    w: dW - 0.14,
    h: 0.012,
    d: dD - 0.16,
    y: H + 0.002,
    color: PALETTE.raised,
    lineWidth: 1.15,
  });
  addLabelPlate(dualGroup, '2-PORT MIDI', {
    w: 0.94,
    h: 0.15,
    x: 0,
    y: H + 0.012,
    z: 0.07,
    rx: -Math.PI / 2,
    fg: PALETTE.ink,
    font: '700 36px ui-monospace, SFMono-Regular, Menlo, monospace',
    texW: 320,
    texH: 64,
  });

  // Dual status LEDs (P1 left -> Synth 1, P2 right -> Synth 2 for left/right zero-crossing symmetry)
  const p1LedMat = createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false });
  const p1Led = new Mesh(new CircleGeometry(0.032, 16), p1LedMat);
  p1Led.rotation.x = -Math.PI / 2;
  p1Led.position.set(-0.33, H + 0.014, -0.14);
  p1Led.renderOrder = 5;
  dualGroup.add(p1Led);
  addLabelPlate(dualGroup, 'P1', {
    w: 0.16,
    h: 0.075,
    x: -0.33,
    y: H + 0.014,
    z: -0.04,
    rx: -Math.PI / 2,
    fg: PALETTE.inkSecondary,
    font: '700 44px ui-monospace, SFMono-Regular, Menlo, monospace',
    texW: 128,
    texH: 64,
  });

  const p2LedMat = createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false });
  const p2Led = new Mesh(new CircleGeometry(0.032, 16), p2LedMat);
  p2Led.rotation.x = -Math.PI / 2;
  p2Led.position.set(0.33, H + 0.014, -0.14);
  p2Led.renderOrder = 5;
  dualGroup.add(p2Led);
  addLabelPlate(dualGroup, 'P2', {
    w: 0.16,
    h: 0.075,
    x: 0.33,
    y: H + 0.014,
    z: -0.04,
    rx: -Math.PI / 2,
    fg: PALETTE.inkSecondary,
    font: '700 44px ui-monospace, SFMono-Regular, Menlo, monospace',
    texW: 128,
    texH: 64,
  });

  // 4 rear -Z 5-pin DIN semicircle sockets ordered for perfect left/right zero-crossing symmetry:
  // Left pair (Port 1 -> synth at x = -2.35): dinOut (-0.48), dinIn (-0.18)
  // Right pair (Port 2 -> synth2 at x = +2.35): din2Out (+0.18), din2In (+0.48)
  const dualDinScale = 0.78;
  const dualDinOut = addDinSocket(dualGroup, sharedUniforms, {
    x: -0.48,
    y: H / 2,
    z: -dD / 2 - 0.002,
    ry: Math.PI,
  });
  dualDinOut.group.scale.setScalar(dualDinScale);

  const dualDinIn = addDinSocket(dualGroup, sharedUniforms, {
    x: -0.18,
    y: H / 2,
    z: -dD / 2 - 0.002,
    ry: Math.PI,
  });
  dualDinIn.group.scale.setScalar(dualDinScale);

  const dualDin2Out = addDinSocket(dualGroup, sharedUniforms, {
    x: 0.18,
    y: H / 2,
    z: -dD / 2 - 0.002,
    ry: Math.PI,
  });
  dualDin2Out.group.scale.setScalar(dualDinScale);

  const dualDin2In = addDinSocket(dualGroup, sharedUniforms, {
    x: 0.48,
    y: H / 2,
    z: -dD / 2 - 0.002,
    ry: Math.PI,
  });
  dualDin2In.group.scale.setScalar(dualDinScale);

  // Subtle rear divider between Port 2 and Port 1
  const divider = new Mesh(
    new PlaneGeometry(0.012, 0.15),
    createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false, side: DoubleSide })
  );
  divider.position.set(0, H / 2, -dD / 2 - 0.008);
  divider.renderOrder = 4;
  dualGroup.add(divider);

  // Right +X USB port
  addBoxPart(dualGroup, sharedUniforms, {
    w: 0.03,
    h: 0.085,
    d: 0.16,
    x: dW / 2 + 0.012,
    y: H / 2,
    z: 0,
    color: PALETTE.oledBorder,
    lineWidth: 1.25,
  });
  const dualUsbSlot = new Mesh(
    new PlaneGeometry(0.11, 0.042),
    createFlatFillMaterial(PALETTE.oled, { depthWrite: false })
  );
  dualUsbSlot.position.set(dW / 2 + 0.029, H / 2, 0);
  dualUsbSlot.rotation.y = Math.PI / 2;
  dualUsbSlot.renderOrder = 4;
  dualGroup.add(dualUsbSlot);

  dualGroup.visible = false;
  root.add(dualGroup);

  // Checkmark badge (shown subtly beside buffered box when badAdapterVisible is true)
  const okBadge = new Group();
  okBadge.position.set(0, H + 0.24, 0);
  const okCircle = new Mesh(
    new CircleGeometry(0.125, 22),
    createFlatFillMaterial(PALETTE.ink, { depthWrite: false, side: DoubleSide })
  );
  okBadge.add(okCircle);
  addLabelPlate(okBadge, '✓', {
    w: 0.18,
    h: 0.18,
    z: 0.004,
    fg: PALETTE.oledInk,
    font: '700 84px system-ui, sans-serif',
    texW: 128,
    texH: 128,
    renderOrder: 6,
  });
  okBadge.visible = false;
  root.add(okBadge);

  // Optional badAdapter child prop ($5 unbranded generic dongle with X mark)
  const badAdapterGroup = new Group();
  badAdapterGroup.position.set(0.95, 0, 0.06);

  addCylPart(badAdapterGroup, sharedUniforms, {
    radiusTop: 0.13,
    radiusBottom: 0.13,
    height: 0.08,
    radialSegments: 18,
    y: 0.04,
    color: PALETTE.well,
    edgeColor: PALETTE.hairlineStrong,
    lineWidth: 1.3,
    outlinePx: 1.2,
  });
  const coilPts = [
    new Vector3(-0.12, 0.04, 0),
    new Vector3(-0.32, 0.05, 0.12),
    new Vector3(-0.18, 0.05, 0.26),
    new Vector3(0.08, 0.04, 0.21),
    new Vector3(0.24, 0.04, 0.08),
  ];
  const coilGeo = new TubeGeometry(new CatmullRomCurve3(coilPts), 24, 0.018, 6, false);
  badAdapterGroup.add(new Mesh(coilGeo, createFlatFillMaterial(PALETTE.hairlineStrong)));

  addCrossMark(badAdapterGroup, {
    size: 0.32,
    thickness: 0.056,
    x: 0,
    y: 0.095,
    z: 0,
    rx: -Math.PI / 2,
    color: PALETTE.accent,
  });
  addCrossMark(badAdapterGroup, {
    size: 0.28,
    thickness: 0.05,
    x: 0,
    y: 0.28,
    z: 0,
    color: PALETTE.accent,
  });

  badAdapterGroup.visible = false;
  root.add(badAdapterGroup);

  const singleSockets = {
    dinOut: { pos: new Vector3(-0.2, H / 2, -sD / 2 - 0.045), normal: new Vector3(0, 0, -1) },
    dinIn: { pos: new Vector3(0.2, H / 2, -sD / 2 - 0.045), normal: new Vector3(0, 0, -1) },
    din2Out: { pos: new Vector3(-0.2, H / 2, -sD / 2 - 0.045), normal: new Vector3(0, 0, -1) },
    din2In: { pos: new Vector3(0.2, H / 2, -sD / 2 - 0.045), normal: new Vector3(0, 0, -1) },
    usb: { pos: new Vector3(sW / 2 + 0.042, H / 2, 0), normal: new Vector3(1, 0, 0) },
    top: { pos: new Vector3(0, H + 0.06, 0), normal: new Vector3(0, 1, 0) },
    badAdapter: { pos: new Vector3(0.95, 0.24, 0.06), normal: new Vector3(0, 1, 0) },
  };
  const dualSockets = {
    dinOut: { pos: new Vector3(-0.48, H / 2, -dD / 2 - 0.036), normal: new Vector3(0, 0, -1) },
    dinIn: { pos: new Vector3(-0.18, H / 2, -dD / 2 - 0.036), normal: new Vector3(0, 0, -1) },
    din2Out: { pos: new Vector3(0.18, H / 2, -dD / 2 - 0.036), normal: new Vector3(0, 0, -1) },
    din2In: { pos: new Vector3(0.48, H / 2, -dD / 2 - 0.036), normal: new Vector3(0, 0, -1) },
    usb: { pos: new Vector3(dW / 2 + 0.042, H / 2, 0), normal: new Vector3(1, 0, 0) },
    top: { pos: new Vector3(0, H + 0.06, 0), normal: new Vector3(0, 1, 0) },
    badAdapter: { pos: new Vector3(1.08, 0.24, 0.45), normal: new Vector3(0, 1, 0) },
  };

  let variant = 'single';
  let currentOpacity = 1;
  const activeSockets = {
    dinOut: { pos: singleSockets.dinOut.pos.clone(), normal: singleSockets.dinOut.normal.clone() },
    dinIn: { pos: singleSockets.dinIn.pos.clone(), normal: singleSockets.dinIn.normal.clone() },
    din2Out: { pos: singleSockets.din2Out.pos.clone(), normal: singleSockets.din2Out.normal.clone() },
    din2In: { pos: singleSockets.din2In.pos.clone(), normal: singleSockets.din2In.normal.clone() },
    usb: { pos: singleSockets.usb.pos.clone(), normal: singleSockets.usb.normal.clone() },
    top: { pos: singleSockets.top.pos.clone(), normal: singleSockets.top.normal.clone() },
    badAdapter: {
      pos: singleSockets.badAdapter.pos.clone(),
      normal: singleSockets.badAdapter.normal.clone(),
    },
  };

  function applyVariantVisibility() {
    singleGroup.visible = variant === 'single';
    dualGroup.visible = variant === 'dual';
  }

  function setVariant(nextVariant) {
    const resolved = nextVariant === 'dual' ? 'dual' : 'single';
    if (resolved === variant) return;
    variant = resolved;
    const src = variant === 'dual' ? dualSockets : singleSockets;
    for (const k of Object.keys(activeSockets)) {
      activeSockets[k].pos.copy(src[k].pos);
      activeSockets[k].normal.copy(src[k].normal);
    }
    badAdapterGroup.position.set(
      variant === 'dual' ? 1.08 : 0.95,
      0,
      variant === 'dual' ? 0.45 : 0.06
    );
    applyActorOpacity(root, currentOpacity);
    applyVariantVisibility();
  }

  return {
    id: 'interface',
    root,
    sockets: activeSockets,
    setVariant,
    getVariant: () => variant,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
      applyVariantVisibility();
    },
    getOpacity: () => currentOpacity,
    update(time, state) {
      const showBad = Boolean(state.badAdapterVisible) && currentOpacity > 0.02;
      badAdapterGroup.visible = showBad;
      okBadge.visible = showBad;

      const outActive = Boolean(state.dinOutToInActive);
      const inActive = Boolean(state.dinInToOutActive);
      const out2Active = Boolean(state.synth2DinOutToInActive);
      const in2Active = Boolean(state.synth2DinInToOutActive);

      const p1Active = Boolean(state.usbActive || outActive || inActive);
      const p2Active = Boolean(state.usbActive || out2Active || in2Active);

      singleLedMat.color.set(p1Active ? PALETTE.accent : PALETTE.inkSecondary);
      p1LedMat.color.set(p1Active ? PALETTE.accent : PALETTE.inkSecondary);
      p2LedMat.color.set(p2Active ? PALETTE.accent : PALETTE.inkSecondary);

      singleDinOut.activeRingMat.userData.hiddenByState = !outActive;
      singleDinOut.activeRingMat.opacity = outActive ? currentOpacity : 0;
      singleDinIn.activeRingMat.userData.hiddenByState = !inActive;
      singleDinIn.activeRingMat.opacity = inActive ? currentOpacity : 0;

      dualDinOut.activeRingMat.userData.hiddenByState = !outActive;
      dualDinOut.activeRingMat.opacity = outActive ? currentOpacity : 0;
      dualDinIn.activeRingMat.userData.hiddenByState = !inActive;
      dualDinIn.activeRingMat.opacity = inActive ? currentOpacity : 0;
      dualDin2Out.activeRingMat.userData.hiddenByState = !out2Active;
      dualDin2Out.activeRingMat.opacity = out2Active ? currentOpacity : 0;
      dualDin2In.activeRingMat.userData.hiddenByState = !in2Active;
      dualDin2In.activeRingMat.opacity = in2Active ? currentOpacity : 0;
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                               3. COMPUTER                                  */
/* -------------------------------------------------------------------------- */
function buildComputerActor(sharedUniforms) {
  const root = new Group();
  root.name = 'actor:computer';

  // ---- Variant A: Laptop ----
  const laptopGroup = new Group();
  const baseW = 1.62;
  const baseH = 0.072;
  const baseD = 1.1;

  addBoxPart(laptopGroup, sharedUniforms, {
    w: baseW,
    h: baseH,
    d: baseD,
    y: baseH / 2,
    color: PALETTE.canvas,
    lineWidth: 1.85,
  });

  // Recessed keyboard bed
  addBoxPart(laptopGroup, sharedUniforms, {
    w: 1.32,
    h: 0.008,
    d: 0.48,
    y: baseH + 0.002,
    z: -0.13,
    color: PALETTE.well,
    lineWidth: 1.15,
  });
  // Trackpad outline
  addBoxPart(laptopGroup, sharedUniforms, {
    w: 0.48,
    h: 0.006,
    d: 0.28,
    y: baseH + 0.002,
    z: 0.28,
    color: PALETTE.raised,
    lineWidth: 1.1,
  });

  // Hinged display lid angled back ~108° so the screen reads cleanly from the front 3/4 view
  const lidPivot = new Group();
  lidPivot.position.set(0, baseH, -baseD / 2 + 0.02);
  lidPivot.rotation.x = -0.34; // tilted back 19.5° from vertical
  laptopGroup.add(lidPivot);

  const lidW = 1.62;
  const lidH = 1.04;
  const lidT = 0.052;
  addBoxPart(lidPivot, sharedUniforms, {
    w: lidW,
    h: lidH,
    d: lidT,
    y: lidH / 2,
    z: -lidT / 2,
    color: PALETTE.canvas,
    lineWidth: 1.85,
  });

  // Dark OLED screen surface facing +Z
  const scrMat = createFlatFillMaterial(PALETTE.oled, {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const scr = new Mesh(new PlaneGeometry(1.44, 0.86), scrMat);
  scr.position.set(0, lidH / 2 + 0.01, 0.004);
  scr.renderOrder = 3;
  lidPivot.add(scr);

  // The keyboard synth's panel: header in its pair colour, live curve, six knobs like the hardware
  const laptopReadout = createPanelReadout(1.34, 0.76, {
    zOffset: 0.009,
    tone: 'accent',
    knobs: 6,
  });
  laptopReadout.group.position.set(0, lidH / 2 + 0.01, 0.002);
  lidPivot.add(laptopReadout.group);

  // The real app, shown over the drawn panel when a pose asks for it (the landing page).
  // It is not a flat fill, so applyActorOpacity leaves its depthWrite off; update() owns its
  // opacity. It sits in front of every screen mark (z 0.02 against their 0.013 at most).
  const appScreenMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  appScreenMat.userData.baseOpacity = 0;
  const appScreen = new Mesh(new PlaneGeometry(1.44, 0.86), appScreenMat);
  appScreen.name = 'laptopAppScreen';
  appScreen.position.set(0, lidH / 2 + 0.01, 0.02);
  appScreen.renderOrder = 8;
  appScreen.visible = false;
  lidPivot.add(appScreen);

  // Small side USB port marks (-X: usb & ctrlIn1, +X: virtualPort & ctrlIn2)
  for (const [px, pz] of [
    [-baseW / 2 - 0.005, 0.05],
    [-baseW / 2 - 0.005, -0.18],
    [baseW / 2 + 0.005, -0.08],
    [baseW / 2 + 0.005, -0.18],
  ]) {
    addBoxPart(laptopGroup, sharedUniforms, {
      w: 0.025,
      h: 0.03,
      d: 0.075,
      x: px,
      y: baseH * 0.52,
      z: pz,
      color: PALETTE.oled,
      edges: false,
    });
  }
  root.add(laptopGroup);

  // ---- Variant B: Compact Dedicated Spare Mac / Pi Host ----
  const compactGroup = new Group();
  const cSize = 0.92;
  const cH = 0.24;
  addBoxPart(compactGroup, sharedUniforms, {
    w: cSize,
    h: cH,
    d: cSize,
    y: cH / 2,
    color: PALETTE.canvas,
    lineWidth: 1.9,
  });
  addBoxPart(compactGroup, sharedUniforms, {
    w: cSize - 0.16,
    h: 0.01,
    d: cSize - 0.16,
    y: cH + 0.002,
    color: PALETTE.raised,
    lineWidth: 1.15,
  });
  addLabelPlate(compactGroup, 'HOST', {
    w: 0.48,
    h: 0.14,
    y: cH + 0.012,
    rx: -Math.PI / 2,
    fg: PALETTE.ink,
    font: '700 46px ui-monospace, SFMono-Regular, Menlo, monospace',
  });
  const compactLedMat = createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false });
  const compactLed = new Mesh(new CircleGeometry(0.026, 14), compactLedMat);
  compactLed.position.set(0.28, cH * 0.45, cSize / 2 + 0.008);
  compactLed.renderOrder = 4;
  compactGroup.add(compactLed);

  const compactTopLed = new Mesh(new CircleGeometry(0.032, 14), compactLedMat);
  compactTopLed.rotation.x = -Math.PI / 2;
  compactTopLed.position.set(0.26, cH + 0.014, 0.26);
  compactTopLed.renderOrder = 5;
  compactGroup.add(compactTopLed);

  compactGroup.visible = false;
  root.add(compactGroup);

  const laptopSockets = {
    usb: { pos: new Vector3(-baseW / 2 - 0.04, 0.04, 0.05), normal: new Vector3(-1, 0, 0) },
    ctrlIn1: { pos: new Vector3(-baseW / 2 - 0.03, 0.04, -0.18), normal: new Vector3(-1, 0, 0) },
    ctrlIn2: { pos: new Vector3(baseW / 2 + 0.03, 0.04, -0.18), normal: new Vector3(1, 0, 0) },
    virtualPort: { pos: new Vector3(baseW / 2 + 0.012, 0.04, -0.08), normal: new Vector3(1, 0, 0) },
    screen: { pos: new Vector3(0, 0.62, -0.66), normal: new Vector3(0, 0.32, 0.95) },
    top: { pos: new Vector3(0, 1.12, -0.82), normal: new Vector3(0, 1, 0) },
  };
  const compactSockets = {
    usb: { pos: new Vector3(-cSize / 2 - 0.04, 0.1, 0), normal: new Vector3(-1, 0, 0) },
    ctrlIn1: { pos: new Vector3(-cSize / 2 - 0.03, 0.1, -0.18), normal: new Vector3(-1, 0, 0) },
    ctrlIn2: { pos: new Vector3(cSize / 2 + 0.03, 0.1, -0.18), normal: new Vector3(1, 0, 0) },
    virtualPort: { pos: new Vector3(cSize / 2 + 0.012, 0.1, 0), normal: new Vector3(1, 0, 0) },
    screen: { pos: new Vector3(0, cH + 0.04, 0), normal: new Vector3(0, 1, 0) },
    top: { pos: new Vector3(0, cH + 0.08, 0), normal: new Vector3(0, 1, 0) },
  };

  let variant = 'laptop';
  let currentOpacity = 1;
  const activeSockets = {
    usb: { pos: laptopSockets.usb.pos.clone(), normal: laptopSockets.usb.normal.clone() },
    ctrlIn1: {
      pos: laptopSockets.ctrlIn1.pos.clone(),
      normal: laptopSockets.ctrlIn1.normal.clone(),
    },
    ctrlIn2: {
      pos: laptopSockets.ctrlIn2.pos.clone(),
      normal: laptopSockets.ctrlIn2.normal.clone(),
    },
    virtualPort: {
      pos: laptopSockets.virtualPort.pos.clone(),
      normal: laptopSockets.virtualPort.normal.clone(),
    },
    screen: { pos: laptopSockets.screen.pos.clone(), normal: laptopSockets.screen.normal.clone() },
    top: { pos: laptopSockets.top.pos.clone(), normal: laptopSockets.top.normal.clone() },
  };

  function setVariant(nextVariant) {
    const target = nextVariant === 'compact' ? 'compact' : 'laptop';
    if (target === variant) return;
    variant = target;
    laptopGroup.visible = variant === 'laptop';
    compactGroup.visible = variant === 'compact';

    const src = variant === 'compact' ? compactSockets : laptopSockets;
    for (const k of Object.keys(activeSockets)) {
      activeSockets[k].pos.copy(src[k].pos);
      activeSockets[k].normal.copy(src[k].normal);
    }
    applyActorOpacity(root, currentOpacity);
  }

  return {
    id: 'computer',
    root,
    sockets: activeSockets,
    setVariant,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
      if (variant === 'laptop') compactGroup.visible = false;
      else laptopGroup.visible = false;
    },
    getOpacity: () => currentOpacity,
    setAppScreenTexture(texture) {
      appScreenMat.map = texture;
      appScreenMat.needsUpdate = true;
    },
    update(time, state) {
      const active = Boolean(state.screenActive);
      const syncing = Boolean(state.knobSyncActive);
      laptopReadout.update(time, { active, syncing });
      scrMat.color.set(active ? PALETTE.oled : '#2A3039');
      compactLedMat.color.set(active || syncing ? PALETTE.accent : PALETTE.inkSecondary);
      const shown = appScreenMat.map ? Math.max(0, Math.min(1, state.appScreen ?? 0)) : 0;
      appScreenMat.userData.baseOpacity = shown;
      appScreenMat.opacity = shown * currentOpacity;
      appScreen.visible = shown > 0.004;
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                                4. TABLET                                   */
/*   HARD BRAND RULE: ZERO ports, ZERO cables, ZERO dongles on ALL 4 edges!   */
/* -------------------------------------------------------------------------- */
function buildTabletActor(sharedUniforms) {
  const root = new Group();
  root.name = 'actor:tablet';

  const W = 1.18;
  const D = 0.84;
  const T = 0.042;

  // Minimal rear low stand lip tucked cleanly behind center so all 4 edges sit in pure open air
  addBoxPart(root, sharedUniforms, {
    w: 0.42,
    h: 0.028,
    d: 0.24,
    y: 0.014,
    z: -0.06,
    color: PALETTE.raised,
    lineWidth: 1.15,
  });

  // Gently tilted slab, readable from the front 3/4 view
  const slabPivot = new Group();
  slabPivot.position.set(0, 0.145, 0);
  slabPivot.rotation.x = 0.36; // ~21° tilt toward front viewer
  root.add(slabPivot);

  const shape = createRoundedRectShape(W, D, 0.08);
  const bodyGeo = new ExtrudeGeometry(shape, { depth: T, bevelEnabled: false });
  bodyGeo.translate(0, 0, -T / 2);
  bodyGeo.rotateX(-Math.PI / 2);
  bodyGeo.computeBoundingSphere();

  const bodyMesh = new Mesh(bodyGeo, createFlatFillMaterial(PALETTE.canvas));
  slabPivot.add(bodyMesh);
  const bodyEdges = createThickEdges(bodyGeo, sharedUniforms, {
    thresholdAngle: 22,
    color: PALETTE.ink,
    lineWidth: 1.85,
    renderOrder: 3,
  });
  slabPivot.add(bodyEdges);

  // Dark screen face (sealed flat glass, zero side cutouts or connectors)
  const scrMat = createFlatFillMaterial(PALETTE.oled, {
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const scr = new Mesh(new PlaneGeometry(W - 0.14, D - 0.14), scrMat);
  scr.rotation.x = -Math.PI / 2;
  scr.position.y = T / 2 + 0.004;
  scr.renderOrder = 4;
  slabPivot.add(scr);

  // The rack synth's panel: header in its pair colour, live envelope, four knobs
  const tabletReadout = createPanelReadout(W - 0.24, D - 0.24, {
    zOffset: 0.006,
    tone: 'cyan',
    knobs: 4,
  });
  tabletReadout.group.rotation.x = -Math.PI / 2;
  tabletReadout.group.position.set(0, T / 2 + 0.005, 0);
  slabPivot.add(tabletReadout.group);

  // Only open-air spatial sockets — NO port sockets on tablet!
  const sockets = {
    top: { pos: new Vector3(0, 0.36, -0.14), normal: new Vector3(0, 1, 0) },
    center: { pos: new Vector3(0, 0.18, 0), normal: new Vector3(0, 1, 0) },
  };

  let currentOpacity = 1;
  return {
    id: 'tablet',
    root,
    sockets,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
    },
    getOpacity: () => currentOpacity,
    update(time, state) {
      const active = Boolean(state.screenActive);
      const syncing = Boolean(state.synth2KnobSyncActive);
      tabletReadout.update(time + 1.65, { active, syncing });
      scrMat.color.set(active ? PALETTE.oled : '#2A3039');
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                                 5. AUDIO                                   */
/* -------------------------------------------------------------------------- */
function buildAudioActor(sharedUniforms) {
  const root = new Group();
  root.name = 'actor:audio';

  // Central compact studio audio interface box
  addBoxPart(root, sharedUniforms, {
    w: 0.88,
    h: 0.24,
    d: 0.56,
    y: 0.12,
    color: PALETTE.canvas,
    lineWidth: 1.8,
  });

  // Twin front gain knobs
  for (const kx of [-0.22, 0.22]) {
    addCylPart(root, sharedUniforms, {
      radiusTop: 0.052,
      radiusBottom: 0.058,
      height: 0.06,
      radialSegments: 14,
      x: kx,
      y: 0.12,
      z: 0.305,
      rx: Math.PI / 2,
      color: PALETTE.raised,
      lineWidth: 1.15,
      outlinePx: 1.1,
    });
  }

  // Twin compact nearfield monitor speaker silhouettes flanking behind
  for (const sx of [-0.62, 0.62]) {
    addBoxPart(root, sharedUniforms, {
      w: 0.38,
      h: 0.54,
      d: 0.38,
      x: sx,
      y: 0.27,
      z: -0.08,
      color: PALETTE.raised,
      lineWidth: 1.75,
    });
    // Woofer circle + tweeter dot on front (+Z)
    const wooferRing = new Mesh(
      new RingGeometry(0.095, 0.122, 22),
      createFlatFillMaterial(PALETTE.ink, { depthWrite: false, side: DoubleSide })
    );
    wooferRing.position.set(sx, 0.21, 0.116);
    wooferRing.renderOrder = 4;
    root.add(wooferRing);

    const wooferCore = new Mesh(
      new CircleGeometry(0.042, 16),
      createFlatFillMaterial(PALETTE.well, { depthWrite: false })
    );
    wooferCore.position.set(sx, 0.21, 0.117);
    wooferCore.renderOrder = 4;
    root.add(wooferCore);

    const tweeter = new Mesh(
      new RingGeometry(0.036, 0.054, 16),
      createFlatFillMaterial(PALETTE.ink, { depthWrite: false, side: DoubleSide })
    );
    tweeter.position.set(sx, 0.41, 0.116);
    tweeter.renderOrder = 4;
    root.add(tweeter);
  }

  const sockets = {
    audioIn: { pos: new Vector3(-0.18, 0.12, 0.3), normal: new Vector3(0, 0, 1) },
    audioIn2: { pos: new Vector3(0.18, 0.12, 0.3), normal: new Vector3(0, 0, 1) },
    usbLink: { pos: new Vector3(0.48, 0.12, 0), normal: new Vector3(1, 0, 0) },
    top: { pos: new Vector3(0, 0.58, -0.08), normal: new Vector3(0, 1, 0) },
  };

  let currentOpacity = 1;
  return {
    id: 'audio',
    root,
    sockets,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
    },
    getOpacity: () => currentOpacity,
    update() {},
  };
}

/* -------------------------------------------------------------------------- */
/*                              6. WORKSTATION                                */
/* -------------------------------------------------------------------------- */
function buildWorkstationActor(sharedUniforms) {
  const root = new Group();
  root.name = 'actor:workstation';

  // Plinth base
  addBoxPart(root, sharedUniforms, {
    w: 0.92,
    h: 0.055,
    d: 0.56,
    y: 0.0275,
    color: PALETTE.canvas,
    lineWidth: 1.8,
  });
  addLabelPlate(root, 'DAW', {
    w: 0.42,
    h: 0.12,
    y: 0.062,
    z: 0.14,
    rx: -Math.PI / 2,
    fg: PALETTE.ink,
    font: '700 46px ui-monospace, SFMono-Regular, Menlo, monospace',
  });

  // Neck
  addBoxPart(root, sharedUniforms, {
    w: 0.18,
    h: 0.36,
    d: 0.12,
    y: 0.22,
    z: -0.12,
    color: PALETTE.raised,
    lineWidth: 1.5,
  });

  // Widescreen display panel
  const monW = 1.92;
  const monH = 1.02;
  const monY = 0.78;
  addBoxPart(root, sharedUniforms, {
    w: monW,
    h: monH,
    d: 0.072,
    y: monY,
    z: -0.06,
    color: PALETTE.canvas,
    lineWidth: 1.9,
  });

  const scr = new Mesh(
    new PlaneGeometry(monW - 0.14, monH - 0.14),
    createFlatFillMaterial(PALETTE.oled, {
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  scr.position.set(0, monY, -0.02);
  scr.renderOrder = 3;
  root.add(scr);

  // Horizontal DAW timeline tracks (minimalist IKEA geometric blocks).
  // The DAW is a ghost: clips and playhead are graphite only, never a pair colour.
  const tracks = [
    { y: 0.26, segments: [[-0.68, 0.38], [-0.12, 0.44], [0.46, 0.28]] },
    { y: 0.10, segments: [[-0.56, 0.62], [0.22, 0.48]] },
    { y: -0.06, segments: [[-0.72, 0.28], [-0.30, 0.32], [0.16, 0.56]] },
    { y: -0.22, segments: [[-0.44, 0.46], [0.14, 0.36], [0.58, 0.22]] },
  ];
  tracks.forEach((tr) => {
    const lane = new Mesh(
      new PlaneGeometry(monW - 0.26, 0.006),
      createFlatFillMaterial(PALETTE.oledBorder, { depthWrite: false })
    );
    lane.position.set(0, monY + tr.y, -0.017);
    lane.renderOrder = 4;
    root.add(lane);

    tr.segments.forEach(([sx, sw], si) => {
      const col = si % 2 === 0 ? PALETTE.oledInk : PALETTE.oledMuted;
      const clip = new Mesh(
        new PlaneGeometry(sw, 0.075),
        createFlatFillMaterial(col, { depthWrite: false })
      );
      clip.position.set(sx + sw / 2, monY + tr.y, -0.015);
      clip.renderOrder = 5;
      root.add(clip);
    });
  });

  // Animated playhead vertical bar
  const playhead = new Mesh(
    new PlaneGeometry(0.018, monH - 0.22),
    createFlatFillMaterial(PALETTE.oledInk, { depthWrite: false })
  );
  playhead.position.set(-0.2, monY, -0.012);
  playhead.renderOrder = 6;
  root.add(playhead);

  const sockets = {
    midiLink: { pos: new Vector3(-0.5, 0.06, 0.14), normal: new Vector3(-1, 0, 0) },
    // Where the dashed, optional plugin link from the computer ends. Not an audio connection.
    pluginLink: { pos: new Vector3(0.5, 0.06, 0.14), normal: new Vector3(1, 0, 0) },
    top: { pos: new Vector3(0, monY + monH / 2 + 0.08, -0.06), normal: new Vector3(0, 1, 0) },
  };

  let currentOpacity = 1;
  return {
    id: 'workstation',
    root,
    sockets,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
    },
    getOpacity: () => currentOpacity,
    update(time, state) {
      const span = monW - 0.36;
      const t = state.dawActive ? (time * 0.28) % 1 : 0.34;
      playhead.position.x = -span / 2 + t * span;
    },
  };
}

/* -------------------------------------------------------------------------- */
/*         7. CONTROLLER KEYS (61-key MIDI keyboard, always a ghost)          */
/* -------------------------------------------------------------------------- */
function buildMasterKeyboardActor(sharedUniforms, id) {
  const root = new Group();
  root.name = `actor:${id}`;
  const rearUsbX = -0.45;
  const footH = 0.024;

  // The whole 61-key controller, in one group under the actor root. It has no variants.
  const keyboardGroup = new Group();
  keyboardGroup.name = `${id}:keyboard`;

  const W = 3.26;
  const D = 1.22;
  const H = 0.23;

  // Subtle raised-tone feet so opacity = 0.5 shows zero dark X-ray spots through the chassis
  for (const sx of [-1.42, 1.42]) {
    for (const sz of [-0.46, 0.46]) {
      addCylPart(keyboardGroup, sharedUniforms, {
        radiusTop: 0.08,
        radiusBottom: 0.09,
        height: footH,
        radialSegments: 12,
        x: sx,
        y: footH / 2,
        z: sz,
        color: PALETTE.raised,
        hull: false,
        edges: false,
        renderOrder: 3,
      });
    }
  }

  addBoxPart(keyboardGroup, sharedUniforms, {
    w: W,
    h: H,
    d: D,
    y: footH + H / 2,
    color: PALETTE.canvas,
    lineWidth: 1.95,
    renderOrder: 3,
  });

  for (const s of [-1, 1]) {
    addBoxPart(keyboardGroup, sharedUniforms, {
      w: 0.06,
      h: H + 0.02,
      d: D + 0.01,
      x: s * (W / 2 + 0.03),
      y: footH + H / 2 + 0.01,
      color: PALETTE.raised,
      lineWidth: 1.65,
      renderOrder: 3,
    });
  }

  addBoxPart(keyboardGroup, sharedUniforms, {
    w: W - 0.14,
    h: 0.018,
    d: 0.34,
    y: footH + H + 0.008,
    z: -0.36,
    color: PALETTE.raised,
    lineWidth: 1.2,
    renderOrder: 3,
  });

  const kbActiveLedMat = createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false });
  const kbActiveLed = new Mesh(new CircleGeometry(0.036, 16), kbActiveLedMat);
  kbActiveLed.rotation.x = -Math.PI / 2;
  kbActiveLed.position.set(1.24, footH + H + 0.021, -0.36);
  kbActiveLed.renderOrder = 5;
  keyboardGroup.add(kbActiveLed);

  for (let i = 0; i < 4; i++) {
    addCylPart(keyboardGroup, sharedUniforms, {
      radiusTop: 0.044,
      radiusBottom: 0.05,
      height: 0.045,
      radialSegments: 12,
      x: 0.48 + i * 0.17,
      y: footH + H + 0.032,
      z: -0.36,
      color: PALETTE.canvas,
      lineWidth: 1.1,
      outlinePx: 1.0,
    });
  }

  addBoxPart(keyboardGroup, sharedUniforms, {
    w: 0.34,
    h: 0.036,
    d: 0.62,
    x: -1.36,
    y: footH + H + 0.014,
    z: 0.22,
    color: PALETTE.well,
    lineWidth: 1.15,
  });
  for (const wx of [-1.43, -1.29]) {
    addCylPart(keyboardGroup, sharedUniforms, {
      radiusTop: 0.092,
      radiusBottom: 0.092,
      height: 0.044,
      radialSegments: 14,
      x: wx,
      y: footH + H + 0.04,
      z: 0.22,
      rz: Math.PI / 2,
      color: PALETTE.ink,
      edgeColor: PALETTE.ink,
      hull: false,
      edges: false,
    });
  }
  const kbWheelDotMat = createFlatFillMaterial(PALETTE.inkSecondary, { depthWrite: false });
  const kbWheelDot = new Mesh(new CircleGeometry(0.022, 12), kbWheelDotMat);
  kbWheelDot.rotation.x = -Math.PI / 2;
  kbWheelDot.position.set(-1.36, footH + H + 0.036, -0.02);
  kbWheelDot.renderOrder = 5;
  keyboardGroup.add(kbWheelDot);

  const keyBedW = 2.66;
  const keyBedX = 0.2;
  const keyBedD = 0.66;
  const keyBedZ = 0.22;
  addBoxPart(keyboardGroup, sharedUniforms, {
    w: keyBedW,
    h: 0.048,
    d: keyBedD,
    x: keyBedX,
    y: footH + H + 0.022,
    z: keyBedZ,
    color: PALETTE.oledInk,
    lineWidth: 1.35,
    renderOrder: 3,
  });

  const whiteCount = 28;
  const keyW = keyBedW / whiteCount;
  for (let i = 1; i < whiteCount; i++) {
    const div = new Mesh(
      new PlaneGeometry(0.0085, keyBedD - 0.01),
      createFlatFillMaterial(PALETTE.ink, { depthWrite: false })
    );
    div.rotation.x = -Math.PI / 2;
    div.position.set(keyBedX - keyBedW / 2 + i * keyW, footH + H + 0.049, keyBedZ);
    div.renderOrder = 4;
    keyboardGroup.add(div);
  }

  const blackPattern = [1, 1, 0, 1, 1, 1, 0];
  for (let i = 0; i < whiteCount - 1; i++) {
    if (!blackPattern[i % 7]) continue;
    addBoxPart(keyboardGroup, sharedUniforms, {
      w: keyW * 0.62,
      h: 0.048,
      d: keyBedD * 0.56,
      x: keyBedX - keyBedW / 2 + (i + 1) * keyW,
      y: footH + H + 0.068,
      z: keyBedZ - keyBedD * 0.21,
      color: PALETTE.ink,
      edgeColor: PALETTE.ink,
      edges: false,
      renderOrder: 5,
    });
  }

  // Rear USB MIDI port recess
  addBoxPart(keyboardGroup, sharedUniforms, {
    w: 0.14,
    h: 0.065,
    d: 0.032,
    x: rearUsbX,
    y: 0.11,
    z: -D / 2 - 0.012,
    color: PALETTE.oled,
    edges: false,
  });
  root.add(keyboardGroup);

  // Rear-panel midiOut socket
  const sockets = {
    midiOut: { pos: new Vector3(rearUsbX, 0.11, -0.63), normal: new Vector3(0, 0, -1) },
    top: { pos: new Vector3(0, 0.34, 0.1), normal: new Vector3(0, 1, 0) },
  };

  let currentOpacity = 1;

  return {
    id,
    root,
    sockets,
    setOpacity(op) {
      currentOpacity = op;
      applyActorOpacity(root, op);
    },
    getOpacity: () => currentOpacity,
    update(time, state) {
      // A ghost: graphite only, never a pair colour.
      const active = Boolean(state.keys2Active);
      const col = active ? PALETTE.ink : PALETTE.inkSecondary;
      kbActiveLedMat.color.set(col);
      kbWheelDotMat.color.set(col);
    },
  };
}

export function createActors(sharedUniforms) {
  return {
    synth: buildSynthActor(sharedUniforms, { id: 'synth', phaseOffset: 0 }),
    synth2: buildSynthActor(sharedUniforms, { id: 'synth2', phaseOffset: 1.65 }),
    largeKeys2: buildMasterKeyboardActor(sharedUniforms, 'largeKeys2'),
    interface: buildInterfaceActor(sharedUniforms),
    computer: buildComputerActor(sharedUniforms),
    tablet: buildTabletActor(sharedUniforms),
    audio: buildAudioActor(sharedUniforms),
    workstation: buildWorkstationActor(sharedUniforms),
  };
}
