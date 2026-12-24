import { useStoryMode } from './useMediaQueries';
import { Story } from './Story';
import { StackedChapter } from './StackedChapter';
import { landing } from './landing/chapter';

/** md+ with motion → the pinned story; phones and reduced motion → the same story, stacked. */
export function Landing() {
  const mode = useStoryMode();
  return mode === 'story' ? <Story key="story" chapter={landing} index={0} /> : <StackedChapter key="stacked" chapter={landing} />;
}
