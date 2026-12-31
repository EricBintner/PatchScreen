import { describe, expect, it } from 'vitest';
import { STORY_MIN_WIDTH, STORY_QUERY, storyQuery } from '../useMediaQueries';

describe('story mode query', () => {
  it('keeps the pinned story to tablet widths and up, with motion', () => {
    expect(STORY_MIN_WIDTH).toBe(744);
    expect(STORY_QUERY).toBe('(min-width: 744px) and (prefers-reduced-motion: no-preference)');
    expect(storyQuery(1024)).toBe('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
  });
});
