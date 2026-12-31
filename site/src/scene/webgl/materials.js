import {
  BackSide,
  CanvasTexture,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  FrontSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  ShaderMaterial,
  Vector2,
} from 'three';

/**
 * World B — Machined Aluminum & Braun Industrial palette (from site/src/tokens.css).
 * Kept strictly flat, unlit, and 2-color IKEA-manual crisp with surgical vermilion signal accent.
 */
export const PALETTE = Object.freeze({
  canvas: '#D2D7DE',
  raised: '#C6CCD4',
  well: '#B4BBC5',
  hairline: '#9AA2AE',
  hairlineStrong: '#737B87',
  ink: '#1E2228',
  inkSecondary: '#464E59',
  accent: '#D94E28',
  accentInk: '#FFFFFF',
  cyan: '#1496B8',
  oledCyan: '#29B6D8',
  oled: '#0C0F13',
  oledBorder: '#383F49',
  oledInk: '#EEF2F6',
  oledMuted: '#8E98A6',
});

export function createColor(hex) {
  return new Color(hex);
}

/**
 * Flat matte HLR fill material.
 * polygonOffset pushes fills slightly back in depth so crisp crease edges never z-fight.
 */
export function createFlatFillMaterial(hex = PALETTE.canvas, options = {}) {
  const mat = new MeshBasicMaterial({
    color: createColor(hex),
    transparent: true,
    opacity: options.opacity ?? 1,
    depthWrite: options.depthWrite ?? true,
    polygonOffset: options.polygonOffset ?? true,
    polygonOffsetFactor: options.polygonOffsetFactor ?? 1.5,
    polygonOffsetUnits: options.polygonOffsetUnits ?? 1.5,
    toneMapped: false,
    side: options.side ?? FrontSide,
  });
  mat.userData.baseOpacity = options.opacity ?? 1;
  mat.userData.isFlatFill = true;
  return mat;
}

const THICK_LINE_VERT = /* glsl */ `
  attribute vec3 instanceStart;
  attribute vec3 instanceEnd;

  uniform vec2 uResolution;
  uniform float uLineWidth;
  uniform float uDepthBias;

  varying float vAlong;

  void main() {
    vec4 clipStart = projectionMatrix * modelViewMatrix * vec4(instanceStart, 1.0);
    vec4 clipEnd = projectionMatrix * modelViewMatrix * vec4(instanceEnd, 1.0);

    // Guard against vertices behind the near plane in perspective/blended views.
    float wStart = max(clipStart.w, 0.001);
    float wEnd = max(clipEnd.w, 0.001);
    vec2 ndcStart = clipStart.xy / wStart;
    vec2 ndcEnd = clipEnd.xy / wEnd;

    vec2 screenDelta = (ndcEnd - ndcStart) * uResolution;
    float segLen = length(screenDelta);
    vec2 dir = segLen > 0.0001 ? screenDelta / segLen : vec2(1.0, 0.0);
    vec2 perp = vec2(-dir.y, dir.x);

    // position.x: 0 = start, 1 = end; position.y: -1..+1 across stroke width.
    vec4 clip = mix(clipStart, clipEnd, position.x);
    float halfWidth = uLineWidth * 0.5;
    vec2 capExt = dir * (position.x * 2.0 - 1.0) * (halfWidth * 0.42);
    vec2 pxOffset = perp * (position.y * halfWidth) + capExt;
    vec2 ndcOffset = (pxOffset * 2.0) / max(uResolution, vec2(1.0));

    clip.xy += ndcOffset * clip.w;
    clip.z -= uDepthBias * clip.w;

    vAlong = position.x;
    gl_Position = clip;
  }
`;

const THICK_LINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;

  void main() {
    if (uOpacity <= 0.005) discard;
    gl_FragColor = vec4(uColor, uOpacity);
    #include <colorspace_fragment>
  }
