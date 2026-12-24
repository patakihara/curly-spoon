import { type UpcomingEntry } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { song } from './fakes';
import { partAt, partsOf, planOf } from './parts';

const book = { source: 'abs' as const, id: 'salt' };
const file = (n: number, duration: number, offset: number) => ({
  url: `/api/media/abs:salt/tracks/${n}`,
  mime: 'audio/mpeg' as const,
  duration,
  offset,
});
const files = [file(0, 100, 0), file(1, 200, 100)];

/** Chapter `n` of the book, from `startAt` to `endAt`, with the files it plays from. */
const chapter = (n: number, startAt: number, endAt: number, tracks = files): UpcomingEntry => ({
  ...song(`Chapter ${n + 1}`),
  ref: book,
  chapter: n,
  queue: 'spoken',
  sub: 'The Salt Road',
  startAt,
  endAt,
  tracks,
});

describe('[M1.queue/e] an entry played from its own tracks', () => {
  it('plays a song whole, by its title, with no play on the server yet', () => {
    const { plan, parts } = planOf([song('a', 5), song('b', 5)]);
    expect(plan.meta).toMatchObject({ title: 'a', variant: 'music' });
    expect(plan.progressTarget.playId).toBe('');
    expect(plan.tracks).toHaveLength(1);
    expect(parts).toMatchObject([{ start: 0, end: 5 }]);
  });

  it('runs a chapter on into those that follow it in its book, under the book’s title', () => {
    const { plan, parts } = planOf([
      chapter(1, 50, 120),
      chapter(2, 120, 300, [files[1]!]),
      song('after'),
    ]);
    expect(plan.meta).toMatchObject({ title: 'The Salt Road', sub: null, variant: 'spoken' });
    expect(plan.startAt).toBe(50);
    expect(plan.tracks).toEqual(files);
    expect(parts.map(({ end }) => end)).toEqual([120, 300]);
    expect(partAt(parts, 60)).toBe(0);
    expect(partAt(parts, 130)).toBe(1);
  });

  it('stops at its own end when the next chapter queued is not the one after it', () => {
    expect(planOf([chapter(1, 50, 120), chapter(3, 200, 300)]).parts).toHaveLength(1);
  });

  it('finds an album’s songs among the tracks of its plan, by where each streams from', () => {
    const [a, b] = [song('a', 5), song('b', 5)];
    const { plan } = planOf([a]);
    const album = { ...plan, tracks: [a.tracks![0]!, { ...b.tracks![0]!, offset: 5 }] };
    const parts = partsOf(album, { source: 'abs', id: 'album' }, null);
    expect(parts.map((part) => [part.plays(a), part.plays(b)])).toEqual([
      [true, false],
      [false, true],
    ]);
  });
});
