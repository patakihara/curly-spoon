import { describe, expect, it } from 'vitest';
import { turns } from './turns.js';

describe('[M2.mixes/a] whose turn is next in a mix', () => {
  it.each([
    ['in its order while none had a turn', 'ABC', '', '', { A: 2, B: 2, C: 2 }, 'ABCABC'],
    ['the one whose turn ended longest ago', 'ABC', 'BAC', '', { A: 2, B: 2, C: 2 }, 'BACBAC'],
    ['one that never had a turn first', 'ABC', 'BA', '', { A: 2, B: 2, C: 2 }, 'CBACBA'],
    ['what plays or waits before all others', 'ABC', 'C', 'AB', { A: 1, B: 1, C: 1 }, 'CAB'],
    ['one that runs out leaves', 'AB', '', '', { A: 3, B: 1 }, 'ABAA'],
    ['nothing once none has any left', 'AB', 'A', 'B', {}, ''],
    ['at most as many as asked for', 'AB', '', '', { A: 9, B: 9 }, 'ABABAB'],
  ])('%s', (_, titles, turned, waiting, left: Record<string, number>, then) => {
    const has = { ...left };
    const take = (title: string) => ((has[title] = (has[title] ?? 0) - 1) >= 0 ? title : null);
    const counts = new Map([...turned].map((title, n) => [title, n + 1]));
    expect(turns([...titles], counts, [...waiting], take, 6).join('')).toBe(then);
  });
});
