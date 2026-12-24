import { describe, it, expect, vi } from 'vitest';
import { reportingSelector } from '../devSelector';

const fake = (hits) => (sel) => hits[sel] ?? [];

describe('reportingSelector', () => {
  it('returns the raw selector when not enabled', () => {
    const select = fake({});
    expect(reportingSelector(select, 'x', { enabled: false })).toBe(select);
    expect(reportingSelector(select, 'x')).toBe(select);
  });

  it('warns once per empty selector per wrapper and still returns the empty array', () => {
    const warn = vi.fn();
    const empty = [];
    const q = reportingSelector(fake({ '[data-hit]': ['el'], '[data-miss]': empty }), 'devices', { enabled: true, warn });
    expect(q('[data-hit]')).toEqual(['el']);
    expect(q('[data-miss]')).toBe(empty);
    expect(q('[data-miss]')).toBe(empty);
    q('[data-other]');
    expect(warn.mock.calls).toEqual([
      ['[story] empty selector', 'devices', '[data-miss]'],
      ['[story] empty selector', 'devices', '[data-other]'],
    ]);
  });

  it('a new wrapper (a rebuild) reports the same miss again', () => {
    const warn = vi.fn();
    const select = fake({});
    reportingSelector(select, 'a', { enabled: true, warn })('[data-x]');
    reportingSelector(select, 'a', { enabled: true, warn })('[data-x]');
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
