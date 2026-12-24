import { describe, it, expect } from 'vitest';
import { storyboardLint } from '../../storyboardLint';
import { landing } from '../chapter';

describe('landing storyboard', () => {
  it('passes storyboardLint with zero problems', () => {
    expect(storyboardLint(landing)).toEqual([]);
  });

  it('keeps the 5-stop minimal sequence', () => {
    expect(landing.stops.map((s) => s.id)).toEqual(['hero', 'screen', 'edit', 'recall', 'close']);
  });
});
