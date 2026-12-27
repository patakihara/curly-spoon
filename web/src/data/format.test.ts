import { describe, expect, it } from 'vitest';
import { clock, span } from './format';

describe('how the pages write times, lengths and dates', () => {
  it('writes a place in an item as a clock: minutes and seconds, with hours once there are any', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(5.04)).toBe('0:05');
    expect(clock(242)).toBe('4:02');
    expect(clock(3120)).toBe('52:00');
    expect(clock(3840)).toBe('1:04:00');
  });

  it('writes a length in words: seconds under a minute, then minutes, then hours and minutes', () => {
    expect(span(5.04)).toBe('5 s');
    expect(span(1080)).toBe('18 min');
    expect(span(3720)).toBe('1 h 2 m');
    expect(span(42_000)).toBe('11 h 40 m');
  });
});
