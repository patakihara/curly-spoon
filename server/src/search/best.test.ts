import type { SearchArtist, SearchShow, SearchSong } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { bestOf, type Found, MOST_BEST } from './best.js';

const none: Found = { results: [], books: [], albums: [], podcasts: [], songs: [], artists: [] };
const song = (title: string, artist: string): SearchSong => ({
  ref: {
    source: 'ytmusic',
    id: `${title}${artist}`.replace(/\W/g, '').padEnd(11, 'x').slice(0, 11),
  },
  title,
  artists: [artist],
  album: null,
  duration: 200,
  art: null,
  availability: { kind: 'streamable' },
});
const show = (title: string, host: string, subscribers?: number): SearchShow => ({
  ref: {
    medium: 'podcast',
    target: { title, creator: host, ids: { feedUrl: `https://x.test/${host}` } },
  },
  title,
  host,
  episodes: null,
  art: null,
  status: null,
  item: null,
  following: false,
  ...(subscribers === undefined ? {} : { youtube: true as const, subscribers }),
});
const artist = (name: string): SearchArtist => ({ name, art: null });
const said = (q: string, found: Partial<Found>) =>
  bestOf(q, { ...none, ...found }).map(
    ({ kind, song: s, podcast, artist: a }) => `${kind} ${s?.title ?? podcast?.host ?? a?.name}`,
  );

describe('[M3.catalog] a search’s rows as one ranking', () => {
  it('put a channel of that name first when the songs found are by others', () => {
    const found = {
      songs: [song('Hideaway', 'Jacob Collier'), song('Angela', 'The Lumineers')],
      artists: [artist('Jacob Collier'), artist('Angela Collier')],
      podcasts: [
        show('Angela Collier', '@acollierastro', 386_000),
        show('Angela Collier', '@other', 2),
        show('Extraordinary Universe', 'iHeart'),
      ],
    };
    const best = said('angela collier', found);
    expect(best.slice(0, 3)).toEqual([
      'podcast @acollierastro',
      'artist Angela Collier',
      'podcast @other',
    ]);
    expect(best).toHaveLength(7);
  });

  it('put an artist first when the songs found are theirs, whatever a podcast is called', () => {
    const songs = ['Come Together', 'Yesterday', 'Let It Be'].map((t) => song(t, 'The Beatles'));
    const podcasts = [show('The Beatles', 'A fan', 40_000), show('The Beatles Hour', 'B')];
    const best = said('beatles', { songs, podcasts, artists: [artist('The Beatles')] });
    expect(best).toEqual([
      'artist The Beatles',
      'podcast A fan',
      'song Come Together',
      'song Yesterday',
      'song Let It Be',
      'podcast B',
    ]);
  });

  it('find a song by its title and its artist together', () => {
    const songs = [song('Yesterday', 'The Beatles'), song('Yesterday Once More', 'Carpenters')];
    expect(said('yesterday beatles', { songs })).toEqual([
      'song Yesterday',
      'song Yesterday Once More',
    ]);
  });

  it('go by each source’s own order when a misspelt search is in no row', () => {
    const songs = Array.from({ length: 50 }, (_, n) => song(`Song ${n}`, 'Queen'));
    const podcasts = Array.from({ length: 50 }, (_, n) => show(`Show ${n}`, `h${n}`));
    const best = said('qeuen', { songs, podcasts, artists: [artist('Queen')] });
    expect(best.slice(0, 3)).toEqual(['artist Queen', 'podcast h0', 'song Song 0']);
    expect(best).toHaveLength(MOST_BEST);
  });
});
