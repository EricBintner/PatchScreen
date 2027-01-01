import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fadeIn } from '../../lib/fadeIn';
import { SceneCanvas } from '../../scene/SceneCanvas';
import { computeStageSpread } from '../../scene/sceneState';
import { getSectionAriaLabel } from '../../scene/sections';
import { APP_SCREEN_URL, landingScenario, resolveLandingPose } from './landingPose';
import { StopStill } from './StopStill';

/** How long the drawn scene takes to fade in. */
const SCENE_FADE_MS = 300;

/**
 * The landing chapter's backdrop: the `/setup/` scene in the stage's scene region, showing
 * whatever the current stop's pose says.
 *
 * The region stays empty until the engine has drawn, and the scene then fades in where it will
 * stay. The stop's still is a different drawing of the same desk (flat, smaller, elsewhere in
 * the region), so showing it first made the page open on one picture and swap to another. It
 * stands in only if WebGL fails.
 *
 * The fade is stepped by frames (lib/fadeIn.js), not a CSS transition or a tween: both are cut
 * short here, by the pin moving the stage in the document and by the pause the first WebGL frame
 * causes, and the scene then cuts in instead of fading.
 */
export function LandingScene({ stopId }) {
  const regionRef = useRef(null);
  const layerRef = useRef(null);
  const [spread, setSpread] = useState(0);
  const [aspect, setAspect] = useState(undefined);
  const [measured, setMeasured] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Desk spacing follows the region's width, as the stage's does on /setup/; the laptop close-up
  // follows its shape. Measured before the first paint, and the engine is not started until it
  // has been: a scene first drawn for an unmeasured region would jump once the size arrived.
  useLayoutEffect(() => {
    const el = regionRef.current;
    if (!el) return undefined;

    const applySize = (width, height) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
      if (height > 0) setAspect(Math.round((width / height) * 20) / 20);
      setMeasured(true);
    };

    const rect = el.getBoundingClientRect();
    applySize(rect.width, rect.height);

    if (typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applySize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  // Fade the drawn scene in. Set before paint, so the layer is never seen opaque and empty.
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!ready || !layer) return undefined;
    return fadeIn(layer, SCENE_FADE_MS);
  }, [ready]);

  const pose = useMemo(() => resolveLandingPose({ stopId, spread, aspect }), [stopId, spread, aspect]);
  const handleReady = useCallback(() => setReady(true), []);
  const handleError = useCallback(() => setFailed(true), []);

  // One name for the picture, whichever of the still and the canvas is showing.
  const label =
    stopId === 'edit'
      ? 'PatchScreen on a laptop, showing the whole synth on one screen'
      : `PatchScreen setup drawing: ${getSectionAriaLabel(landingScenario(stopId))}`;

  return (
    <div ref={regionRef} className="landing-scene" data-landing-scene={stopId} role="img" aria-label={label}>
      {failed && (
        <div aria-hidden="true" className="absolute inset-0">
          <StopStill stopId={stopId} />
        </div>
      )}
      {!failed && measured && (
        <div ref={layerRef} aria-hidden="true" className={`absolute inset-0 ${ready ? '' : 'opacity-0'}`}>
          <SceneCanvas
            pose={pose}
            poseKey={pose.stopId}
            appScreenUrl={APP_SCREEN_URL}
            pauseOffscreen
            framed={false}
            onReady={handleReady}
            onError={handleError}
          />
        </div>
      )}
    </div>
  );
}