`;

/**
 * Shared resolution uniform updated on resize so every thick line and outline hull
 * maintains exact DPR-independent CSS pixel weight in both ortho and perspective modes.
 */
export function createSharedLineUniforms() {
  return {
    uResolution: { value: new Vector2(1280, 720) },
  };
}

/**
 * Builds crisp screen-space quad-expanded edges from any BufferGeometry using EdgesGeometry.
 * Solves WebGL's 1px gl.lineWidth clamp without pulling in examples/jsm/lines.
 */
export function createThickEdges(
  sourceGeometry,
  sharedUniforms,
  {
    thresholdAngle = 24,
    color = PALETTE.ink,
    lineWidth = 1.65,
    opacity = 1,
    depthBias = 0.00045,
    renderOrder = 2,
  } = {}
) {
  const edges = new EdgesGeometry(sourceGeometry, thresholdAngle);
  const posAttr = edges.getAttribute('position');
  const count = posAttr.count;
  const segCount = Math.floor(count / 2);

  const starts = new Float32Array(segCount * 3);
  const ends = new Float32Array(segCount * 3);
  for (let i = 0; i < segCount; i++) {
    const a = i * 2;
    const b = a + 1;
    starts[i * 3] = posAttr.getX(a);
    starts[i * 3 + 1] = posAttr.getY(a);
    starts[i * 3 + 2] = posAttr.getZ(a);
    ends[i * 3] = posAttr.getX(b);
    ends[i * 3 + 1] = posAttr.getY(b);
    ends[i * 3 + 2] = posAttr.getZ(b);
  }
  edges.dispose();

  const instGeo = new InstancedBufferGeometry();
  const quadVerts = new Float32Array([
    0, -1, 0,
    1, -1, 0,
    1, 1, 0,
    0, -1, 0,
    1, 1, 0,
    0, 1, 0,
  ]);
  instGeo.setAttribute('position', new Float32BufferAttribute(quadVerts, 3));
  instGeo.setAttribute('instanceStart', new InstancedBufferAttribute(starts, 3));
  instGeo.setAttribute('instanceEnd', new InstancedBufferAttribute(ends, 3));
  instGeo.instanceCount = segCount;
  instGeo.boundingSphere = sourceGeometry.boundingSphere
    ? sourceGeometry.boundingSphere.clone()
    : null;
  if (!instGeo.boundingSphere) {
    sourceGeometry.computeBoundingSphere();
    instGeo.boundingSphere = sourceGeometry.boundingSphere.clone();
  }

  const mat = new ShaderMaterial({
    vertexShader: THICK_LINE_VERT,
    fragmentShader: THICK_LINE_FRAG,
    uniforms: {
      uResolution: sharedUniforms.uResolution,
      uLineWidth: { value: lineWidth },
      uDepthBias: { value: depthBias },
      uColor: { value: createColor(color) },
      uOpacity: { value: opacity },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  mat.userData.baseOpacity = opacity;
  mat.userData.isOpacityUniform = true;

  const mesh = new Mesh(instGeo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  return mesh;
}

const OUTLINE_HULL_VERT = /* glsl */ `
  uniform vec2 uResolution;
  uniform float uOutlinePx;
  uniform float uDepthBias;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec3 viewNormal = normalize(normalMatrix * normal);
    vec4 clipNormal = projectionMatrix * vec4(viewNormal, 0.0);

    vec2 screenDir = clipNormal.xy;
    float len = length(screenDir);
    screenDir = len > 0.0001 ? screenDir / len : vec2(0.0, 0.0);

    vec2 ndcOffset = screenDir * (uOutlinePx * 2.0 / max(uResolution, vec2(1.0)));
    clipPos.xy += ndcOffset * clipPos.w;
    clipPos.z += uDepthBias * clipPos.w;
    gl_Position = clipPos;
  }
`;

const OUTLINE_HULL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uProgress;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.005 || vUv.x > uProgress) discard;
    gl_FragColor = vec4(uColor, uOpacity);
    #include <colorspace_fragment>
  }
`;

/**
 * Inverted-hull BackSide outline shader scaling smoothly in screen-space pixels
 * for both orthographic and perspective/blended projection matrices.
 */
export function createOutlineMaterial(
  sharedUniforms,
  {
    color = PALETTE.ink,
    outlinePx = 1.65,
    opacity = 1,
    depthBias = 0.00025,
    progress = 1,
  } = {}
) {
  const mat = new ShaderMaterial({
    vertexShader: OUTLINE_HULL_VERT,
    fragmentShader: OUTLINE_HULL_FRAG,
    uniforms: {
      uResolution: sharedUniforms.uResolution,
      uOutlinePx: { value: outlinePx },
      uDepthBias: { value: depthBias },
      uColor: { value: createColor(color) },
      uOpacity: { value: opacity },
      uProgress: { value: progress },
    },
    side: BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  mat.userData.baseOpacity = opacity;
  mat.userData.isOpacityUniform = true;
  return mat;
}

const CABLE_CORE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CABLE_CORE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uPulseColor;
  uniform float uOpacity;
  uniform float uProgress;
  uniform float uTime;
  uniform float uLength;
  uniform float uDashed;
  uniform float uPulseMode; // 0 = none, 1 = forward, 2 = bidirectional

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.005 || vUv.x > uProgress) discard;

    // Optional architectural dashed pattern (used on virtual DAW link).
    if (uDashed > 0.5) {
      float dashPhase = fract(vUv.x * max(uLength, 1.0) * 2.25);
      if (dashPhase > 0.56) discard;
    }

    vec3 col = uColor;

    // Crisp traveling pulses (no fuzzy bloom, clean IKEA drafting tick).
    if (uPulseMode > 0.5) {
      float freq = max(uLength * 0.52, 1.1);
      float pFwd = fract(vUv.x * freq - uTime * 0.72);
      float hitFwd = smoothstep(0.0, 0.04, pFwd) * (1.0 - smoothstep(0.16, 0.21, pFwd));

      float hit = hitFwd;
      if (uPulseMode > 1.5) {
        float pRev = fract(vUv.x * freq + uTime * 0.72 + 0.5);
        float hitRev = smoothstep(0.0, 0.04, pRev) * (1.0 - smoothstep(0.16, 0.21, pRev));
        hit = max(hit, hitRev);
      }
      col = mix(col, uPulseColor, hit);
    }

    gl_FragColor = vec4(col, uOpacity);
    #include <colorspace_fragment>
  }
