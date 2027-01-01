import { SceneStaticFallback } from '../../scene/SceneStaticFallback';
import { AppScreenStill } from './AppScreenStill';
import { landingScenario } from './landingPose';

/**
 * The still drawing for one landing stop: what the stacked page shows, and what the pinned
 * story shows if WebGL cannot draw. `fit` crops the drawing to its own bounds, which the stacked
 * page wants; the story keeps the shared sheet, so every stop's still sits alike in its region.
 */
export function StopStill({ stopId, fit = false }) {
  if (stopId === 'edit') return <AppScreenStill />;
  return (
    <SceneStaticFallback
      sectionId={landingScenario(stopId)}
      detailLevel="idea"
      wifi={stopId === 'second'}
      fit={fit}
      bare
    />
  );
}
