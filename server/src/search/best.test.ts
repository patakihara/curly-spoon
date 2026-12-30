import type { SearchArtist, SearchPodcast, SearchSong } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { bestOf, type Found } from './best.js';

const none: Found = { results: [], books: [], albums: [], podcasts: [], songs: [], artists: [] };
const song = (title: string, artist: string): SearchSong => ({
  ref: {
    source: 'ytmusic',
    id: `${title}${artist}`.replace(/\W/g, '').padEnd(11, 'x').slice(0, 11),
  },
  kind: 'track',
  title,
  creators: [artist],
  parent: null,
  artists: [artist],
  album: null,
  duration: 200,
  art: null,
  availability: { kind: 'streamable' },
});
const podcast = (title: string, host: string, subscribers?: number): SearchPodcast => ({
  ref: {
    medium: 'podcast',
    target: { title, creator: host, ids: { feedUrl: `https://x.test/${host}` } },
  },
  kind: 'podcast',
  title,
  creators: [host],
  parent: null,
  availability: { kind: 'external', requestable: true },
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

describe('a search’s rows as one ranking', () => {
  it('put a channel of that name first when the songs found are by others', () => {
    const found = {
      songs: [song('Hideaway', 'Jacob Collier'), song('Angela', 'The Lumineers')],
      artists: [artist('Jacob Collier'), artist('Angela Collier')],
      podcasts: [
        podcast('Angela Collier', '@acollierastro', 386_000),
        podcast('Angela Collier', '@other', 2),
        podcast('Extraordinary Universe', 'iHeart'),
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
    const podcasts = [podcast('The Beatles', 'A fan', 40_000), podcast('The Beatles Hour', 'B')];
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
});
