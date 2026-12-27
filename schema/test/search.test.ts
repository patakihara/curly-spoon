import { describe, expect, it } from 'vitest';
import { generateKotlin } from '../codegen/kotlin.js';
import { buildOpenApiDocument } from '../codegen/openapi.js';
import {
  ErrorResponse,
  getSearch,
  getSearchSuggest,
  routes,
  SearchQuery,
  SearchResults,
  SearchSong,
  SuggestionList,
  SuggestQuery,
} from '../src/index.js';

const album = { source: 'jellyfin', id: '65de8562c54b89ceef199f91bacd8709' } as const;
const track = { source: 'jellyfin', id: '7c8b8e35000000000000000000000000' } as const;

describe('a search', () => {
  it('takes one kind or several, as one `kinds` parameter or repeated ones', () => {
    expect(SearchQuery.parse({ q: 'rumours', kinds: 'album' })).toEqual({
      q: 'rumours',
      kinds: ['album'],
    });
    expect(SearchQuery.parse({ q: 'rumours', kinds: ['album', 'track'] })).toEqual({
      q: 'rumours',
      kinds: ['album', 'track'],
    });
    expect(SearchQuery.parse({ q: 'rumours' })).toEqual({ q: 'rumours' });
  });

  it('refuses a kind it does not know, and no kinds at all', () => {
    expect(SearchQuery.safeParse({ q: 'rumours', kinds: 'video' }).success).toBe(false);
    expect(SearchQuery.safeParse({ q: 'rumours', kinds: ['album', 'video'] }).success).toBe(false);
    expect(SearchQuery.safeParse({ q: 'rumours', kinds: [] }).success).toBe(false);
  });

  it('refuses an empty query, or only spaces, and one over 200 characters; keeps it trimmed', () => {
    expect(SearchQuery.safeParse({ q: '' }).success).toBe(false);
    expect(SearchQuery.safeParse({ q: '   ' }).success).toBe(false);
    expect(SearchQuery.safeParse({}).success).toBe(false);
    expect(SearchQuery.safeParse({ q: 'a'.repeat(201) }).success).toBe(false);
    expect(SearchQuery.parse({ q: ` ${'a'.repeat(200)} ` })).toEqual({ q: 'a'.repeat(200) });
  });

  it('answers the query and its results, each with its kind, creators, parent, art, times and availability', () => {
    const results = {
      query: 'rumours',
      hasRequests: false,
      books: [],
      albums: [],
      podcasts: [],
      songs: [],
      artists: [],
      playlists: [],
      streaming: 'ok',
      results: [
        {
          ref: album,
          kind: 'album',
          title: 'Rumours',
          creators: ['Fleetwood Mac'],
          parent: null,
          art: `/api/media/jellyfin:${album.id}/art`,
          duration: 2390,
          year: 1977,
          publishedAt: null,
          availability: { kind: 'owned' },
          inYourLibrary: true,
        },
        {
          ref: track,
          kind: 'track',
          title: 'Dreams',
          creators: ['Fleetwood Mac'],
          parent: { ref: album, title: 'Rumours' },
          art: null,
          duration: 257,
          year: null,
          publishedAt: null,
          availability: { kind: 'owned' },
          inYourLibrary: true,
        },
      ],
    };
    expect(SearchResults.parse(results)).toEqual(results);
    const prose = { ...results.results[0]!, kind: 'Album' };
    expect(SearchResults.safeParse({ ...results, results: [prose] }).success).toBe(false);
  });
});

describe('suggestions', () => {
  it('take an empty query, for recent searches alone, and refuse one over 200 characters', () => {
    expect(SuggestQuery.parse({ q: '' })).toEqual({ q: '' });
    expect(SuggestQuery.parse({ q: 'ru' })).toEqual({ q: 'ru' });
    expect(SuggestQuery.safeParse({ q: 'a'.repeat(201) }).success).toBe(false);
  });

  it('name their kind and text, and the item, person or series, none for a recent search', () => {
    const list = {
      suggestions: [
        { kind: 'recent', text: 'rumours', ref: null },
        { kind: 'album', text: 'Rumours', ref: album },
      ],
      hasRequests: true,
    };
    expect(SuggestionList.parse(list)).toEqual(list);
    expect(
      SuggestionList.safeParse({
        suggestions: [{ kind: 'Recent', text: 'x', ref: null }],
        hasRequests: false,
      }).success,
    ).toBe(false);
  });
});

