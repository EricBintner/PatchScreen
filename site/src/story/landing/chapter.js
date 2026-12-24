import { defineChapter } from '../chapter';
import { STOPS } from './storyboard';
import { ACTORS } from './actors';
import { COPY_ENTRIES } from './copyEntries';
import { posed, rest, placeholderMotion } from './actions';
import { PANELS, stackedHead, stackedTail } from './panels';

/** PatchScreen landing chapter: hero -> screen -> edit -> recall -> close. */
export const landing = defineChapter({
  id: 'landing',
  label: 'How PatchScreen works',
  stops: STOPS,
  actors: ACTORS,
  copy: COPY_ENTRIES,
  posed,
  rest,
  actions: [placeholderMotion],
  panels: PANELS,
  stackedHead,
  stackedTail,
});
