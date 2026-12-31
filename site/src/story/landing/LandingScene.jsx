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
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Desk spacing follows the region's width, as the stage's does on /setup/.
  useEffect(() => {
    const el = regionRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const applyWidth = (width) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
    };

    const rafId = window.requestAnimationFrame(() => {
      applyWidth(el.getBoundingClientRect().width);
    });

    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applyWidth(entry.contentRect.width);
    });
    observer.observe(el);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const pose = useMemo(() => resolveLandingPose({ stopId, spread }), [stopId, spread]);
  const handleReady = useCallback(() => setReady(true), []);
  const handleError = useCallback(() => setFailed(true), []);

  const live = ready && !failed;

  return (
    <div ref={regionRef} className="landing-scene" data-landing-scene={stopId}>
      <div
        aria-hidden={live ? 'true' : undefined}
        className={`absolute inset-0 transition-opacity duration-300 ${live ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      >
        <StopStill stopId={stopId} />
      </div>
      {!failed && (
        <div className={`absolute inset-0 transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}>
          <SceneCanvas
            pose={pose}
            poseKey={pose.stopId}
            ariaLabel={`PatchScreen setup drawing: ${getSectionAriaLabel(landingScenario(stopId))}`}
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
