import { ItemDetail, type MediaRef, SearchResults } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { knownItem, noteItem, noteSearch } from './known';

const ref = (id: string): MediaRef => ({ source: 'jellyfin', id: id.padStart(32, '0') });
const streamed: MediaRef = { source: 'ytmusic', id: 'aaaaaaaaaaa' };

const found = (id: string, over: object) => ({
  ref: ref(id),
  kind: 'track',
  title: 'Ilta',
  creators: ['Aamu', 'Yö'],
  parent: null,
  art: '/api/art/a',
  duration: 200,
  year: null,
  publishedAt: null,
  availability: { kind: 'owned' },
  inYourLibrary: true,
  ...over,
});

const results = (over: object) =>
  SearchResults.parse({
    query: 'ilta',
    results: [],
    books: [],
    albums: [],
    songs: [],
    podcasts: [],
    artists: [],
    playlists: [],
    streaming: 'ok',
    hasRequests: false,
    ...over,
  });

describe('[M1.queue/e] what the pages have read of an item, for its row in the queue', () => {
  it('knows the songs and episodes a search found, each in its own queue', () => {
    noteSearch(
      results({
        results: [
          found('1', {}),
          found('2', { kind: 'episode', creators: [], parent: { ref: ref('3'), title: 'Radio' } }),
        ],
        songs: [
          {
            ref: streamed,
            title: 'Virta',
            artists: ['Meri'],
            album: null,
            duration: 180,
            art: null,
            availability: { kind: 'streamable' },
          },
        ],
      }),
    );
    expect(knownItem(ref('1'))).toEqual({
      ref: ref('1'),
      title: 'Ilta',
      sub: 'Aamu, Yö',
      duration: 200,
      art: '/api/art/a',
      queue: 'music',
    });
    expect(knownItem(ref('2'))).toMatchObject({ sub: 'Radio', queue: 'spoken' });
    expect(knownItem(streamed)).toMatchObject({ title: 'Virta', sub: 'Meri', queue: 'music' });
  });

  it('knows no row for an album, which plays as its songs', () => {
    noteSearch(results({ results: [found('4', { kind: 'album' })] }));
    expect(knownItem(ref('4'))).toBeNull();
  });

  it('knows the episode whose page was read, and nothing never shown', () => {
    const episode = { source: 'abs', id: 'e1' } as const;
    noteItem(
      ItemDetail.parse({
        ref: episode,
        kind: 'episode',
        title: 'Kolmas jakso',
        sub: 'Radio',
        art: null,
        progress: null,
        duration: 1800,
        availability: { kind: 'owned' },
        chapters: [],
        episodes: [],
        tracks: [],
        episode: {
          show: { source: 'abs', id: 's1' },
          publishedAt: null,
          description: null,
          finished: false,
          played: false,
        },
        request: null,
      }),
    );
    expect(knownItem(episode)).toMatchObject({ title: 'Kolmas jakso', queue: 'spoken' });
    expect(knownItem({ source: 'abs', id: 'e2' })).toBeNull();
  });
});
