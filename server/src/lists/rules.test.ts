/** When a mark in Auralis counts an episode as played. */
import { describe, expect, it } from 'vitest';
import { isPlayed } from '../store/played.js';

describe('played', () => {
  it('counts a mark made at the moment Audiobookshelf last changed the episode, as well as a later one', () => {
    const unfinished = { progress: 0.3, finished: false, updatedAt: 1000 };
    const taken = (at: number) => ({ at, confirmed: true, sentAt: at, failures: 0 });

    expect(isPlayed(unfinished, taken(999))).toBe(false);
    expect(isPlayed(unfinished, taken(1000))).toBe(true);
    expect(isPlayed(unfinished, taken(1001))).toBe(true);
    expect(isPlayed({ ...unfinished, updatedAt: null }, taken(1))).toBe(true);
    expect(isPlayed(unfinished, undefined)).toBe(false);
    expect(isPlayed({ ...unfinished, finished: true }, undefined)).toBe(true);
  });

  it('holds a mark Audiobookshelf never took, whatever changed there later', () => {
    const unfinished = { progress: 0.3, finished: false, updatedAt: 1000 };

    expect(isPlayed(unfinished, { at: 999, confirmed: false, sentAt: 999, failures: 1 })).toBe(
      true,
    );
  });
});
