import { describe, expect, it } from 'vitest';
import { inDiscs } from './discs.js';

const song = (
  path: string,
  IndexNumber: number | null,
  ParentIndexNumber: number | null = null,
) => ({
  AlbumId: 'a',
  Path: `/music/Album/${path}/${IndexNumber}.flac`,
  IndexNumber,
  ParentIndexNumber,
});
const order = (songs: ReturnType<typeof song>[]) =>
  inDiscs('a', songs).map((s) => `${s.ParentIndexNumber}.${s.IndexNumber}`);

describe('[M2.sorting] an album whose discs are folders', () => {
  it('takes a missing disc from the number in the folder name', () => {
    const names = ['CD2 - Live (Part 1)', 'CD 1', 'Disc 10', 'Volume 3 - Demos'];
    const songs = names.flatMap((name) => [song(name, 2), song(name, 1)]);
    expect(order(songs)).toEqual(['1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '10.1', '10.2']);
  });

  it('takes the folders in order when no name has a number, and keeps a disc a song has', () => {
    expect(order([song('Night', 1), song('Day', 1)])).toEqual(['1.1', '2.1']);
    expect(order([song('Night', 1, 1), song('Day', 1, 2)])).toEqual(['1.1', '2.1']);
  });

  it('leaves an album in one folder as it is, and an album inside it to itself', () => {
    expect(order([song('CD 4', 2), song('CD 4', 1)])).toEqual(['null.1', 'null.2']);
    expect(inDiscs('a', [{ ...song('Inner', 1), AlbumId: 'b' }])).toEqual([]);
  });
});
