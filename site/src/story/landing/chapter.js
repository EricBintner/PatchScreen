import { defineChapter } from '../chapter';
import { STOPS } from './storyboard';
import { COPY_ENTRIES } from './copyEntries';
import { LandingScene } from './LandingScene';
import { PANELS, stackedHead, stackedTail } from './panels';

/** PatchScreen landing chapter: hero -> sync -> edit -> second -> recall -> close, on one scene. */
export const landing = defineChapter({
  id: 'landing',
  label: 'How PatchScreen works',
  stops: STOPS,
  actors: [],
  copy: COPY_ENTRIES,
  slots: {
    side: { at: 'landing-copy text-left items-start', align: 'items-start' },
  },
  Backdrop: LandingScene,
  panels: PANELS,
  stackedHead,
  stackedTail,
});
