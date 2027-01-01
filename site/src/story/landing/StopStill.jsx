import { SceneStaticFallback } from '../../scene/SceneStaticFallback';
import { AppScreenStill } from './AppScreenStill';
import { landingScenario } from './landingPose';

/**
 * The still drawing for one landing stop: what the stacked page shows, and what the pinned
 * story shows until WebGL has drawn (or if it cannot). `fit` crops the drawing to its own bounds,
 * which the stacked page wants and the story does not: there it must sit where the scene will.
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
