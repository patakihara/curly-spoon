import { describe, expect, it } from 'vitest';
import { tappedIn } from './play.js';

const song = (id: string) => ({ source: 'jellyfin' as const, id });
const on = (tapped: string, at?: number) =>
  tappedIn(
    ['a', 'b', 'a', 'c'].map(song),
    { ref: song(tapped), at },
    (ref) => ref,
    () => song(tapped),
  );

describe('[M2.layers/a] what was tapped in an album or a list', () => {
  it('is the one where the page showed it, of a song there twice', () => {
    expect(on('a', 2)?.index).toBe(2);
    expect(on('a')?.index).toBe(0);
  });

  it('is found where it is now, when another is where the page showed it', () => {
    expect(on('c', 1)?.index).toBe(3);
  });

  it('goes in again where it was once it is gone, at the end of a list since shorter, and is null with no place told', () => {
    expect(on('x', 1)).toEqual({ things: ['a', 'x', 'b', 'a', 'c'].map(song), index: 1 });
    expect(on('x', 9)?.index).toBe(4);
    expect(on('x')).toBeNull();
  });
});
