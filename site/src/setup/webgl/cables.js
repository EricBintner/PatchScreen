import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineSegments,
  Mesh,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import {
  PALETTE,
  createCableMaterial,
  createCableOutlineMaterial,
  createColor,
  createFlatFillMaterial,
  createOutlineMaterial,
} from './materials.js';
import { CABLE_IDS } from '../sections.js';

export { CABLE_IDS };

export const CABLE_SPECS = Object.freeze({
  // "The idea": one cable per synth, straight to the computer. Stands for a USB-MIDI cable.
  midiDirect: {
    from: { actor: 'synth', socket: 'midiOut' },
    to: { actor: 'computer', socket: 'usb' },
    radius: 0.022,
    plugKind: 'usb',
    routeKind: 'direct',
    hasPlug: true,
  },
  midi2Direct: {
    from: { actor: 'synth2', socket: 'midiOut' },
    to: { actor: 'computer', socket: 'ctrlIn2' },
    radius: 0.022,
    plugKind: 'usb',
    routeKind: 'direct',
    hasPlug: true,
  },
  usb: {
    from: { actor: 'interface', socket: 'usb' },
    to: { actor: 'computer', socket: 'usb' },
    radius: 0.02,
    plugKind: 'usb',
    routeKind: 'usb',
    hasPlug: true,
  },
  dinOutToIn: {
    from: { actor: 'interface', socket: 'dinOut' },
    to: { actor: 'synth', socket: 'midiIn' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'dinOuter',
    hasPlug: true,
  },
  dinInToOut: {
    from: { actor: 'synth', socket: 'midiOut' },
    to: { actor: 'interface', socket: 'dinIn' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'dinInner',
    hasPlug: true,
  },
  din2OutToIn: {
    from: { actor: 'interface', socket: 'din2Out' },
    to: { actor: 'synth2', socket: 'midiIn' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'din2Inner',
    hasPlug: true,
  },
  din2InToOut: {
    from: { actor: 'synth2', socket: 'midiOut' },
    to: { actor: 'interface', socket: 'din2In' },
    radius: 0.022,
    plugKind: 'din',
    routeKind: 'din2Outer',
    hasPlug: true,
  },
  keys2Hub: {
    from: { actor: 'largeKeys2', socket: 'midiOut' },
    to: { actor: 'computer', socket: 'ctrlIn2' },
    radius: 0.018,
    plugKind: 'usb',
    routeKind: 'keysRight',
    hasPlug: true,
  },
  audioDirect: {
    from: { actor: 'synth', socket: 'audioOut' },
    to: { actor: 'audio', socket: 'audioIn' },
    radius: 0.018,
    plugKind: 'trs',
    routeKind: 'audio',
    hasPlug: true,
  },
  dawVirtual: {
    from: { actor: 'computer', socket: 'virtualPort' },
    to: { actor: 'workstation', socket: 'pluginLink' },
    radius: 0.016,
    plugKind: 'none',
    routeKind: 'daw',
    hasPlug: false,
  },
});

function getToneColors(tone) {
  switch (tone) {
    case 'accent':
      return {
        core: PALETTE.accent,
        pulse: PALETTE.ink,
        halo: PALETTE.canvas,
        plug: PALETTE.accent,
      };
    case 'cyan':
      return {
        core: PALETTE.cyan,
        pulse: PALETTE.ink,
        halo: PALETTE.canvas,
        plug: PALETTE.cyan,
      };
    case 'inkCyan':
      return {
        core: PALETTE.ink,
        pulse: PALETTE.oledCyan,
        halo: PALETTE.canvas,
        plug: PALETTE.ink,
      };
    case 'ghost':
      return {
        core: PALETTE.hairlineStrong,
        pulse: PALETTE.inkSecondary,
        halo: PALETTE.canvas,
        plug: PALETTE.hairlineStrong,
      };
    default:
      return {
        core: PALETTE.ink,
        pulse: PALETTE.accent,
        halo: PALETTE.canvas,
        plug: PALETTE.ink,
      };
  }
}

function pulseModeToFloat(pulse) {
  if (pulse === 'forward') return 1;
  if (pulse === 'bidirectional') return 2;
  return 0;
}

function createPlugCap(kind, sharedUniforms) {
  const group = new Group();
  if (kind === 'none') return { group, setColor() {}, setOpacity() {} };

  const bodyMat = createFlatFillMaterial(PALETTE.ink, { opacity: 1 });
  const hullMat = createOutlineMaterial(sharedUniforms, {
    color: PALETTE.canvas,
    outlinePx: 1.5,
    opacity: 1,
  });

  if (kind === 'usb') {
    const geo = new BoxGeometry(0.085, 0.056, 0.14);
    const mesh = new Mesh(geo, bodyMat);
    const hull = new Mesh(geo, hullMat);
    group.add(hull, mesh);
  } else if (kind === 'trs') {
    const geo = new CylinderGeometry(0.036, 0.036, 0.16, 12);
    geo.rotateX(Math.PI / 2);
    const mesh = new Mesh(geo, bodyMat);
    const hull = new Mesh(geo, hullMat);
    group.add(hull, mesh);
  } else {
    // 5-pin DIN molded barrel plug
    const geo = new CylinderGeometry(0.068, 0.06, 0.165, 16);
    geo.rotateX(Math.PI / 2);
    const mesh = new Mesh(geo, bodyMat);
    const hull = new Mesh(geo, hullMat);
    group.add(hull, mesh);
  }

  return {
    group,
    setColor(hex) {
      bodyMat.color.set(hex);
    },
    setOpacity(op) {
      bodyMat.opacity = op;
      bodyMat.depthWrite = op > 0.12;
      hullMat.uniforms.uOpacity.value = op * 0.85;
      group.visible = op > 0.01;
    },
  };
}

/**
 * Computes world-space position and outward normal for an actor socket without allocating.
 */
function getWorldSocket(actor, socketName, outPos, outNormal, tmpQuat) {
  const sock = actor.sockets[socketName] || actor.sockets.top;
  actor.root.updateMatrixWorld(false);
  outPos.copy(sock.pos).applyMatrix4(actor.root.matrixWorld);
  actor.root.getWorldQuaternion(tmpQuat);
  outNormal.copy(sock.normal).applyQuaternion(tmpQuat).normalize();
}

/** Every route shape buildRoutePoints can draw. A spec's `routeKind` must be one of these. */
export const ROUTE_KINDS = Object.freeze([
  'direct',
  'dinOuter',
  'dinInner',
  'din2Inner',
  'din2Outer',
  'keysRight',
  'usb',
  'audio',
  'daw',
]);

/** Closest the direct route lets its last low point sit to the point where it turns into the port. */
const MIN_DIRECT_STEP = 0.2;

/**
 * The two loops a synth's pair of DIN cables make behind it, on their way to the MIDI interface.
 * Both synths' pairs use the same two shapes, so the pairs look alike.
 *  - wing:  how far behind the deeper of its two sockets the loop's lowest point lies;
 *  - reach: the furthest behind its own socket either end of the loop bends round. The synth's
 *           sockets stand well in front of the interface's, so without this the synth's end
 *           would run all the way back to the loop's depth before turning, and on a phone-width
 *           stage the rack synth's cables would be drawn against the tablet behind it;
 *  - stub:  the straight run out of each socket, which the plug sits on;
 *  - step:  how far each bend steps sideways toward the other end, and how far it stops short
 *           of the loop's depth;
 *  - bendY, lowY: heights of the bends and of the lowest point. The inner loop rides higher,
 *           so the pair reads as two cables from the front.
 */
const DIN_OUTER_LOOP = Object.freeze({
  wing: 0.42,
  reach: 0.5,
  stub: 0.2,
  step: [0.08, 0.1],
  bendY: 0.13,
  lowY: 0.12,
});
const DIN_INNER_LOOP = Object.freeze({
  wing: 0.26,
  reach: 0.34,
  stub: 0.13,
  step: [0.06, 0.08],
  bendY: 0.18,
  lowY: 0.19,
});

function dinLoopPoints(loop, pA, nA, pB, nB) {
  const backZ = Math.min(pA.z, pB.z) - loop.wing;
  const toward = pB.x < pA.x ? -1 : 1;
  const [stepX, stepZ] = loop.step;
  const bendZ = (socket) => Math.max(backZ + stepZ, socket.z - loop.reach);
  return [
    pA.clone(),
    pA.clone().addScaledVector(nA, loop.stub),
    new Vector3(pA.x + toward * stepX, loop.bendY, bendZ(pA)),
    new Vector3((pA.x + pB.x) * 0.5, loop.lowY, backZ),
    new Vector3(pB.x - toward * stepX, loop.bendY, bendZ(pB)),
    pB.clone().addScaledVector(nB, loop.stub),
    pB.clone(),
  ];
}

/**
 * The audio cable's run along the synth's rear, measured sideways from the audio jack to where
 * the cable has turned to run back. The jack is 0.5 right of the synth's centre; the laptop
 * reaches 0.9 left of it and its USB cable loops out to 1.4. On a desktop stage the DAW monitor's
 * edge stands 1.7 left of it. This turns the cable between the two, clear of both.
 */
const AUDIO_SIDE_RUN = 1.97;
/** How far behind the jack the cable is by the end of that turn. */
const AUDIO_TURN_DEPTH = 0.66;
/** Share of the way back to the speakers the cable covers before it cuts across to them. */
const AUDIO_BACK_SHARE = 0.7;
/** Outward drift per unit of that run back, and the least it drifts when the run is short. */
const AUDIO_DRIFT = 0.15;
const AUDIO_MIN_DRIFT = 0.3;

/**
 * Control points for one cable, from socket A (position pA, outward normal nA) to socket B.
 * Returns fresh vectors; the arguments are left untouched. Throws on a kind not in ROUTE_KINDS.
 */
export function buildRoutePoints(kind, pA, nA, pB, nB) {
  const pts = [];

  if (kind === 'direct') {
    // Leaves the synth's rear, runs low across the desk, and arrives square-on to the port.
    const leave = pA.clone().addScaledVector(nA, 0.26);
    const approach = pB.clone().addScaledVector(nB, 0.3);
    const gapZ = approach.z - leave.z;
    // The last low point steps back from the port toward the synth by 30% of the z gap. If the
    // gap is small that would land it almost on `approach` and crease the tube, so the step has
    // a floor. Every current layout steps at least 0.27, so the floor changes none of them.
    const back = leave.z >= approach.z ? 1 : -1;
    const stepZ = Math.max(MIN_DIRECT_STEP, Math.abs(gapZ) * 0.3);
    pts.push(
      pA.clone(),
      leave,
      new Vector3((leave.x + approach.x) * 0.5, 0.06, leave.z + gapZ * 0.35),
      new Vector3(approach.x, 0.06, approach.z + back * stepZ),
      approach,
      pB.clone()
    );
  } else if (kind === 'dinOuter' || kind === 'din2Outer') {
    pts.push(...dinLoopPoints(DIN_OUTER_LOOP, pA, nA, pB, nB));
  } else if (kind === 'dinInner' || kind === 'din2Inner') {
    pts.push(...dinLoopPoints(DIN_INNER_LOOP, pA, nA, pB, nB));
  } else if (kind === 'keysRight') {
    if (pB.x < -0.8) {
      // The computer stands on the far left: cross the open aisle in front of the MIDI
      // interface, well clear of the tablet on the right.
      pts.push(
        pA.clone(),
        new Vector3(pA.x, 0.065, pA.z - 0.22),
        new Vector3(0.85, 0.065, pA.z - 0.38),
        new Vector3(0.0, 0.065, 0.52),
        new Vector3(-0.92, 0.065, (0.52 + pB.z) * 0.5),
        pB.clone().addScaledVector(nB, 0.24),
        pB.clone()
      );
    } else {
      // The computer stands in the middle: sweep round the outside on the right.
      const outerX = Math.max(pA.x + 1.35, pB.x + 0.48);
      pts.push(
        pA.clone(),
        new Vector3(pA.x, 0.065, pA.z - 0.22),
        new Vector3(outerX, 0.065, pA.z - 0.36),
        new Vector3(outerX, 0.065, pB.z + 0.32),
        new Vector3(outerX - 0.28, 0.065, pB.z),
        pB.clone().addScaledVector(nB, 0.24),
        pB.clone()
      );
    }
  } else if (kind === 'usb') {
    if (pA.x > pB.x + 0.1 && pA.z > pB.z + 0.25) {
      // Proportional corridor wrap behind interface and clearly in front of computer base across all spreads.
      const z1 = pA.z + (pB.z - pA.z) * 0.36;
      const z2 = pA.z + (pB.z - pA.z) * 0.56;
      pts.push(
        pA.clone(),
        new Vector3(pA.x + 0.22, 0.068, pA.z),
        new Vector3(pA.x + 0.14, 0.055, z1),
        new Vector3(pB.x - 0.18, 0.055, z2),
        new Vector3(pB.x - 0.28, 0.055, pB.z),
        pB.clone()
      );
    } else {
      const midX = (pA.x + pB.x) * 0.5;
      const midZ = (pA.z + pB.z) * 0.5;
      pts.push(
        pA.clone(),
        pA.clone().addScaledVector(nA, 0.2),
        new Vector3(midX, 0.055, midZ + 0.04),
        pB.clone().addScaledVector(nB, 0.2),
        pB.clone()
      );
    }
  } else if (kind === 'audio') {
    // Synth straight to the speakers, never by way of the computer. The laptop stands behind the
    // synth on the same column and the speakers behind that, so the cable first runs low along
    // the synth's rear, turns back once it is out past the laptop's side, and only then heads
    // for the speakers.
    const side = pB.x < pA.x ? -1 : 1;
    const approach = pB.clone().addScaledVector(nB, 0.24);
    const turnX = pA.x + side * AUDIO_SIDE_RUN;
    const turnZ = pA.z - AUDIO_TURN_DEPTH;
    // From the turn it drifts outward as it runs back, and it cuts across to the speakers only
    // over the last stretch, so from the front it passes beside the laptop and the DAW monitor
    // rather than behind them.
    const backRun = (approach.z - turnZ) * AUDIO_BACK_SHARE;
    const drift = Math.min(
      Math.max(Math.abs(backRun) * AUDIO_DRIFT, AUDIO_MIN_DRIFT),
      Math.abs(approach.x - turnX) * 0.6
    );
    pts.push(
      pA.clone(),
      pA.clone().addScaledVector(nA, 0.24),
      new Vector3(pA.x + side * 0.36, 0.06, pA.z - 0.3),
      new Vector3(turnX - side * 0.2, 0.06, pA.z - 0.33),
      new Vector3(turnX, 0.06, turnZ),
      new Vector3(turnX + side * drift, 0.06, turnZ + backRun),
      approach,
      pB.clone()
    );
  } else if (kind === 'daw') {
    // dawVirtual: the dashed optional link, whichever side of the computer the DAW monitor is on
    if (pB.x < pA.x - 1.0) {
      const backZ = Math.min(pA.z, pB.z) - 0.48;
      pts.push(
        pA.clone(),
        new Vector3(pA.x + 0.22, 0.065, pA.z - 0.15),
        new Vector3(pA.x - 0.1, 0.065, backZ),
        new Vector3(pB.x + 0.18, 0.065, backZ),
        pB.clone().addScaledVector(nB, 0.2),
        pB.clone()
      );
    } else {
      const swingX = Math.max(pA.x, pB.x) + 0.42;
      const midZ = (pA.z + pB.z) * 0.5;
      pts.push(
        pA.clone(),
        pA.clone().addScaledVector(nA, 0.2),
        new Vector3(swingX, 0.065, midZ + 0.3),
        new Vector3(swingX, 0.065, midZ - 0.3),
        pB.clone().addScaledVector(nB, 0.2),
        pB.clone()
      );
    }
  } else {
    throw new Error(`Unknown cable route kind: ${kind}`);
  }

  return pts;
}

/** Routes made of short stubs at each end of long runs: the direct cables and the audio cable. */
const LONG_RUN_KINDS = new Set(['direct', 'audio']);

/**
 * The curve a cable's tube follows through its control points.
 * A long-run route has short stubs at each end of its long runs. A uniform Catmull-Rom overshoots
 * on such uneven spacing (an S-wiggle tighter than the tube itself where the cable meets the
 * port, and a bulge past each corner), so those routes are centripetal, which cannot overshoot.
 * The rest are as they were.
 */
export function createRouteCurve(routeKind, pts) {
  return LONG_RUN_KINDS.has(routeKind)
    ? new CatmullRomCurve3(pts, false, 'centripetal')
    : new CatmullRomCurve3(pts, false, 'catmullrom', 0.42);
}

const FINE_ROUTE_KINDS = new Set(['dinOuter', 'dinInner', 'din2Outer', 'din2Inner', 'keysRight']);

/** Tube segments along a cable. Long-run routes vary a lot in length, so theirs follow it. */
export function tubularSegmentsFor(routeKind, curve) {
  if (LONG_RUN_KINDS.has(routeKind)) {
    return Math.min(160, Math.max(56, Math.ceil(curve.getLength() / 0.05)));
  }
  return FINE_ROUTE_KINDS.has(routeKind) ? 56 : 40;
}

const WIFI_ARC_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vRadius;
  void main() {
    vUv = uv;
    vRadius = length(position.xz);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WIFI_ARC_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uPhase;
  uniform float uInnerRatio;

  varying vec2 vUv;
  varying float vRadius;

  void main() {
    if (uOpacity <= 0.005 || vRadius < uInnerRatio) discard;
    // Clean whole-dash count along arc angle with crisp end margins (no half-clipped dashes).
    if (vUv.x < 0.02 || vUv.x > 0.98) discard;
    float dash = fract(vUv.x * 9.0);
    if (dash > 0.58) discard;
    gl_FragColor = vec4(uColor, uOpacity * (0.48 + 0.52 * uPhase));
    #include <colorspace_fragment>
  }
`;

function createWifiLink() {
  const group = new Group();
  group.name = 'effect:wifiLink';
  group.visible = false;

  const arcCount = 4;
  const arcs = [];
  for (let i = 0; i < arcCount; i++) {
    // Narrower unit ring sector (-30.6°..+30.6° facing local +X); inner radius trimmed for constant world weight.
    const geo = new RingGeometry(0.72, 1.0, 36, 1, -Math.PI * 0.17, Math.PI * 0.34);
    geo.rotateX(-Math.PI / 2);
    const mat = new ShaderMaterial({
      vertexShader: WIFI_ARC_VERT,
      fragmentShader: WIFI_ARC_FRAG,
      uniforms: {
        uColor: { value: createColor(PALETTE.accent) },
        uOpacity: { value: 0 },
        uPhase: { value: 1 },
        uInnerRatio: { value: 0.94 },
      },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = 6;
    group.add(mesh);
    arcs.push({ mesh, mat, index: i });
  }

  // Small origin dot, in open air a little way out from the computer and never on the tablet
  const dotMat = createFlatFillMaterial(PALETTE.accent, { opacity: 0, depthWrite: false });
  const dot = new Mesh(new RingGeometry(0.01, 0.075, 16), dotMat);
  dot.rotation.x = -Math.PI / 2;
  dot.renderOrder = 6;
  group.add(dot);

  const tmpFrom = new Vector3();
  const tmpTo = new Vector3();
  const tmpDir = new Vector3();

  return {
    group,
    update(time, { active, fromActor, toActor, tone = 'accent', opacity = 1, reducedMotion = false }) {
      const targetOp = active ? opacity : 0;
      if (targetOp <= 0.008 || !fromActor || !toActor) {
        group.visible = false;
        return;
      }

      fromActor.root.updateMatrixWorld(false);
      toActor.root.updateMatrixWorld(false);
      tmpFrom.copy(fromActor.root.position);
      tmpTo.copy(toActor.root.position);
      tmpDir.subVectors(tmpTo, tmpFrom);
      tmpDir.y = 0;
      const dist = tmpDir.length();
      if (dist < 0.25) {
        group.visible = false;
        return;
      }
      tmpDir.divideScalar(dist);

      // Keep wide open-air clearance away from both devices (especially the wireless tablet!)
      const startDist = Math.min(1.12, dist * 0.22);
      const usableSpan = Math.max(0.6, dist - 2.25);
      group.visible = true;
      group.position.set(
        tmpFrom.x + tmpDir.x * startDist,
        0.42,
        tmpFrom.z + tmpDir.z * startDist
      );
      group.rotation.y = Math.atan2(-tmpDir.z, tmpDir.x);

      const hex = tone === 'cyan' ? PALETTE.cyan : tone === 'ink' ? PALETTE.ink : PALETTE.accent;
      dotMat.color.set(hex);
      dotMat.opacity = targetOp * 0.85;

      for (const a of arcs) {
        const phase = reducedMotion
          ? (a.index + 0.5) / arcCount
          : ((time * 0.55 + a.index / arcCount) % 1);
        const radius = 0.26 + phase * usableSpan;
        const fade = Math.sin(phase * Math.PI);
        a.mesh.scale.set(radius, 1, radius);
        a.mat.uniforms.uColor.value.set(hex);
        a.mat.uniforms.uOpacity.value = targetOp * fade * 0.95;
        a.mat.uniforms.uPhase.value = 1 - phase * 0.4;
        a.mat.uniforms.uInnerRatio.value = Math.max(
          0.72,
          Math.min(0.985, 1.0 - 0.075 / Math.max(radius, 0.25))
        );
      }
    },
  };
}

/**
 * Architectural drafting grid on desk plane y = -0.015. Hidden until given an opacity.
 */
export function createDraftingGrid() {
  const group = new Group();
  group.name = 'effect:draftingGrid';

  const half = 18;
  const minorStep = 0.5;
  const majorStep = 2.0;

  const minorVerts = [];
  const majorVerts = [];

  for (let v = -half; v <= half + 0.001; v += minorStep) {
    const isMajor = Math.abs(Math.round(v / majorStep) * majorStep - v) < 0.01;
    const target = isMajor ? majorVerts : minorVerts;
    target.push(v, -0.015, -half, v, -0.015, half);
    target.push(-half, -0.015, v, half, -0.015, v);
  }

  const minorGeo = new BufferGeometry();
  minorGeo.setAttribute('position', new Float32BufferAttribute(minorVerts, 3));
  // Smooth perimeter fade prevents hard grid cutoff edges on wide and ultrawide stages.
  const gridLineVert = /* glsl */ `
    varying vec2 vWorldXZ;
    void main() {
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vWorldXZ = worldPos.xz;
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `;
  const gridLineFrag = /* glsl */ `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying vec2 vWorldXZ;
    void main() {
      float edgeFade = smoothstep(17.8, 12.5, max(abs(vWorldXZ.x), abs(vWorldXZ.y)));
      float alpha = uOpacity * edgeFade;
      if (alpha <= 0.004) discard;
      gl_FragColor = vec4(uColor, alpha);
      #include <colorspace_fragment>
    }
  `;

  const minorLineMat = new ShaderMaterial({
    vertexShader: gridLineVert,
    fragmentShader: gridLineFrag,
    uniforms: {
      uColor: { value: createColor(PALETTE.hairline) },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

  const majorGeo = new BufferGeometry();
  majorGeo.setAttribute('position', new Float32BufferAttribute(majorVerts, 3));
  const majorLineMat = new ShaderMaterial({
    vertexShader: gridLineVert,
    fragmentShader: gridLineFrag,
    uniforms: {
      uColor: { value: createColor(PALETTE.hairlineStrong) },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

  group.add(new LineSegments(minorGeo, minorLineMat));
  group.add(new LineSegments(majorGeo, majorLineMat));
  group.visible = false;

  return {
    group,
    setOpacity(op) {
      const clamped = Math.max(0, Math.min(1, op));
      group.visible = clamped > 0.005;
      minorLineMat.uniforms.uOpacity.value = clamped * 0.55;
      majorLineMat.uniforms.uOpacity.value = clamped * 0.9;
    },
  };
}

export function createCables(actors, sharedUniforms) {
  const group = new Group();
  group.name = 'group:cables';

  const wifiLink = createWifiLink();
  group.add(wifiLink.group);

  const tmpPosA = new Vector3();
  const tmpNormA = new Vector3();
  const tmpPosB = new Vector3();
  const tmpNormB = new Vector3();
  const tmpQuat = new Quaternion();
  const tmpTip = new Vector3();
  const tmpTan = new Vector3();

  const entries = {};

  for (const id of CABLE_IDS) {
    const spec = CABLE_SPECS[id];
    const coreMat = createCableMaterial({ color: PALETTE.ink, pulseColor: PALETTE.accent, opacity: 0 });
    const haloMat = createCableOutlineMaterial(sharedUniforms, {
      color: PALETTE.canvas,
      outlinePx: 2.2,
      opacity: 0,
    });

    const coreMesh = new Mesh(new BufferGeometry(), coreMat);
    const haloMesh = new Mesh(new BufferGeometry(), haloMat);
    coreMesh.renderOrder = 3;
    haloMesh.renderOrder = 2;

    const plug = createPlugCap(spec.plugKind, sharedUniforms);
    plug.group.renderOrder = 4;

    group.add(haloMesh, coreMesh, plug.group);

    entries[id] = {
      id,
      spec,
      coreMesh,
      haloMesh,
      coreMat,
      haloMat,
      plug,
      curve: null,
      length: 1,
      lastSig: '',
    };
  }

  function rebuildIfMoved(entry) {
    const fromActor = actors[entry.spec.from.actor];
    const toActor = actors[entry.spec.to.actor];
    if (!fromActor || !toActor) return;

    getWorldSocket(fromActor, entry.spec.from.socket, tmpPosA, tmpNormA, tmpQuat);
    getWorldSocket(toActor, entry.spec.to.socket, tmpPosB, tmpNormB, tmpQuat);

    const sig =
      `${tmpPosA.x.toFixed(3)},${tmpPosA.y.toFixed(3)},${tmpPosA.z.toFixed(3)}|` +
      `${tmpNormA.x.toFixed(2)},${tmpNormA.z.toFixed(2)}|` +
      `${tmpPosB.x.toFixed(3)},${tmpPosB.y.toFixed(3)},${tmpPosB.z.toFixed(3)}|` +
      `${tmpNormB.x.toFixed(2)},${tmpNormB.z.toFixed(2)}`;

    if (sig === entry.lastSig && entry.curve) return;
    entry.lastSig = sig;

    const pts = buildRoutePoints(entry.spec.routeKind, tmpPosA, tmpNormA, tmpPosB, tmpNormB);
    const curve = createRouteCurve(entry.spec.routeKind, pts);
    const tubularSegs = tubularSegmentsFor(entry.spec.routeKind, curve);
    const newGeo = new TubeGeometry(curve, tubularSegs, entry.spec.radius, 8, false);

    entry.coreMesh.geometry.dispose();
    entry.haloMesh.geometry.dispose();
    entry.coreMesh.geometry = newGeo;
    entry.haloMesh.geometry = newGeo.clone();

    entry.curve = curve;
    entry.length = curve.getLength();
    entry.coreMat.uniforms.uLength.value = entry.length;
    entry.haloMat.uniforms.uLength.value = entry.length;
  }

  return {
    group,
    update(time, cableStates, wifiState, { reducedMotion = false } = {}) {
      const effectiveTime = reducedMotion ? 0 : time;

      for (const id of CABLE_IDS) {
        const entry = entries[id];
        const st = cableStates[id];
        if (!st) continue;

        const opacity = Math.max(0, Math.min(1, st.opacity ?? 0));
        const progress = Math.max(0, Math.min(1, st.progress ?? 0));
        const visible = opacity > 0.008 && progress > 0.004;

        entry.coreMesh.visible = visible;
        entry.haloMesh.visible = visible;
        entry.plug.group.visible = visible && entry.spec.hasPlug;

        if (!visible) continue;

        rebuildIfMoved(entry);
        if (!entry.curve) continue;

        const colors = getToneColors(st.tone);
        entry.coreMat.uniforms.uColor.value.set(colors.core);
        entry.coreMat.uniforms.uPulseColor.value.set(colors.pulse);
        entry.coreMat.uniforms.uOpacity.value = opacity;
        entry.coreMat.uniforms.uProgress.value = progress;
        entry.coreMat.uniforms.uTime.value = effectiveTime;
        entry.coreMat.uniforms.uDashed.value = st.dashed ? 1 : 0;
        entry.coreMat.uniforms.uPulseMode.value = reducedMotion ? 0 : pulseModeToFloat(st.pulse);

        entry.haloMat.uniforms.uColor.value.set(colors.halo);
        entry.haloMat.uniforms.uOpacity.value = opacity * 0.92;
        entry.haloMat.uniforms.uProgress.value = progress;
        entry.haloMat.uniforms.uDashed.value = st.dashed ? 1 : 0;

        if (entry.spec.hasPlug) {
          entry.curve.getPointAt(progress, tmpTip);
          entry.curve.getTangentAt(progress, tmpTan);
          entry.plug.group.position.copy(tmpTip);
          entry.plug.group.lookAt(
            tmpTip.x + tmpTan.x,
            tmpTip.y + tmpTan.y,
            tmpTip.z + tmpTan.z
          );
          entry.plug.setColor(colors.plug);
          entry.plug.setOpacity(opacity);
        }
      }

      wifiLink.update(effectiveTime, {
        active: Boolean(wifiState?.active),
        fromActor: actors[wifiState?.fromActor || 'computer'],
        toActor: actors[wifiState?.toActor || 'tablet'],
        tone: wifiState?.tone || 'accent',
        opacity: wifiState?.active ? 1 : 0,
        reducedMotion,
      });
    },
    dispose() {
      for (const id of CABLE_IDS) {
        const entry = entries[id];
        entry.coreMesh.geometry.dispose();
        entry.haloMesh.geometry.dispose();
        entry.coreMat.dispose();
        entry.haloMat.dispose();
      }
    },
  };
}
