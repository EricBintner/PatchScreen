import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_CHIPS = 10;
const YAW_LIMIT = 38;
const PITCH_LIMIT = 22;
const DRAG_SENSITIVITY_YAW = 0.28;
const DRAG_SENSITIVITY_PITCH = 0.22;
const DRAG_START_PX = 6;
// Lenis leaves touches alone while their target sits inside an element carrying this.
const LENIS_PREVENT_TOUCH = 'data-lenis-prevent-touch';

const IDLE_DRAG = Object.freeze({
  phase: 'idle',
  pointerId: null,
  startX: 0,
  startY: 0,
  startYaw: 0,
  startPitch: 0,
});

/** Appended to the canvas label so it says how much of the studio is drawn. */
const DETAIL_CLAUSE = {
  idea: 'showing the idea',
  connect: 'showing how it connects',
  studio: 'shown in your studio',
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function chipToneClasses(tone) {
  switch (tone) {
    case 'accent':
      return {
        box: 'bg-accent text-accent-ink border-[#B53E1E]',
        dot: 'bg-accent border-[#B53E1E]',
        glyph: null,
      };
    case 'cyan':
      return {
        box: 'bg-[#1496B8] text-white border-[#0F7490]',
        dot: 'bg-[#1496B8] border-[#0F7490]',
        glyph: null,
      };
    case 'ok':
      return {
        box: 'bg-canvas/95 text-ink border-ink',
        dot: 'bg-[#1F6E56] border-ink',
        glyph: '✓',
      };
    case 'ban':
      return {
        box: 'bg-canvas/95 text-ink border-accent',
        dot: 'bg-accent border-accent',
        glyph: '✗',
      };
    default:
      return {
        box: 'bg-canvas/95 text-ink border-hairline-strong',
        dot: 'bg-ink border-ink',
        glyph: null,
      };
  }
}

function getSceneKey(pose) {
  return pose ? `${pose.sectionId}|${pose.detailLevel}` : '';
}

function getPoseKey(pose) {
  return pose ? `${getSceneKey(pose)}|${Boolean(pose.detailActive)}` : '';
}

/**
 * What a pressed pointer that has moved by (dx, dy) is doing:
 * 'wait' (not far enough to tell), 'scroll' (a touch panning the page), or 'orbit'.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper, exported for its unit test
export function classifyDragStart({ dx, dy, pointerType }) {
  if (Math.hypot(dx, dy) < DRAG_START_PX) return 'wait';
  if (pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) return 'scroll';
  return 'orbit';
}

/**
 * Thin client-only WebGL drafting stage wrapper.
 * Dynamic-imports `./webgl/createSetupEngine.js` strictly inside `useEffect`
 * so SSR prerendering and the landing page never load Three.js.
 */
export function SetupCanvas({ pose, onError, onOrbitStart, onOrbitReset, className = '' }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const chipRefs = useRef([]);
  const chipBoxRefs = useRef([]);
  const chipGlyphRefs = useRef([]);
  const chipLabelRefs = useRef([]);
  const chipSubRefs = useRef([]);
  const chipStemRefs = useRef([]);

  const engineRef = useRef(null);
  const poseRef = useRef(pose);
  const prevPoseKeyRef = useRef('');
  const prevSceneKeyRef = useRef(getSceneKey(pose));
  const onErrorRef = useRef(onError);
  const orbitRef = useRef({ yawDeg: 0, pitchDeg: 0 });
  // phase: 'idle' → 'armed' (pressed, not yet a drag) → 'active' (orbiting, pointer captured)
  const dragStateRef = useRef(IDLE_DRAG);
  // True while a live drag has asked for orbit and its orbiting pose (a render later) is still due.
  const orbitRequestedRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);

  // Orbit is offered only while the wiring is on show; it begins on the first drag.
  const canOrbit = pose?.detailLevel === 'connect';
  const detailActive = Boolean(pose?.detailActive);

  const endDrag = useCallback(() => {
    const { phase, pointerId } = dragStateRef.current;
    dragStateRef.current = IDLE_DRAG;
    orbitRequestedRef.current = false;
    if (phase === 'active') {
      const container = containerRef.current;
      if (container?.hasPointerCapture?.(pointerId)) container.releasePointerCapture(pointerId);
      container?.removeAttribute(LENIS_PREVENT_TOUCH);
    }
    setIsDragging(false);
  }, []);

  useEffect(() => {
    poseRef.current = pose;
  }, [pose]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  // Mount Three.js engine asynchronously once on client
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return undefined;

    let cancelled = false;
    let engine = null;
    let resizeObserver = null;
    let contextLostTimer = null;

    const updateAnchors = (anchors = []) => {
      for (let i = 0; i < MAX_CHIPS; i += 1) {
        const el = chipRefs.current[i];
        if (!el) continue;
        const item = anchors[i];
        if (!item || !item.visible) {
          if (el.dataset.vis !== '0') {
            el.style.opacity = '0';
            el.dataset.vis = '0';
          }
          continue;
        }

        const x = Math.round(item.x * 10) / 10;
        const y = Math.round(item.y * 10) / 10;
        const muted = Boolean(item.muted);
        const nextOpacity = muted ? '0.58' : '1';
        el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
        if (el.dataset.vis !== '1' || el.dataset.muted !== (muted ? '1' : '0')) {
          el.style.opacity = nextOpacity;
          el.dataset.vis = '1';
          el.dataset.muted = muted ? '1' : '0';
        }

        const tone = item.tone || 'ink';
        if (el.dataset.tone !== tone) {
          el.dataset.tone = tone;
          const styles = chipToneClasses(tone);
          const boxEl = chipBoxRefs.current[i];
          const stemEl = chipStemRefs.current[i];
          const glyphEl = chipGlyphRefs.current[i];
          if (boxEl) {
            boxEl.className = `inline-flex items-center gap-1 sm:gap-1.5 px-1.5 py-0.5 sm:px-2 sm:py-0.5 rounded-[3px] border text-[9.5px] sm:text-[11px] leading-tight font-mono tracking-[0.02em] shadow-[0_1px_0_rgba(255,255,255,0.45)] whitespace-nowrap ${styles.box}`;
          }
          if (stemEl) {
            stemEl.className = `w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full border ${styles.dot}`;
          }
          const subToneEl = chipSubRefs.current[i];
          if (subToneEl) {
            subToneEl.className =
              tone === 'accent' || tone === 'cyan'
                ? 'hidden sm:block text-[10px] font-normal text-white/90'
                : 'hidden sm:block text-[10px] font-normal text-ink-secondary';
          }
          if (glyphEl) {
            if (styles.glyph) {
              glyphEl.textContent = styles.glyph;
              glyphEl.style.display = 'inline';
              glyphEl.className = tone === 'ok' ? 'text-[#1F6E56] font-bold' : 'text-accent font-bold';
            } else {
              glyphEl.textContent = '';
              glyphEl.style.display = 'none';
            }
          }
        }

        const labelEl = chipLabelRefs.current[i];
        const nextLabel = item.label || '';
        if (labelEl && labelEl.textContent !== nextLabel) {
          labelEl.textContent = nextLabel;
        }

        const subEl = chipSubRefs.current[i];
        const nextSub = item.sublabel || '';
        if (subEl) {
          if (subEl.textContent !== nextSub) {
            subEl.textContent = nextSub;
          }
          subEl.style.display = nextSub ? '' : 'none';
        }
      }
    };

    const handleContextLost = (event) => {
      event.preventDefault();
      if (contextLostTimer) window.clearTimeout(contextLostTimer);
      contextLostTimer = window.setTimeout(() => {
        if (!cancelled) {
          onErrorRef.current?.(new Error('WebGL context lost'));
        }
      }, 1500);
    };

    const handleContextRestored = () => {
      if (contextLostTimer) {
        window.clearTimeout(contextLostTimer);
        contextLostTimer = null;
      }
    };

    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    (async () => {
      try {
        const mod = await import('./webgl/createSetupEngine.js');
        if (cancelled) return;

        const reducedMotion =
          typeof window !== 'undefined' &&
          'matchMedia' in window &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        engine = mod.createSetupEngine({
          canvas,
          onAnchorsUpdate: updateAnchors,
          reducedMotion,
        });
        engineRef.current = engine;

        const rect = container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        engine.resize(Math.max(1, rect.width), Math.max(1, rect.height), dpr);
        prevPoseKeyRef.current = getPoseKey(poseRef.current);
        engine.setPose(poseRef.current, { immediate: true });

        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry || !engineRef.current) return;
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              engineRef.current.resize(width, height, Math.min(window.devicePixelRatio || 1, 2));
            }
          });
          resizeObserver.observe(container);
        }
      } catch (err) {
        if (!cancelled) {
          onErrorRef.current?.(err);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (contextLostTimer) window.clearTimeout(contextLostTimer);
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      if (resizeObserver) resizeObserver.disconnect();
      if (engine) {
        engine.dispose();
        engine = null;
      }
      engineRef.current = null;
    };
  }, []);

  // End a drag the new pose no longer supports, then forward the pose
  // (instant snap when only spread changed due to resize)
  useEffect(() => {
    const sceneKey = getSceneKey(pose);
    const sceneChanged = prevSceneKeyRef.current !== sceneKey;
    prevSceneKeyRef.current = sceneKey;
    const orbiting = Boolean(pose?.detailActive);
    if (orbiting || sceneChanged) orbitRequestedRef.current = false;
    // A drag that has just asked for orbit is still waiting for its pose: leave it be.
    const orbitOff = !orbiting && !orbitRequestedRef.current;
    if (sceneChanged || orbitOff) endDrag();

    const engine = engineRef.current;
    if (!engine || !pose) return;
    const poseKey = getPoseKey(pose);
    if (prevPoseKeyRef.current === poseKey) {
      engine.setPose(pose, { immediate: true });
    } else {
      prevPoseKeyRef.current = poseKey;
      engine.setPose(pose);
    }
    if (orbitOff && (orbitRef.current.yawDeg !== 0 || orbitRef.current.pitchDeg !== 0)) {
      orbitRef.current = { yawDeg: 0, pitchDeg: 0 };
      engine.setOrbitOffset({ yawDeg: 0, pitchDeg: 0 });
    }
  }, [pose, endDrag]);

  // Pressing only arms a drag: a click or tap must not tip the scene into perspective.
  const handlePointerDown = (event) => {
    if (poseRef.current?.detailLevel !== 'connect') return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    if (dragStateRef.current.phase === 'active') return;
    dragStateRef.current = {
      phase: 'armed',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startYaw: orbitRef.current.yawDeg,
      startPitch: orbitRef.current.pitchDeg,
    };
  };

  const handlePointerMove = (event) => {
    const state = dragStateRef.current;
    if (state.phase === 'idle' || state.pointerId !== event.pointerId) return;

    if (state.phase === 'armed') {
      // Nothing is captured yet, so a mouse or pen released outside the stage never told us.
      if (event.pointerType !== 'touch' && event.buttons === 0) {
        endDrag();
        return;
      }
      const start = classifyDragStart({
        dx: event.clientX - state.startX,
        dy: event.clientY - state.startY,
        pointerType: event.pointerType,
      });
      if (start === 'wait') return;
      if (start === 'scroll') {
        endDrag();
        return;
      }
      // Measure the rotation from here, so the scene does not jump by the threshold.
      dragStateRef.current = {
        ...state,
        phase: 'active',
        startX: event.clientX,
        startY: event.clientY,
      };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      event.currentTarget.setAttribute(LENIS_PREVENT_TOUCH, '');
      if (!poseRef.current?.detailActive) {
        orbitRequestedRef.current = true;
        onOrbitStart?.();
      }
      setIsDragging(true);
      return;
    }

    if (poseRef.current?.detailLevel !== 'connect') return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const yawDeg = clamp(state.startYaw - dx * DRAG_SENSITIVITY_YAW, -YAW_LIMIT, YAW_LIMIT);
    const pitchDeg = clamp(state.startPitch + dy * DRAG_SENSITIVITY_PITCH, -PITCH_LIMIT, PITCH_LIMIT);
    orbitRef.current = { yawDeg, pitchDeg };
    engineRef.current?.setOrbitOffset({ yawDeg, pitchDeg });
  };

  const handlePointerEnd = (event) => {
    const state = dragStateRef.current;
    if (state.phase === 'idle' || state.pointerId !== event.pointerId) return;
    endDrag();
  };

  const detailClause = DETAIL_CLAUSE[pose?.detailLevel];
  const diagramName = detailActive ? 'Interactive 3D setup diagram' : 'Interactive technical setup diagram';
  const canvasLabel = detailClause ? `${diagramName}, ${detailClause}` : diagramName;

  const cursorClass = canOrbit
    ? isDragging
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : 'cursor-default';

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden bg-canvas select-none ${cursorClass} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={{ touchAction: 'pan-y' }}
    >
      {/* Subtle machined drafting corner ticks */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-3 z-10">
        <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
        <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
        <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
        <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
      </div>

      {/* Single continuous WebGL canvas */}
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        aria-label={canvasLabel}
      />

      {/* Pre-allocated DOM callout chip overlay (updated via refs, zero React re-renders/frame) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {Array.from({ length: MAX_CHIPS }).map((_, idx) => (
          <div
            key={idx}
            ref={(el) => {
              chipRefs.current[idx] = el;
            }}
            data-vis="0"
            data-tone="ink"
            className="absolute top-0 left-0 flex flex-col items-center opacity-0 will-change-transform transition-opacity duration-150"
            style={{ transform: 'translate3d(-999px, -999px, 0)' }}
          >
            <div
              ref={(el) => {
                chipBoxRefs.current[idx] = el;
              }}
              className="inline-flex items-center gap-1 sm:gap-1.5 px-1.5 py-0.5 sm:px-2 sm:py-0.5 rounded-[3px] border text-[9.5px] sm:text-[11px] leading-tight font-mono tracking-[0.02em] whitespace-nowrap bg-canvas/95 text-ink border-hairline-strong"
            >
              <span
                ref={(el) => {
                  chipGlyphRefs.current[idx] = el;
                }}
                style={{ display: 'none' }}
              />
              <span className="flex flex-col">
                <span
                  ref={(el) => {
                    chipLabelRefs.current[idx] = el;
                  }}
                  className="font-semibold"
                />
                <span
                  ref={(el) => {
                    chipSubRefs.current[idx] = el;
                  }}
                  className="hidden sm:block text-[10px] font-normal text-ink-secondary"
                  style={{ display: 'none' }}
                />
              </span>
            </div>
            <span className="w-px h-1.5 sm:h-2.5 bg-hairline-strong/80" />
            <span
              ref={(el) => {
                chipStemRefs.current[idx] = el;
              }}
              className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full border bg-ink border-ink"
            />
          </div>
        ))}
      </div>

      {/* Orbit hint / reset, only while the wiring is on show */}
      {canOrbit && (
        <div className="absolute top-12 right-4 sm:top-4 lg:top-5 lg:right-5 z-30">
          {detailActive ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onOrbitReset?.()}
              className="inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline-strong/80 bg-canvas/92 font-mono text-[10px] tracking-[0.05em] text-ink hover:border-ink"
            >
              Reset view
            </button>
          ) : (
            <span
              aria-hidden="true"
              className="pointer-events-none hidden sm:inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline bg-canvas/90 font-mono text-[10px] tracking-[0.05em] text-ink-secondary"
            >
              Drag to rotate
            </span>
          )}
        </div>
      )}
    </div>
  );
}
