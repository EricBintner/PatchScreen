import { SceneStaticFallback } from '../../scene/SceneStaticFallback';
import { AppScreenStill } from './AppScreenStill';
import { landingScenario } from './landingPose';

/**
 * The still drawing for one landing stop: what the stacked page shows, and what the pinned
 * story shows until WebGL has drawn (or if it cannot).
 */
export function StopStill({ stopId }) {
  if (stopId === 'edit') return <AppScreenStill />;
  return (
    <SceneStaticFallback
      sectionId={landingScenario(stopId)}
      detailLevel="idea"
      wifi={stopId === 'second'}
      bare
    />
  );
}
