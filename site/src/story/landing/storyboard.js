/**
 * 6-stop storyboard for PatchScreen's landing page. The picture is one WebGL scene held on
 * stage as the chapter's backdrop (LandingScene); what it shows at each stop is
 * `resolveLandingPose` (landingPose.js). A stop here carries only its pacing and its copy slot.
 * Copy and scene are placed by `.landing-copy` and `.landing-scene` (index.css), which switch
 * between the landscape and portrait arrangements themselves, so no stop has a `portrait` block.
 */
export const STOPS = [
  { id: 'hero', dwell: 0.6, copy: 'side', copyExit: 'scroll', actors: {} },
  { id: 'sync', travel: 1.0, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'edit', travel: 0.9, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'second', travel: 0.9, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'recall', travel: 0.9, dwell: 0.7, copy: 'side', actors: {} },
  { id: 'close', travel: 0.8, dwell: 0.7, copy: 'side', actors: {} },
];