`;

const CABLE_HULL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uProgress;
  uniform float uLength;
  uniform float uDashed;

  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.005 || vUv.x > uProgress) discard;
    if (uDashed > 0.5) {
      float dashPhase = fract(vUv.x * max(uLength, 1.0) * 2.25);
      if (dashPhase > 0.56) discard;
    }
    gl_FragColor = vec4(uColor, uOpacity);
    #include <colorspace_fragment>
  }
`;

export function createCableMaterial({
  color = PALETTE.ink,
  pulseColor = PALETTE.accent,
  opacity = 1,
} = {}) {
  return new ShaderMaterial({
    vertexShader: CABLE_CORE_VERT,
    fragmentShader: CABLE_CORE_FRAG,
    uniforms: {
      uColor: { value: createColor(color) },
      uPulseColor: { value: createColor(pulseColor) },
      uOpacity: { value: opacity },
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uLength: { value: 2 },
      uDashed: { value: 0 },
      uPulseMode: { value: 0 },
    },
    transparent: true,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
  });
}

export function createCableOutlineMaterial(
  sharedUniforms,
  { color = PALETTE.canvas, outlinePx = 2.0, opacity = 1 } = {}
) {
  return new ShaderMaterial({
    vertexShader: OUTLINE_HULL_VERT,
    fragmentShader: CABLE_HULL_FRAG,
    uniforms: {
      uResolution: sharedUniforms.uResolution,
      uOutlinePx: { value: outlinePx },
      uDepthBias: { value: 0.00018 },
      uColor: { value: createColor(color) },
      uOpacity: { value: opacity },
      uProgress: { value: 0 },
      uLength: { value: 2 },
      uDashed: { value: 0 },
    },
    side: BackSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/**
 * Generates a crisp monochrome/2-color technical label plaque texture for rear-panel
 * markings (e.g., "MIDI IN", "MIDI OUT", "AUDIO", "DAW") so 3D detail views stay razor-sharp.
 */
export function createLabelTexture(
  text,
  {
    width = 256,
    height = 72,
    bg = 'transparent',
    fg = PALETTE.ink,
    font = '700 38px ui-monospace, SFMono-Regular, Menlo, monospace',
    align = 'center',
    letterSpacing = 0,
  } = {}
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (bg !== 'transparent') {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.fillStyle = fg;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  const x = align === 'left' ? 12 : align === 'right' ? width - 12 : width / 2;
  if (letterSpacing && 'letterSpacing' in ctx) {
    ctx.letterSpacing = `${letterSpacing}px`;
  }
  ctx.fillText(text, x, height / 2 + 1);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Recursively updates actor opacity across both MeshBasicMaterial flat fills
 * and ShaderMaterial thick-edges / inverted-hull outlines.
 */
export function applyActorOpacity(group, opacity) {
  const clamped = Math.max(0, Math.min(1, opacity));
  group.visible = clamped > 0.008;
  if (!group.visible) return;

  group.traverse((obj) => {
    if (!obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (m.userData && m.userData.hiddenByState) {
        m.opacity = 0;
        if (m.uniforms && m.uniforms.uOpacity) m.uniforms.uOpacity.value = 0;
        continue;
      }
      const base = (m.userData && m.userData.baseOpacity !== undefined)
        ? m.userData.baseOpacity
        : 1;
      const next = base * clamped;
      if (m.uniforms && m.uniforms.uOpacity) {
        m.uniforms.uOpacity.value = next;
      } else {
        m.opacity = next;
      }
      if (m.userData && m.userData.isFlatFill) {
        m.depthWrite = next > 0.12;
      }
    }
  });
}

/**
 * Disposes every unique geometry, material, and map texture inside a Three.js Object3D subtree.
 */
export function disposeSubtree(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        materials.add(m);
        if (m.map) textures.add(m.map);
      }
    }
  });

  for (const t of textures) t.dispose();
  for (const m of materials) m.dispose();
  for (const g of geometries) g.dispose();
}
