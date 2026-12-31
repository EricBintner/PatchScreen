import { describe, it, expect } from 'vitest';
import { storyboardLint } from '../../storyboardLint';
import { landing } from '../chapter';

describe('landing storyboard', () => {
  it('passes storyboardLint with zero problems', () => {
    expect(storyboardLint(landing)).toEqual([]);
  });

  it('keeps the 6-stop sequence', () => {
    expect(landing.stops.map((s) => s.id)).toEqual(['hero', 'sync', 'edit', 'second', 'recall', 'close']);
  });
});
