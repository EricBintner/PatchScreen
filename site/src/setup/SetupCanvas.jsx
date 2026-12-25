import { useEffect, useRef, useState } from 'react';

const MAX_CHIPS = 10;
const YAW_LIMIT = 38;
const PITCH_LIMIT = 22;
const DRAG_SENSITIVITY_YAW = 0.28;
const DRAG_SENSITIVITY_PITCH = 0.22;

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

function getPoseKey(pose) {
  return pose
    ? `${pose.sectionId}|${pose.subsectionId}|${Boolean(pose.detailActive)}|${pose.synthFormFactor}|${pose.synth2FormFactor}|${pose.actors?.largeKeys1?.variant || ''}|${pose.actors?.largeKeys2?.variant || ''}`
    : '';
}

/**
 * Thin client-only WebGL drafting stage wrapper.
 * Dynamic-imports `./webgl/createSetupEngine.js` strictly inside `useEffect`
 * so SSR prerendering and the landing page never load Three.js.
 */
export function SetupCanvas({ pose, onError, onToggleDetail, className = '' }) {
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
  const onErrorRef = useRef(onError);
  const orbitRef = useRef({ yawDeg: 0, pitchDeg: 0 });
  const dragStateRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startYaw: 0,
    startPitch: 0,
  });

  const [isDragging, setIsDragging] = useState(false);

  const detailActive = Boolean(pose?.detailActive);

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

  // Forward pose transitions (instant snap when only spread changed due to resize)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !pose) return;
    const poseKey = getPoseKey(pose);
    if (prevPoseKeyRef.current === poseKey) {
      engine.setPose(pose, { immediate: true });
    } else {
      prevPoseKeyRef.current = poseKey;
      engine.setPose(pose);
    }
    if (!pose.detailActive && (orbitRef.current.yawDeg !== 0 || orbitRef.current.pitchDeg !== 0)) {
      orbitRef.current = { yawDeg: 0, pitchDeg: 0 };
      engine.setOrbitOffset({ yawDeg: 0, pitchDeg: 0 });
    }
  }, [pose]);

  const handlePointerDown = (event) => {
    if (!poseRef.current?.detailActive) return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    dragStateRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startYaw: orbitRef.current.yawDeg,
      startPitch: orbitRef.current.pitchDeg,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (event) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const yawDeg = clamp(state.startYaw - dx * DRAG_SENSITIVITY_YAW, -YAW_LIMIT, YAW_LIMIT);
    const pitchDeg = clamp(state.startPitch + dy * DRAG_SENSITIVITY_PITCH, -PITCH_LIMIT, PITCH_LIMIT);
    orbitRef.current = { yawDeg, pitchDeg };
    engineRef.current?.setOrbitOffset({ yawDeg, pitchDeg });
  };

  const handlePointerEnd = (event) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== event.pointerId) return;
    dragStateRef.current = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      startYaw: 0,
      startPitch: 0,
    };
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setIsDragging(false);
  };

  const cursorClass = detailActive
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
      style={{ touchAction: detailActive ? 'none' : 'pan-y' }}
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
        aria-label={
          pose?.isOverhead
            ? 'Interactive overhead studio connection diagram'
            : detailActive
              ? 'Interactive 3D setup diagram'
              : 'Interactive technical setup diagram'
        }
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

      {/* Compact 2D | 3D toggle + subtle orbit hint */}
      <div
        className="absolute top-4 left-4 lg:top-5 lg:left-5 z-30 flex items-center gap-2"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {pose?.isOverhead ? (
          <span className="pointer-events-none inline-flex items-center px-2 py-0.5 rounded-[4px] border border-hairline-strong/80 bg-canvas/90 font-mono text-[9.5px] sm:text-[10px] tracking-[0.06em] uppercase text-ink-secondary">
            2D
          </span>
        ) : (
          <div
            role="group"
            aria-label="View mode"
            className="inline-flex items-center rounded-[4px] border border-hairline-strong/80 bg-canvas/92 p-0.5 shadow-[0_1px_0_rgba(255,255,255,0.5)]"
          >
            <button
              type="button"
              onClick={() => onToggleDetail?.(false)}
              aria-pressed={!detailActive}
              className={`px-2 py-0.5 rounded-[3px] font-mono text-[9.5px] sm:text-[10px] tracking-[0.06em] uppercase transition-colors ${
                !detailActive
                  ? 'bg-ink text-canvas font-semibold'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              2D
            </button>
            <button
              type="button"
              onClick={() => onToggleDetail?.(true)}
              aria-pressed={detailActive}
              className={`px-2 py-0.5 rounded-[3px] font-mono text-[9.5px] sm:text-[10px] tracking-[0.06em] uppercase transition-colors ${
                detailActive
                  ? 'bg-ink text-canvas font-semibold'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              3D
            </button>
          </div>
        )}
        {detailActive && !pose?.isOverhead && (
          <span className="pointer-events-none hidden sm:inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline bg-canvas/90 font-mono text-[10px] tracking-[0.05em] text-ink-secondary">
            Drag to orbit
          </span>
        )}
      </div>
    </div>
  );
}
