import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fadeIn } from '../lib/fadeIn';

const MAX_CHIPS = 10;
/** How long the drawn scene takes to fade in. */
const SCENE_FADE_MS = 300;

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

/**
 * Client-only WebGL stage: the engine, its canvas and the callout chips.
 * Dynamic-imports `./webgl/createSetupEngine.js` strictly inside `useEffect`, so SSR
 * prerendering and any page that never mounts this never load Three.js.
 *
 * The canvas and the chips stay hidden until the engine has drawn its first pose, then fade in
 * where they will stay; the sheet, the corner ticks and `children` are on show throughout. The
 * fade is stepped by frames (lib/fadeIn.js), not a CSS transition or a tween: both are cut
 * short, by the landing's pin moving the stage in the document and by the pause the first WebGL
 * frame causes, and the scene then cuts in instead of fading.
 *
 *  - `pose` / `poseKey`: a pose with a new key is eased to; a new pose with the same key is
 *    applied at once (the stage was resized).
 *  - `onEngine` / `containerRef`: for a parent that drives the engine itself (the `/setup/`
 *    orbit gesture). `onEngine` is called with the engine once it is running and with `null`
 *    when it is disposed; `containerRef` is a ref the parent owns, set to the root element.
 *  - `containerProps`: handlers and style for the root element.
 *  - `onReady`: called once, after the engine has drawn its first pose to the canvas.
 *  - `appScreenUrl`: the picture the laptop shows when a pose sets `screens.computer` to `'app'`.
 *    Read once, when the engine starts.
 *  - `pauseOffscreen`: stop the engine's frame loop while the stage is out of the viewport.
 *  - `framed`: paint the sheet colour and corner ticks (`/setup/`); off, the stage is transparent.
 */
export function SceneCanvas({
  pose,
  poseKey = '',
  ariaLabel,
  onEngine,
  containerRef: containerOut,
  containerProps,
  onError,
  onReady,
  appScreenUrl,
  pauseOffscreen = false,
  framed = true,
  className = '',
  children,
}) {
  const ownContainerRef = useRef(null);
  const containerRef = containerOut ?? ownContainerRef;
  const engineRef = useRef(null);

  const canvasRef = useRef(null);
  const drawingRef = useRef(null);
  const [drawn, setDrawn] = useState(false);
  const chipRefs = useRef([]);
  const chipBoxRefs = useRef([]);
  const chipGlyphRefs = useRef([]);
  const chipLabelRefs = useRef([]);
  const chipSubRefs = useRef([]);
  const chipStemRefs = useRef([]);

  const poseRef = useRef(pose);
  const poseKeyRef = useRef(poseKey);
  const prevKeyRef = useRef('');
  const onErrorRef = useRef(onError);
  const onEngineRef = useRef(onEngine);
  const onReadyRef = useRef(onReady);
  const appScreenUrlRef = useRef(appScreenUrl);
  const onScreenRef = useRef(true);

  useEffect(() => {
    poseRef.current = pose;
    poseKeyRef.current = poseKey;
  }, [pose, poseKey]);

  useEffect(() => {
    onErrorRef.current = onError;
    onEngineRef.current = onEngine;
    onReadyRef.current = onReady;
    appScreenUrlRef.current = appScreenUrl;
  }, [onError, onEngine, onReady, appScreenUrl]);

  // Mount the Three.js engine asynchronously, once, on the client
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
        onEngineRef.current?.(engine);

        const rect = container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        engine.resize(Math.max(1, rect.width), Math.max(1, rect.height), dpr);
        prevKeyRef.current = poseKeyRef.current;
        engine.setPose(poseRef.current, { immediate: true });
        if (!onScreenRef.current) engine.setActive(false);
        if (appScreenUrlRef.current) engine.loadAppScreen(appScreenUrlRef.current);
        engine.drawNow();
        setDrawn(true);
        onReadyRef.current?.();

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
      onEngineRef.current?.(null);
    };
  }, [containerRef]);

  // Fade the first drawing in. Set before paint, so it is never seen at full strength first.
  useLayoutEffect(() => {
    const drawing = drawingRef.current;
    if (!drawn || !drawing) return undefined;
    return fadeIn(drawing, SCENE_FADE_MS);
  }, [drawn]);

  // Forward the pose: eased when its key changed, at once when only its numbers did.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !pose) return;
    if (prevKeyRef.current === poseKey) {
      engine.setPose(pose, { immediate: true });
    } else {
      prevKeyRef.current = poseKey;
      engine.setPose(pose);
    }
  }, [pose, poseKey]);

  // Off screen (the story has scrolled away) the engine stops drawing.
  useEffect(() => {
    if (!pauseOffscreen || typeof IntersectionObserver === 'undefined') return undefined;
    const container = containerRef.current;
    if (!container) return undefined;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      onScreenRef.current = entry.isIntersecting;
      engineRef.current?.setActive(entry.isIntersecting);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      onScreenRef.current = true;
      engineRef.current?.setActive(true);
    };
  }, [pauseOffscreen, containerRef]);

  return (
    <div
      ref={containerRef}
      {...containerProps}
      className={`relative w-full h-full overflow-hidden select-none ${framed ? 'bg-canvas' : ''} ${className}`}
    >
      {framed && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-3 z-10">
          <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
          <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
          <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
          <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
        </div>
      )}

      {/* The drawing: hidden until the engine has drawn, then faded in */}
      <div ref={drawingRef} data-scene-drawing="" className={`absolute inset-0 ${drawn ? '' : 'opacity-0'}`}>
        {/* Single continuous WebGL canvas */}
        <canvas ref={canvasRef} className="block w-full h-full" aria-label={ariaLabel} aria-hidden={ariaLabel ? undefined : 'true'} />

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
      </div>

      {children}
    </div>
  );
}
