import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SceneCanvas } from '../../scene/SceneCanvas';
import { computeStageSpread } from '../../scene/sceneState';
import { getSectionAriaLabel } from '../../scene/sections';
import { APP_SCREEN_URL, landingScenario, resolveLandingPose } from './landingPose';
import { StopStill } from './StopStill';

/**
 * The landing chapter's backdrop: the `/setup/` scene in the stage's scene region, showing
 * whatever the current stop's pose says. Until the engine has drawn, and if WebGL fails, the
 * stop's still drawing stands in.
 */
export function LandingScene({ stopId }) {
  const regionRef = useRef(null);
  const [spread, setSpread] = useState(0);
  const [aspect, setAspect] = useState(undefined);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Desk spacing follows the region's width, as the stage's does on /setup/; the laptop close-up
  // follows its shape.
  useEffect(() => {
    const el = regionRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const applySize = (width, height) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
      if (height > 0) setAspect(Math.round((width / height) * 20) / 20);
    };

    const rafId = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      applySize(rect.width, rect.height);
    });

    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applySize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const pose = useMemo(() => resolveLandingPose({ stopId, spread, aspect }), [stopId, spread, aspect]);
  const handleReady = useCallback(() => setReady(true), []);
  const handleError = useCallback(() => setFailed(true), []);

  const live = ready && !failed;
  // One name for the picture, whichever of the still and the canvas is showing.
  const label =
    stopId === 'edit'
      ? 'PatchScreen on a laptop, showing the whole synth on one screen'
      : `PatchScreen setup drawing: ${getSectionAriaLabel(landingScenario(stopId))}`;

  return (
    <div ref={regionRef} className="landing-scene" data-landing-scene={stopId} role="img" aria-label={label}>
      <div
        aria-hidden="true"
        className={`absolute inset-0 transition-opacity duration-300 ${live ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      >
        <StopStill stopId={stopId} />
      </div>
      {!failed && (
        <div aria-hidden="true" className={`absolute inset-0 transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}>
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
