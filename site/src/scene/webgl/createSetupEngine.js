import gsap from 'gsap';
import {
  NoToneMapping,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from 'three';
import { computeBlendedProjectionMatrix, effectiveFrustumHeight } from '../sceneState.js';
import { ACTOR_IDS, createActors } from './actors.js';
import { CABLE_IDS, createCables, createDraftingGrid } from './cables.js';
import { createSharedLineUniforms, disposeSubtree } from './materials.js';

const DEG2RAD = Math.PI / 180;
const MIN_TWEEN_DURATION = 0.62;

function shortestAngleTarget(currentDeg, targetDeg) {
  let delta = ((targetDeg - currentDeg + 540) % 360) - 180;
  if (delta < -180) delta += 360;
  return currentDeg + delta;
}

/**
 * Client-only IKEA 2-color WebGL engine for /setup/.
 * Never executes anything at module top level so SSR prerender stays 100% pure.
 */
export function createSetupEngine({ canvas, onAnchorsUpdate, reducedMotion = false }) {
  if (!canvas) {
    throw new Error('createSetupEngine requires a canvas element');
  }

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 16 / 9, 0.5, 80);

  const sharedUniforms = createSharedLineUniforms();
  const draftingGrid = createDraftingGrid();
  scene.add(draftingGrid.group);

  const actors = createActors(sharedUniforms);
  for (const id of ACTOR_IDS) {
    scene.add(actors[id].root);
  }

  const cables = createCables(actors, sharedUniforms);
  scene.add(cables.group);

  // Mutable animation state driven by GSAP tweens
  const camState = {
    targetX: 0,
    targetY: 0.25,
    targetZ: 0,
    azimuthDeg: 28,
    elevationDeg: 26,
    distance: 11,
    frustumHeight: 5.5,
    perspFactor: 0,
  };

  const orbitState = {
    yawDeg: 0,
    pitchDeg: 0,
  };

  const actorTweens = {};
  for (const id of ACTOR_IDS) {
    actorTweens[id] = {
      x: 0,
      y: 0,
      z: 0,
      rotY: 0,
      opacity: 0,
    };
  }

  const cableTweens = {};
  for (const id of CABLE_IDS) {
    cableTweens[id] = {
      progress: 0,
      opacity: 0,
      tone: 'ink',
      pulse: 'none',
      dashed: false,
    };
  }

  const miscState = {
    gridOpacity: 0,
    wifiOpacity: 0,
    appScreen: 0,
    screenActive: false,
    badAdapterVisible: false,
    knobSyncActive: false,
    synth2KnobSyncActive: false,
    keys2Active: false,
    isOverhead: false,
    dawActive: false,
    wifiLink: { active: false, fromActor: 'computer', toActor: 'tablet', tone: 'accent' },
  };

  let callouts = [];
  let width = 1;
  let height = 1;
  let dpr = 1;
  let disposed = false;
  let hasInitializedPose = false;
  let rafId = 0;
  let lastFrameTime = performance.now();
  let elapsed = 0;
  let needsRender = true;
  let lastAnchorSig = '';
  let active = true;
  let appScreenRequested = false;
  // 0 until the app picture has arrived, then eased to 1, so it fades in over the drawn panel
  // instead of appearing in one frame. Kept apart from miscState, whose tweens each pose restarts.
  const appScreenLoad = { value: 0 };

  const tmpVec = new Vector3();
  const tmpTarget = new Vector3();

  // The rule lives in sceneState.js: the landing's poses need it to know what a view will show.
  function getEffectiveFrustumHeight(baseHeight, aspect) {
    return effectiveFrustumHeight(baseHeight, aspect, miscState.isOverhead);
  }

  function applyCamera() {
    const aspect = width / Math.max(height, 1);
    // The orbit offset is always applied, so it can ease back to zero after orbit ends rather
    // than vanish in one frame. SetupCanvas drives it to zero whenever the pose is not orbiting.
    const azDeg = camState.azimuthDeg + orbitState.yawDeg;
    const elDeg = Math.max(4, Math.min(89.6, camState.elevationDeg + orbitState.pitchDeg));

    const az = azDeg * DEG2RAD;
    const el = elDeg * DEG2RAD;
    const dist = Math.max(1.5, camState.distance);
    const cosEl = Math.cos(el);

    tmpTarget.set(camState.targetX, camState.targetY, camState.targetZ);
    camera.position.set(
      tmpTarget.x + dist * cosEl * Math.sin(az),
      tmpTarget.y + dist * Math.sin(el),
      tmpTarget.z + dist * cosEl * Math.cos(az)
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(tmpTarget);
    camera.updateMatrixWorld(true);

    const effFrustum = getEffectiveFrustumHeight(camState.frustumHeight, aspect);
    const projArray = computeBlendedProjectionMatrix({
      aspect,
      frustumHeight: effFrustum,
      distance: dist,
      near: 0.5,
      far: 80,
      perspFactor: camState.perspFactor,
    });

    camera.projectionMatrix.fromArray(projArray);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function projectCallouts() {
    if (!onAnchorsUpdate) return;
    if (!callouts || callouts.length === 0) {
      if (lastAnchorSig !== '') {
        lastAnchorSig = '';
        onAnchorsUpdate([]);
      }
      return;
    }

    const projected = [];
    let sig = '';

    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i];
      const actor = actors[c.actor];
      if (!actor || actor.getOpacity() < 0.15) {
        projected.push({
          id: c.id,
          label: c.label,
          sublabel: c.sublabel || '',
          tone: c.tone || 'ink',
          x: 0,
          y: 0,
          visible: false,
        });
        sig += `${c.id}:0|`;
        continue;
      }

      const sock = actor.sockets[c.socket] || actor.sockets.top;
      actor.root.updateMatrixWorld(false);
      tmpVec.copy(sock.pos).applyMatrix4(actor.root.matrixWorld);
      if (c.offset) {
        tmpVec.x += c.offset[0] || 0;
        tmpVec.y += c.offset[1] || 0;
        tmpVec.z += c.offset[2] || 0;
      }

      tmpVec.project(camera);
      const inFront = tmpVec.z >= -1 && tmpVec.z <= 1;
      const sx = (tmpVec.x * 0.5 + 0.5) * width;
      const sy = (-tmpVec.y * 0.5 + 0.5) * height;
      const onScreen = inFront && sx >= -20 && sx <= width + 20 && sy >= -20 && sy <= height + 20;

      const rx = Math.round(sx * 2) / 2;
      const ry = Math.round(sy * 2) / 2;
      const muted = Boolean(c.muted || actor.getOpacity() <= 0.62);

      projected.push({
        id: c.id,
        label: c.label,
        sublabel: c.sublabel || '',
        tone: c.tone || 'ink',
        x: rx,
        y: ry,
        visible: onScreen,
        muted,
      });
      sig += `${c.id}:${onScreen ? 1 : 0}:${rx}:${ry}:${c.label}:${c.tone}:${muted ? 1 : 0}|`;
    }

    if (sig !== lastAnchorSig) {
      lastAnchorSig = sig;
      onAnchorsUpdate(projected);
    }
  }

  function syncSceneFromState(timeSec) {
    for (const id of ACTOR_IDS) {
      const a = actors[id];
      const tw = actorTweens[id];
      a.root.position.set(tw.x, tw.y, tw.z);
      a.root.rotation.y = tw.rotY * DEG2RAD;
      a.setOpacity(tw.opacity);
    }

    const actorStateFlags = {
      screenActive: miscState.screenActive,
      badAdapterVisible: miscState.badAdapterVisible,
      knobSyncActive: miscState.knobSyncActive,
      synth2KnobSyncActive: miscState.synth2KnobSyncActive,
      keys2Active: miscState.keys2Active,
      appScreen: miscState.appScreen * appScreenLoad.value,
      usbActive: cableTweens.usb.opacity > 0.25 && cableTweens.usb.progress > 0.2,
      dinOutToInActive:
        cableTweens.dinOutToIn.opacity > 0.25 && cableTweens.dinOutToIn.progress > 0.2,
      dinInToOutActive:
        (cableTweens.dinInToOut.opacity > 0.25 && cableTweens.dinInToOut.progress > 0.2) ||
        (cableTweens.midiDirect.opacity > 0.25 && cableTweens.midiDirect.progress > 0.2),
      synth2DinOutToInActive:
        cableTweens.din2OutToIn.opacity > 0.25 && cableTweens.din2OutToIn.progress > 0.2,
      synth2DinInToOutActive:
        (cableTweens.din2InToOut.opacity > 0.25 && cableTweens.din2InToOut.progress > 0.2) ||
        (cableTweens.midi2Direct.opacity > 0.25 && cableTweens.midi2Direct.progress > 0.2),
      dawActive: miscState.dawActive && !reducedMotion,
    };

    const effectiveTime = reducedMotion ? 0 : timeSec;
    for (const id of ACTOR_IDS) {
      actors[id].update(effectiveTime, actorStateFlags);
    }

    cables.update(
      effectiveTime,
      cableTweens,
      {
        ...miscState.wifiLink,
        active: miscState.wifiOpacity > 0.01,
      },
      { reducedMotion }
    );

    draftingGrid.setOpacity(miscState.gridOpacity);
    applyCamera();
    projectCallouts();
  }

  function hasActiveAnimation() {
    if (reducedMotion) return false;
    if (
      miscState.knobSyncActive ||
      miscState.synth2KnobSyncActive ||
      miscState.keys2Active ||
      miscState.wifiOpacity > 0.01 ||
      miscState.dawActive
    ) {
      return true;
    }
    for (const id of CABLE_IDS) {
      const c = cableTweens[id];
      if (c.opacity > 0.01 && c.progress > 0.01 && c.pulse && c.pulse !== 'none') {
        return true;
      }
    }
    return false;
  }

  function renderOnce(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    if (!reducedMotion) elapsed += dt;

    syncSceneFromState(elapsed);
    renderer.render(scene, camera);
  }

  function tick(now) {
    if (disposed || !active) return;
    rafId = requestAnimationFrame(tick);

    if (document.hidden) {
      lastFrameTime = now;
      return;
    }

    const tweening = gsap.isTweening(camState) || gsap.isTweening(orbitState) || gsap.isTweening(miscState);
    if (needsRender || tweening || hasActiveAnimation()) {
      needsRender = false;
      renderOnce(now);
    } else {
      lastFrameTime = now;
    }
  }

  function setPose(pose, { immediate = false } = {}) {
    if (disposed || !pose) return;

    const snap = Boolean(immediate || reducedMotion || !hasInitializedPose);
    hasInitializedPose = true;
    const dur = snap ? 0 : MIN_TWEEN_DURATION;

    callouts = Array.isArray(pose.callouts) ? pose.callouts : [];
    miscState.isOverhead = Boolean(pose.isOverhead);
    miscState.screenActive = Boolean(pose.screenActive);
    miscState.badAdapterVisible = Boolean(pose.badAdapterVisible);
    miscState.knobSyncActive = Boolean(pose.knobSyncActive);
    miscState.synth2KnobSyncActive = Boolean(pose.synth2KnobSyncActive);
    miscState.keys2Active = Boolean(pose.keys2Active);
    miscState.dawActive = Boolean(
      pose.actors?.workstation?.visible && pose.actors.workstation.opacity > 0.1
    );
    miscState.wifiLink = pose.wifiLink || {
      active: false,
      fromActor: 'computer',
      toActor: 'tablet',
      tone: 'accent',
    };

    const markRender = () => {
      needsRender = true;
    };

    // Camera tween
    const cam = pose.camera || {};
    const targetPos = cam.target || [0, 0.25, 0];
    const nextAz = cam.azimuthDeg ?? 0;
    const destAz = snap ? nextAz : shortestAngleTarget(camState.azimuthDeg, nextAz);

    gsap.killTweensOf(camState);
    if (snap) {
      camState.targetX = targetPos[0];
      camState.targetY = targetPos[1];
      camState.targetZ = targetPos[2];
      camState.azimuthDeg = nextAz;
      camState.elevationDeg = cam.elevationDeg ?? 26;
      camState.distance = cam.distance ?? 11;
      camState.frustumHeight = cam.frustumHeight ?? 5.5;
      camState.perspFactor = cam.perspFactor ?? 0;
    } else {
      gsap.to(camState, {
        targetX: targetPos[0],
        targetY: targetPos[1],
        targetZ: targetPos[2],
        azimuthDeg: destAz,
        elevationDeg: cam.elevationDeg ?? 26,
        distance: cam.distance ?? 11,
        frustumHeight: cam.frustumHeight ?? 5.5,
        perspFactor: cam.perspFactor ?? 0,
        duration: dur * 1.12,
        ease: 'power3.inOut',
        onUpdate: markRender,
      });
    }

    // Actors tween
    for (const id of ACTOR_IDS) {
      const target = pose.actors?.[id];
      const tw = actorTweens[id];
      if (!target) continue;

      if (id === 'synth' && actors.synth.setVariant) {
        actors.synth.setVariant(target.variant || 'groovebox');
      }
      if (id === 'synth2' && actors.synth2?.setVariant) {
        actors.synth2.setVariant(target.variant || 'rack');
      }
      if (id === 'interface' && actors.interface?.setVariant) {
        actors.interface.setVariant(target.variant || 'single');
      }
      if (id === 'computer' && actors.computer.setVariant) {
        actors.computer.setVariant(target.variant || 'laptop');
      }

      const [tx, ty, tz] = target.position || [0, 0, 0];
      const tOp = target.visible === false ? 0 : (target.opacity ?? 1);
      const tRot = target.rotationYDeg ?? 0;
      const destRot = snap ? tRot : shortestAngleTarget(tw.rotY, tRot);

      gsap.killTweensOf(tw);
      if (snap) {
        tw.x = tx;
        tw.y = ty;
        tw.z = tz;
        tw.rotY = tRot;
        tw.opacity = tOp;
      } else {
        gsap.to(tw, {
          x: tx,
          y: ty,
          z: tz,
          rotY: destRot,
          opacity: tOp,
          duration: dur,
          ease: 'power3.inOut',
          onUpdate: markRender,
        });
      }
    }

    // Cables tween (color/pulse/dash update crisply per step; draw-on progress & opacity tween)
    for (const id of CABLE_IDS) {
      const target = pose.cables?.[id];
      const tw = cableTweens[id];
      if (!target) continue;

      tw.tone = target.tone || 'ink';
      tw.pulse = target.pulse || 'none';
      tw.dashed = Boolean(target.dashed);

      gsap.killTweensOf(tw);
      if (snap) {
        tw.progress = target.progress ?? 0;
        tw.opacity = target.opacity ?? 0;
      } else {
        const isDrawingIn = (target.progress ?? 0) > tw.progress + 0.05;
        gsap.to(tw, {
          progress: target.progress ?? 0,
          opacity: target.opacity ?? 0,
          duration: isDrawingIn ? dur * 1.15 : dur * 0.55,
          delay: isDrawingIn ? 0.14 : 0,
          ease: isDrawingIn ? 'power2.out' : 'power2.inOut',
          onUpdate: markRender,
        });
      }
    }

    // Drafting grid, Wi-Fi and the laptop's app screen
    const appScreenTarget = pose.screens?.computer === 'app' ? 1 : 0;
    gsap.killTweensOf(miscState);
    if (snap) {
      miscState.gridOpacity = pose.gridOpacity ?? 0;
      miscState.wifiOpacity = pose.wifiLink?.active ? 1 : 0;
      miscState.appScreen = appScreenTarget;
    } else {
      gsap.to(miscState, {
        gridOpacity: pose.gridOpacity ?? 0,
        wifiOpacity: pose.wifiLink?.active ? 1 : 0,
        appScreen: appScreenTarget,
        duration: dur * 0.9,
        ease: 'power2.inOut',
        onUpdate: markRender,
      });
    }

    needsRender = true;
    if (snap) {
      renderOnce(performance.now());
    }
  }

  function setOrbitOffset({ yawDeg = 0, pitchDeg = 0 } = {}) {
    if (disposed) return;
    const clampedYaw = Math.max(-40, Math.min(40, yawDeg));
    const clampedPitch = Math.max(-24, Math.min(24, pitchDeg));

    gsap.killTweensOf(orbitState);
    if (reducedMotion) {
      orbitState.yawDeg = clampedYaw;
      orbitState.pitchDeg = clampedPitch;
      needsRender = true;
      renderOnce(performance.now());
    } else {
      gsap.to(orbitState, {
        yawDeg: clampedYaw,
        pitchDeg: clampedPitch,
        duration: 0.18,
        ease: 'power2.out',
        onUpdate: () => {
          needsRender = true;
        },
      });
    }
  }

  function resize(nextWidth, nextHeight, nextDpr = 1) {
    if (disposed) return;
    width = Math.max(1, Math.round(nextWidth));
    height = Math.max(1, Math.round(nextHeight));
    dpr = Math.min(2, Math.max(1, nextDpr || 1));

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    sharedUniforms.uResolution.value.set(width, height);
    needsRender = true;
    if (hasInitializedPose) {
      renderOnce(performance.now());
    }
  }

  /**
   * Draws the current pose now rather than on the next frame, so whoever is about to reveal the
   * canvas reveals a picture. The first draw compiles the shaders; doing it here keeps that
   * pause before the reveal instead of in the middle of it.
   */
  function drawNow() {
    if (disposed || !hasInitializedPose) return;
    needsRender = false;
    renderOnce(performance.now());
  }

  /** Fetches the picture the laptop shows when a pose sets `screens.computer` to `'app'`. */
  function loadAppScreen(url) {
    if (disposed || appScreenRequested || !url) return;
    appScreenRequested = true;
    new TextureLoader().load(url, (texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = renderer.capabilities?.getMaxAnisotropy?.() ?? 1;
      actors.computer.setAppScreenTexture(texture);
      if (reducedMotion) {
        appScreenLoad.value = 1;
      } else {
        gsap.to(appScreenLoad, {
          value: 1,
          duration: 0.4,
          ease: 'power2.out',
          onUpdate: () => {
            needsRender = true;
          },
        });
      }
      needsRender = true;
    });
  }

  /** Stops the frame loop while the stage is off screen; one fresh frame is drawn on return. */
  function setActive(next) {
    const on = Boolean(next);
    if (disposed || on === active) return;
    active = on;
    if (active) {
      lastFrameTime = performance.now();
      needsRender = true;
      rafId = requestAnimationFrame(tick);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const handleVisibility = () => {
    if (!document.hidden && !disposed) {
      lastFrameTime = performance.now();
      needsRender = true;
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  rafId = requestAnimationFrame(tick);

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    document.removeEventListener('visibilitychange', handleVisibility);

    gsap.killTweensOf(camState);
    gsap.killTweensOf(orbitState);
    gsap.killTweensOf(miscState);
    gsap.killTweensOf(appScreenLoad);
    for (const id of ACTOR_IDS) gsap.killTweensOf(actorTweens[id]);
    for (const id of CABLE_IDS) gsap.killTweensOf(cableTweens[id]);

    cables.dispose();
    disposeSubtree(scene);
    renderer.dispose();
  }

  return {
    setPose,
    setOrbitOffset,
    resize,
    drawNow,
    loadAppScreen,
    setActive,
    dispose,
  };
}