describe('the search routes', () => {
  it('search and suggest for a signed-in member, at /api/search and /api/search/suggest', () => {
    expect(routes).toContain(getSearch);
    expect(routes).toContain(getSearchSuggest);
    expect(getSearch).toMatchObject({
      method: 'GET',
      path: '/api/search',
      access: 'member',
      query: SearchQuery,
      response: SearchResults,
    });
    expect(getSearchSuggest).toMatchObject({
      method: 'GET',
      path: '/api/search/suggest',
      access: 'member',
      query: SuggestQuery,
      response: SuggestionList,
    });
  });

  it('describe `kinds` as a repeated query parameter, `kinds=album&kinds=track`', () => {
    const doc = buildOpenApiDocument([getSearch], ErrorResponse) as unknown as {
      paths: Record<
        string,
        {
          get: {
            parameters: {
              name: string;
              in: string;
              required?: boolean;
              style?: string;
              explode?: boolean;
              schema: { type?: string; items?: { $ref?: string } };
            }[];
          };
        }
      >;
    };
    const parameters = doc.paths['/api/search']?.get.parameters ?? [];
    expect(parameters.map((p) => [p.name, p.in, p.required ?? false])).toEqual([
      ['q', 'query', true],
      ['kinds', 'query', false],
      ['from', 'query', false],
      ['remember', 'query', false],
    ]);
    const kinds = parameters.find((p) => p.name === 'kinds')!;
    expect(kinds.schema).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/SearchKind' },
    });
    // OpenAPI's default for a query parameter, and openapi-fetch's for an array: one per value.
    expect(kinds.style ?? 'form').toBe('form');
    expect(kinds.explode ?? true).toBe(true);
  });

  it('generate Kotlin models for results and suggestions, kinds as enums', () => {
    const doc = buildOpenApiDocument([getSearch, getSearchSuggest], ErrorResponse);
    const kotlin = generateKotlin(JSON.parse(JSON.stringify(doc)) as object, 'test');
    for (const name of ['SearchResults', 'SearchResult', 'SearchParent', 'SuggestionList']) {
      expect(kotlin).toContain(`data class ${name}(`);
    }
    expect(kotlin).toContain('enum class SearchKind');
    expect(kotlin).toContain('enum class SuggestionKind');
    expect(kotlin).toContain('    val parent: SearchParent?,');
    expect(kotlin).toContain('    val ref: MediaRef?,');
  });
});

describe('a song outside the library', () => {
  const song = {
    ref: { source: 'ytmusic', id: 'lYBUbBu4W08' },
    title: 'A song',
    artists: ['An artist', 'Another'],
    album: null,
    duration: 214,
    art: null,
    availability: { kind: 'streamable' },
  } as const;

  it('names its artists, its album if it has one, its length, and that it plays straight away', () => {
    expect(SearchSong.parse(song)).toEqual(song);
    expect(SearchSong.parse({ ...song, album: 'An album' }).album).toBe('An album');
  });

  it('comes with whether streaming is up, in every answer', () => {
    const answer = {
      query: 'a',
      results: [],
      books: [],
      albums: [],
      podcasts: [],
      songs: [song],
      artists: [],
      playlists: [],
      hasRequests: false,
    };
    expect(SearchResults.parse({ ...answer, streaming: 'unavailable' }).streaming).toBe(
      'unavailable',
    );
    expect(SearchResults.safeParse(answer).success).toBe(false);
    expect(SearchResults.safeParse({ ...answer, streaming: 'maybe' }).success).toBe(false);
  });
});

describe('[M3.spotify] a pasted Spotify playlist link', () => {
  const answer = {
    query: 'https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe',
    results: [],
    books: [],
    albums: [],
    podcasts: [],
    songs: [],
    artists: [],
    streaming: 'ok',
    hasRequests: false,
  };
  const playlist = {
    from: 'https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe',
    name: 'All Out 80s',
    count: 150,
    art: '/api/search/playlists/ab67706f000000028c767aab2034bb8fafd33124/art',
  };

  it('answers its playlist row, with its name, its song count, its cover and the link to import', () => {
    expect(SearchResults.parse({ ...answer, playlists: [playlist] }).playlists).toEqual([playlist]);
    expect(
      SearchResults.parse({ ...answer, playlists: [{ ...playlist, art: null }] }),
    ).toBeTruthy();
  });

  it('lists playlists in every answer, and a cover only through this server', () => {
    expect(SearchResults.safeParse(answer).success).toBe(false);
    const elsewhere = { ...playlist, art: 'https://i.scdn.co/image/ab67' };
    expect(SearchResults.safeParse({ ...answer, playlists: [elsewhere] }).success).toBe(false);
  });
});
