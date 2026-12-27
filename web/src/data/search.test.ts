import {
  type SearchAlbum,
  type SearchBook,
  type SearchResult,
  SearchResults,
  type SearchShow,
  type SearchSong,
  SuggestionList,
} from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { createApiClient } from '../api/client';
import { frame as search } from '../generated/pages/Search';
import {
  emptySearch,
  loadSearchPage,
  metaOf,
  rowOf,
  searchData,
  searchHeard,
  searchRequestFailed,
  searchOffers,
  searchVerb,
  songRowOf,
  type SearchDrawn,
  searchLive,
  type SearchLoaded,
  searchView,
  suggestData,
} from './search';
import { answerFrom, createPageStore, pageKey, SignedOut } from './store';
import { requestOf } from '../request';
import { TOO_MANY_REQUESTS } from './requests';

const result = (over: Partial<SearchResult>): SearchResult => ({
  ref: { source: 'jellyfin', id: 'a1' },
  kind: 'album',
  title: 'The Rise and Fall',
  creators: ['Chappell Roan'],
  parent: null,
  art: '/api/media/jellyfin:a1/art',
  duration: null,
  year: 2023,
  publishedAt: null,
  availability: { kind: 'owned' },
  inYourLibrary: true,
  ...over,
});

const empty = emptySearch(search.placeholder);

describe('search results as rows', () => {
  it('opens a song’s album from its row, and plays the song itself from its art', () => {
    const song = result({
      kind: 'track',
      ref: { source: 'jellyfin', id: 't1' },
      title: 'Pink Pony Club',
      parent: { ref: { source: 'jellyfin', id: 'a1' }, title: 'The Rise and Fall' },
    });
    expect(rowOf(song)).toEqual({
      title: 'Pink Pony Club',
      meta: 'Song · Chappell Roan · The Rise and Fall',
      image: '/api/media/jellyfin:a1/art?size=small',
      page: 'album',
      ref: 'jellyfin:a1',
      playRef: 'jellyfin:t1',
      next: '',
      queue: 'music',
    });
  });

  it('opens an album, a book or an episode on its own page, and plays it on its queue', () => {
    const rows = [
      result({ kind: 'album' }),
      result({ kind: 'book', ref: { source: 'abs', id: 'b1' } }),
      result({ kind: 'episode', ref: { source: 'abs', id: 'e1' } }),
    ].map(rowOf);
    expect(rows.map((r) => [r.page, r.ref, r.playRef, r.queue])).toEqual([
      ['album', 'jellyfin:a1', 'jellyfin:a1', 'music'],
      ['book', 'abs:b1', 'abs:b1', 'spoken'],
      ['episode', 'abs:e1', 'abs:e1', 'spoken'],
    ]);
  });

  it('opens a show’s page but plays nothing from its art', () => {
    const row = rowOf(result({ kind: 'show', ref: { source: 'abs', id: 's1' } }));
    expect([row.page, row.ref, row.playRef]).toEqual(['show', 'abs:s1', '']);
  });

  it('opens and plays nothing for an artist, an author or a series, whose pages do not exist yet', () => {
    for (const kind of ['artist', 'author', 'series'] as const) {
      const row = rowOf(result({ kind, art: null }));
      expect([row.ref, row.playRef, row.image], kind).toEqual(['', '', '']);
    }
  });

  it('opens nothing for a song with no album', () => {
    const row = rowOf(result({ kind: 'track', parent: null }));
    expect([row.ref, row.playRef]).toEqual(['', 'jellyfin:a1']);
  });

  it('names each kind and leaves out what a result has none of', () => {
    const named = (kind: SearchResult['kind']) => metaOf(result({ kind, creators: [] }));
    expect(
      (['track', 'album', 'artist', 'book', 'author', 'series', 'show', 'episode'] as const).map(
        named,
      ),
    ).toEqual(['Song', 'Album', 'Artist', 'Book', 'Author', 'Series', 'Podcast', 'Episode']);
    expect(metaOf(result({ creators: ['Ann', 'Bo'] }))).toBe('Album · Ann, Bo');
  });
});

describe('[M3.requests] the way to Requests from Search', () => {
  const answered = (hasRequests: boolean) =>
    SearchResults.parse({
      query: 'zz',
      results: [],
      books: [],
      albums: [],
      songs: [],
      podcasts: [],
      artists: [],
      playlists: [],
      streaming: 'ok',
      hasRequests,
    });
  const said = (hasRequests: boolean) => SuggestionList.parse({ suggestions: [], hasRequests });

  it('is offered while the person has a request, with results or suggestions, and not otherwise', () => {
    expect(searchData(answered(true), empty).yourRequests).toEqual([{ title: 'Your requests' }]);
    expect(searchData(answered(false), empty).yourRequests).toEqual([]);
    expect(suggestData(said(true), empty).yourRequests).toEqual([{ title: 'Your requests' }]);
    expect(suggestData(said(false), empty).yourRequests).toEqual([]);
  });

  it('stays as it was over a search that failed', () => {
    const live = searchLive('zz', null, empty);
    const before = live.draw(
      { data: { data: searchData(answered(true), empty), found: false, moving: false } },
      null,
    );
    const failed = live.draw('failed', before);
    expect(failed.state).toBe('failed');
    expect(failed.data.yourRequests).toEqual([{ title: 'Your requests' }]);
  });
});

describe('search’s data', () => {
  it('puts the best result on top and the rest in your library, with nothing outside it', () => {
    const answer = SearchResults.parse({
      query: 'ri',
      books: [],
      albums: [],
      songs: [],
      podcasts: [],
      artists: [],
      playlists: [],
      streaming: 'ok',
      hasRequests: false,
      results: [
        result({ title: 'First' }),
        result({ title: 'Second' }),
        result({ title: 'Third' }),
      ],
    });
    const data = searchData(answer, empty);
    expect(data.top.map((r) => r.title)).toEqual(['First']);
    expect(data.library.map((r) => r.title)).toEqual(['Second', 'Third']);
    expect(data.outside.books).toEqual([]);
    expect(data.suggestions).toEqual([]);
  });

  it('[M3.requests/d] sorts results in or out of your library as the server says, each one playing', () => {
    const answer = SearchResults.parse({
      query: 'o',
      books: [],
      albums: [],
      songs: [],
      podcasts: [],
      artists: [],
      playlists: [],
      streaming: 'ok',
      hasRequests: false,
      results: [
        result({ title: 'Best', inYourLibrary: false, ref: { source: 'abs', id: 'b1' } }),
        result({ title: 'Mine', inYourLibrary: true, ref: { source: 'abs', id: 'b2' } }),
        result({ title: 'Theirs', inYourLibrary: false, ref: { source: 'abs', id: 'b3' } }),
      ],
    });
    const data = searchData(answer, empty);
    expect(data.top.map((r) => r.title)).toEqual(['Best']);
    expect(data.library.map((r) => r.title)).toEqual(['Mine']);
    expect(data.outside.household).toEqual([
      expect.objectContaining({ title: 'Theirs', playRef: 'abs:b3', ref: 'abs:b3' }),
    ]);
    expect(data.top[0]?.playRef).toBe('abs:b1');
  });

  it('keeps the page’s own words and nothing of the canvas’s samples while nothing is found', () => {
    const data = searchData(
      SearchResults.parse({
        query: 'zz',
        results: [],
        books: [],
        albums: [],
        songs: [],
        podcasts: [],
        artists: [],
        playlists: [],
        streaming: 'ok',
        hasRequests: false,
      }),
      empty,
    );
    expect(data.top).toEqual([]);
    expect(data.library).toEqual([]);
    expect(data.placeholder).toBe(search.placeholder.placeholder);
    expect(data.kinds).toEqual(search.placeholder.kinds);
    expect(data.query).toBe('');
  });

  it('lists each suggestion as a row that runs its search, a recent one with its own glyph', () => {
    const list = SuggestionList.parse({
      suggestions: [
        { kind: 'recent', text: 'rise', ref: null },
        { kind: 'album', text: 'The Rise and Fall', ref: { source: 'jellyfin', id: 'a1' } },
      ],
      hasRequests: false,
    });
    expect(suggestData(list, empty).suggestions).toEqual([
      { title: 'rise', meta: 'Recent', query: 'rise', icon: 'history' },
      { title: 'The Rise and Fall', meta: 'Album', query: 'The Rise and Fall', icon: 'search' },
    ]);
  });
});

describe('what search draws and asks for', () => {
  const draft = (text: string, settled: string | null, over = '') => ({
    text,
    over,
    settled,
    submitted: false,
  });

  it('asks for recent searches alone when opened with nothing typed', () => {
    expect(searchView('', null)).toEqual({ state: 'suggest', asks: { suggest: '' }, query: '' });
  });

  it('shows the results of the search in the address while nothing else is typed', () => {
    expect(searchView('rise', null)).toEqual({ state: 'full', asks: { q: 'rise' }, query: 'rise' });
    expect(searchView('rise', draft('rise', 'rise', 'rise')).state).toBe('full');
  });

  it('asks only for suggestions while a draft is typed, never for results', () => {
    for (const [q, typed] of [
      ['', draft('ri', 'ri')],
      ['rise', draft('rise and', 'rise', 'rise')],
      ['rise', draft('', '', 'rise')],
    ] as const) {
      const view = searchView(q, typed);
      expect(view.state).toBe('suggest');
      expect(view.asks).toEqual({ suggest: typed.settled });
    }
  });

  it('holds the draft in the field as typed, and asks for what has settled of it', () => {
    expect(searchView('', draft('ris', 'ri'))).toEqual({
      state: 'suggest',
      asks: { suggest: 'ri' },
      query: 'ris',
    });
  });

  it('asks for nothing until a draft first settles', () => {
    expect(searchView('', draft('r', null)).asks).toBeNull();
  });

  it('shows suggestions for a search of nothing but spaces', () => {
    expect(searchView('  ', null).state).toBe('suggest');
  });
});

describe('what search asks of the server', () => {
  const draft = (text: string, settled: string | null, over = '') => ({
    text,
    over,
    settled,
    submitted: false,
  });

  it('asks for at most what the server takes, trimmed, the field keeping all that is typed', () => {
    const long = `${'r'.repeat(199)}🎵🎵`;
    const capped = `${'r'.repeat(199)}🎵`;
    expect(searchView('', draft(`${long} `, `${long} `))).toEqual({
      state: 'suggest',
      asks: { suggest: capped },
      query: `${long} `,
    });
    expect(searchView(long, null).asks).toEqual({ q: capped });
  });

  /** An API answering suggest and search, recording each path asked. */
  function api(results: unknown[]) {
    const asked: string[] = [];
    const client = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async (request) => {
        const url = new URL(request.url);
        asked.push(`${url.pathname}?${url.searchParams}`);
        const body = url.pathname.endsWith('/suggest')
          ? { suggestions: [{ kind: 'recent', text: 'rise', ref: null }], hasRequests: false }
          : {
              query: url.searchParams.get('q'),
              results,
              books: [],
              albums: [],
              songs: [],
              podcasts: [],
              artists: [],
              playlists: [],
              streaming: 'ok',
              hasRequests: false,
            };
        return new Response(JSON.stringify(body), {
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    return { client, asked };
  }

  it('asks only for suggestions while typing, never for results', async () => {
    const { client, asked } = api([]);
    const loaded = await loadSearchPage(client, { suggest: 'ri' }, empty);
    expect(asked).toEqual(['/api/search/suggest?q=ri']);
    expect(loaded.data.suggestions.map((s) => s.title)).toEqual(['rise']);
  });

  it('asks for the results of a search, and says whether it found anything', async () => {
    const found = api([result({})]);
    expect((await loadSearchPage(found.client, { q: 'ri' }, empty)).found).toBe(true);
    expect(found.asked).toEqual(['/api/search?q=ri']);
    const none = api([]);
    expect((await loadSearchPage(none.client, { q: 'zz' }, empty)).found).toBe(false);
  });
});

describe('what search draws as its answers come', () => {
  const typed = (text: string, over = '') => ({ text, over, settled: text, submitted: false });
  const suggesting = (...titles: string[]): SearchLoaded => ({
    data: {
      ...empty,
      suggestions: titles.map((title) => ({ title, meta: 'Album', query: title, icon: 'search' })),
    },
    found: true,
    moving: false,
  });
  const found = (title: string): SearchLoaded => ({
    data: { ...empty, top: [{ ...search.placeholder.top[0]!, title }] },
    found: true,
    moving: false,
  });
  const titles = (drawn: SearchDrawn) => drawn.data.suggestions.map((s) => s.title);

  it('draws the suggestions for the text that settled, the field holding the draft', () => {
    const drawn = searchLive('', typed('ri'), empty).draw({ data: suggesting('Rise') }, null);
    expect(drawn.state).toBe('suggest');
    expect(titles(drawn)).toEqual(['Rise']);
    expect(drawn.data.query).toBe('ri');
  });

  it('keeps the last suggestions drawn while the next load, and draws none when they fail', () => {
    const before = searchLive('', typed('ri'), empty).draw({ data: suggesting('Rise') }, null);
    const live = searchLive('', typed('meg'), empty);
    const loading = live.draw(undefined, before);
    expect(titles(loading)).toEqual(['Rise']);
    expect(loading.data.query).toBe('meg');
    expect(titles(live.draw('failed', before))).toEqual([]);
  });

  it('draws the results of a search that found something', () => {
    const drawn = searchLive('ri', null, empty).draw({ data: found('Rise') }, null);
    expect(drawn.state).toBe('full');
    expect(drawn.data.top[0]?.title).toBe('Rise');
    expect(drawn.data.query).toBe('ri');
  });

  it('draws the page’s empty state when a search finds nothing, and its failed state when it fails', () => {
    const none = searchLive('zz', null, empty).draw(
      { data: { data: empty, found: false, moving: false } },
      null,
    );
    expect(none.state).toBe('empty');
    const failed = searchLive('zz', null, empty).draw('failed', null);
    expect(failed.state).toBe('failed');
    expect(failed.data.top).toEqual([]);
  });

  it('keeps what it drew while a search loads, the earlier results or the suggestions, never empty rows', () => {
    const live = searchLive('po', null, empty);
    const earlier = searchLive('ri', null, empty).draw({ data: found('Rise') }, null);
    const kept = live.draw(undefined, earlier);
    expect(kept.state).toBe('full');
    expect(kept.data.top[0]?.title).toBe('Rise');
    expect(kept.data.query).toBe('po');
    const suggested = searchLive('', typed('po'), empty).draw({ data: suggesting('Poems') }, null);
    expect(live.draw(undefined, suggested).state).toBe('suggest');
    expect(titles(live.draw(undefined, suggested))).toEqual(['Poems']);
    expect(live.draw(undefined, null)).toEqual({
      state: 'suggest',
      data: { ...empty, query: 'po' },
    });
  });

  it('draws the newest settled text’s suggestions when the answers come out of order', async () => {
    const pages = createPageStore({ onSignedOut: () => undefined });
    const held = new Map<string, (loaded: SearchLoaded) => void>();
    let last: SearchDrawn | null = null;
    /** Types `text`, asks for its suggestions as the page does, and draws what is kept. */
    const typing = (text: string) => {
      const live = searchLive('', typed(text), empty);
      const key = pageKey('search', live.asks!);
      void pages.load(key, () => new Promise((resolve) => held.set(text, resolve)));
      return () => {
        last = live.draw(
          answerFrom(pages.peek(key) as SearchLoaded | undefined, pages.failed(key)),
          last,
        );
        return titles(last);
      };
    };
    const drawR = typing('r');
    expect(drawR()).toEqual([]);
    held.get('r')!(suggesting('Rumours'));
    await Promise.resolve();
    expect(drawR()).toEqual(['Rumours']);
    typing('ri');
    const drawRis = typing('ris');
    expect(drawRis()).toEqual(['Rumours']);
    held.get('ris')!(suggesting('Rise and Shine'));
    await Promise.resolve();
    expect(drawRis()).toEqual(['Rise and Shine']);
    held.get('ri')!(suggesting('Rise'));
    await Promise.resolve();
    expect(drawRis()).toEqual(['Rise and Shine']);
  });
});

describe('[M3.books] a book the library lacks, in Search', () => {
  const book = (over: Partial<SearchBook> = {}): SearchBook => ({
    ref: {
      medium: 'book',
      target: { title: 'Kidnapped', creator: 'R. L. Stevenson', ids: { asin: 'B000000001' } },
    },
    title: 'Kidnapped',
    author: 'R. L. Stevenson',
    narrator: 'A Reader',
    year: 1999,
    art: '/api/search/books/B000000001/art',
    status: null,
    progress: null,
    item: null,
    ...over,
  });
  const answered = (...books: SearchBook[]) =>
    SearchResults.parse({
      query: 'k',
      results: [],
      books,
      albums: [],
      songs: [],
      podcasts: [],
      artists: [],
      playlists: [],
      streaming: 'ok',
      hasRequests: false,
    });
  const rows = (...books: SearchBook[]) => searchData(answered(...books), empty).outside.books;

  it('offers a book nobody has asked for, with the request its string ref stands for', () => {
    const [row] = rows(book());
    expect(row?.standing).toEqual([]);
    expect(row?.arrived).toEqual([]);
    expect(row?.asking[0]).toMatchObject({
      title: 'Kidnapped',
      meta: 'Book · R. L. Stevenson · A Reader · 1999',
      status: null,
      tone: null,
      action: 'Request',
    });
    expect(row?.asking[0]?.image).toContain('/api/search/books/B000000001/art');
    expect(requestOf(row?.asking[0]?.ref ?? '')).toEqual(book().ref);
  });

  it('draws a request on its way or failed as its status alone, with nothing to press', () => {
    const say = (over: Partial<SearchBook>) => {
      const [row] = rows(book(over));
      expect(row?.asking).toEqual([]);
      expect(row?.arrived).toEqual([]);
      expect(Object.keys(row?.standing[0] ?? {})).not.toContain('action');
      return [row?.standing[0]?.status, row?.standing[0]?.tone];
    };
    expect(say({ status: 'requested' })).toEqual(['Requested', 'request']);
    expect(say({ status: 'downloading', progress: 0.42 })).toEqual([
      'Downloading · 42%',
      'progress',
    ]);
    expect(say({ status: 'failed' })).toEqual(['Failed', 'error']);
  });

  it('draws a book its request brought as In library, opening and playing the item it became', () => {
    const [row] = rows(book({ status: 'inLibrary', item: { source: 'abs', id: 'b9' } }));
    expect(row?.asking).toEqual([]);
    expect(row?.standing).toEqual([]);
    expect(row?.arrived[0]).toMatchObject({
      status: 'In library',
      tone: 'library',
      ref: 'abs:b9',
    });
    expect(Object.keys(row?.arrived[0] ?? {})).not.toContain('action');
  });

  it('leaves out what it does not know of a book', () => {
    const [row] = rows(book({ author: null, narrator: null, year: null, art: null }));
    expect(row?.asking[0]?.meta).toBe('Book');
    expect(row?.asking[0]?.image).toBe('');
  });

  it('draws results for books alone, with no top result, and looks again only while one moves', async () => {
    const loaded = (...books: SearchBook[]) =>
      loadSearchPage(
        createApiClient({
          baseUrl: 'http://auralis.test',
          fetch: async () => Response.json(answered(...books)),
        }),
        { q: 'k' },
        empty,
      );
    const only = await loaded(book());
    expect(only.found).toBe(true);
    expect(only.data.top).toEqual([]);
    expect(only.moving).toBe(false);
    expect((await loaded(book({ status: 'queued' }))).moving).toBe(true);
    expect((await loaded(book({ status: 'inLibrary' }))).moving).toBe(false);
    expect((await loaded(book({ status: 'failed' }))).moving).toBe(false);
    expect((await loaded()).found).toBe(false);
  });

  it('says on its row that a tap did not go through, and leaves the others alone', () => {
    const other = book({
      title: 'Treasure Island',
      ref: {
        medium: 'book',
        target: { title: 'Treasure Island', creator: null, ids: { asin: 'B000000002' } },
      },
    });
    const data = searchData(answered(book(), other), empty);
    const failedRef = data.outside.books[0]!.asking[0]!.ref;
    const said = searchRequestFailed(data, failedRef);
    expect(said.outside.books[0]!.asking[0]).toMatchObject({
      status: 'Request failed',
      tone: 'error',
      action: 'Request',
    });
    expect(said.outside.books[1]).toEqual(data.outside.books[1]);
    expect(said.errors).toEqual([]);
  });

  it('[M3.books] says a failure naming no row in the page’s banner, leaving every row as it was', () => {
    const data = searchData(answered(book()), empty);
    const said = searchRequestFailed(data, TOO_MANY_REQUESTS);
    expect(said.errors).toEqual([{ message: TOO_MANY_REQUESTS }]);
    expect(said.outside).toEqual(data.outside);
  });

  it('[M3.books] draws no banner until something has failed', () => {
    expect(empty.errors).toEqual([]);
    expect(searchData(answered(book()), empty).errors).toEqual([]);
  });
});

describe('[M3.ytmusic] songs from outside the library', () => {
  const ref = { source: 'ytmusic', id: 'lYBUbBu4W08' } as const;
  const song: SearchSong = {
    ref,
    title: 'Never Gonna',
    artists: ['An Artist', 'Another'],
    album: 'An Album',
    duration: 214,
    art: '/api/media/ytmusic:lYBUbBu4W08/art',
    availability: { kind: 'streamable' },
  };
  const answer = (over: Partial<SearchResults> = {}): SearchResults => ({
    query: 'never',
    results: [],
    books: [],
    albums: [],
    songs: [song],
    podcasts: [],
    artists: [],
    playlists: [],
    streaming: 'ok',
    hasRequests: false,
    ...over,
  });
  const nothing = { music: false, refused: null };

  it('draws a song as a row that plays, marked as streaming, its art through the server', () => {
    expect(songRowOf(song)).toEqual({
      plays: [
        {
          title: 'Never Gonna',
          meta: 'Song · Streams · An Artist, Another · An Album',
          image: '/api/media/ytmusic:lYBUbBu4W08/art?size=small',
          status: null,
          tone: null,
          playRef: 'ytmusic:lYBUbBu4W08',
          ref: 'ytmusic:lYBUbBu4W08',
          menu: [{ key: 'keep', label: 'Add to library', icon: 'library_add' }],
        },
      ],
      follows: [],
    });
  });

  it('leaves out an album a song has none of, and draws a song with no art', () => {
    const [row] = songRowOf({ ...song, album: null, art: null }).plays;
    expect(row?.meta).toBe('Song · Streams · An Artist, Another');
    expect(row?.image).toBe('');
  });

  it('lists the songs outside your library, and says nothing while streaming works', () => {
    const data = searchData(answer(), empty);
    expect(data.outside.music).toEqual([songRowOf(song)]);
    expect(data.errors).toEqual([]);
  });

  it('counts a search that found only songs as found', async () => {
    const client = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async () =>
        new Response(JSON.stringify(answer()), {
          headers: { 'content-type': 'application/json' },
        }),
    });
    expect((await loadSearchPage(client, { q: 'never' }, empty)).found).toBe(true);
  });

  it('says streaming is unavailable in the banner, with the library rows still drawn', () => {
    const data = searchData(
      answer({ songs: [], streaming: 'unavailable', results: [result({}), result({})] }),
      empty,
    );
    expect(data.errors).toEqual([
      { message: 'Streaming unavailable. Your own music still plays.' },
    ]);
    expect(data.top).toHaveLength(1);
    expect(data.library).toHaveLength(1);
  });

  it('names Play next on a song while music plays, and Play otherwise, in the same place', () => {
    const data = searchData(answer(), empty);
    expect(searchHeard(data, nothing).outside.music).toEqual([songRowOf(song)]);
    const [row] = songRowOf(song).plays;
    expect(searchHeard(data, { music: true, refused: null }).outside.music).toEqual([
      { plays: [], follows: [row] },
    ]);
  });

  it('[M3.ytmusic] offers Play next on a song the household holds while music plays, never on an album', () => {
    const track = result({
      kind: 'track',
      ref: { source: 'jellyfin', id: 't1' },
      parent: { ref: { source: 'jellyfin', id: 'an-album' }, title: 'An album' },
    });
    const anAlbum = result({ kind: 'album' });
    const data = {
      ...empty,
      top: [rowOf(track)],
      library: [rowOf(track), rowOf(anAlbum)],
      outside: { ...empty.outside, household: [rowOf(track)] },
    };
    const heard = searchHeard(data, { music: true, refused: null });
    expect(heard.top[0]!.next).toBe('Play next');
    expect(heard.library.map(({ next }) => next)).toEqual(['Play next', '']);
    expect(heard.outside.household[0]!.next).toBe('Play next');
    const quiet = searchHeard(data, nothing);
    expect(quiet.library.map(({ next }) => next)).toEqual(['', '']);
  });

  it('[M3.ytmusic] says in the one banner which song a queue stepped over, and why', () => {
    const data = searchData(answer(), empty);
    const met = (title: string | null) =>
      searchHeard(data, {
        music: true,
        refused: { ref, error: 'song_live', skipped: { title } },
      }).errors;
    expect(met('Take on Me')).toEqual([
      { message: 'Skipped “Take on Me”. This song is a live stream, so it can’t play here.' },
    ]);
    expect(met(null)).toEqual([
      { message: 'Skipped a song. This song is a live stream, so it can’t play here.' },
    ]);
  });

  it('[M3.ytmusic] says in the one banner that the music stopped with nothing for autoplay', () => {
    const refused = { ref, error: null, ranOut: true as const };
    expect(searchHeard(searchData(answer(), empty), { music: false, refused }).errors).toEqual([
      { message: 'Stopped: autoplay found nothing to play after this song.' },
    ]);
  });

  it('[M1.queue/e] says in the one banner that the server is out of reach', () => {
    const refused = { ref, error: null, unreachable: true as const };
    expect(searchHeard(searchData(answer(), empty), { music: false, refused }).errors).toEqual([
      { message: 'The server can’t be reached, and nothing more is loaded to play.' },
    ]);
  });

  it('[M3.ytmusic] says in the one banner that a run of songs stopped the player', () => {
    const refused = { ref, error: null, skipped: { title: 'A' }, stoppedAfter: 5 };
    expect(searchHeard(searchData(answer(), empty), { music: false, refused }).errors).toEqual([
      { message: 'Stopped: 5 songs in a row could not play.' },
    ]);
  });

  it.each([
    ['song_live', 'This song is a live stream, so it can’t play here.'],
    ['song_premiere', 'This song hasn’t premiered yet.'],
    ['song_no_length', 'This song has no set length, so it can’t play here.'],
    ['song_region_blocked', 'This song isn’t available in this country.'],
    ['song_members_only', 'This song is only for a channel’s members.'],
    ['not_found', 'This song is no longer on YouTube Music.'],
    ['unsupported_format', 'This song is too long to play here.'],
    ['streaming_unavailable', 'Streaming unavailable. Your own music still plays.'],
    ['upstream_failed', 'This song could not play.'],
    [null, 'This song could not play.'],
  ])('says in the one banner why a song was refused: %s', (error, message) => {
    const data = searchData(answer({ streaming: 'unavailable' }), empty);
    expect(searchHeard(data, { music: false, refused: { ref, error } }).errors).toEqual([
      { message },
    ]);
  });
});

describe('[M3.keep] keeping a song from YouTube Music', () => {
  const ref = { source: 'ytmusic', id: 'lYBUbBu4W08' } as const;
  const song = (availability: SearchSong['availability']): SearchSong => ({
    ref,
    title: 'Never Gonna',
    artists: ['An Artist'],
    album: null,
    duration: 214,
    art: null,
    availability,
  });
  const answer = (...songs: SearchSong[]): SearchResults => ({
    query: 'never',
    results: [],
    books: [],
    albums: [],
    songs,
    podcasts: [],
    artists: [],
    playlists: [],
    streaming: 'ok',
    hasRequests: false,
  });

  it('offers Add to library in a streamable song’s menu, on the song its ref names', () => {
    const [row] = songRowOf(song({ kind: 'streamable' })).plays;
    expect(row?.menu).toEqual([{ key: 'keep', label: 'Add to library', icon: 'library_add' }]);
    expect(row?.ref).toBe('ytmusic:lYBUbBu4W08');
    expect(row?.status).toBeNull();
    expect(row?.tone).toBeNull();
  });

  it('offers nothing once the song is being kept, and says where its keep stands', () => {
    const asked = songRowOf(song({ kind: 'requested', status: 'searching' })).plays[0];
    expect(asked?.menu).toEqual([]);
    expect(asked?.status).toBe('Searching…');
    expect(asked?.tone).toBe('progress');
    const coming = songRowOf(song({ kind: 'requested', status: 'downloading', progress: 0.38 }));
    expect(coming.plays[0]?.status).toBe('Downloading · 38%');
    expect(songRowOf(song({ kind: 'requested', status: 'importing' })).plays[0]?.status).toBe(
      'Importing',
    );
  });

  it('offers Add to library again on a song whose keep failed, and says it failed', () => {
    const [row] = songRowOf(song({ kind: 'requested', status: 'failed' })).plays;
    expect(row?.menu).toEqual([{ key: 'keep', label: 'Add to library', icon: 'library_add' }]);
    expect(row?.tone).toBe('error');
    const data = searchData(answer(song({ kind: 'requested', status: 'failed' })), empty);
    expect(searchOffers(data, 'ytmusic:lYBUbBu4W08')).toBe(true);
  });

  it('offers nothing for a song the household owns', () => {
    expect(songRowOf(song({ kind: 'owned' })).plays[0]?.menu).toEqual([]);
  });

  it('takes a choice only on a song row whose menu offers something', () => {
    const other = {
      ...song({ kind: 'requested', status: 'importing' }),
      ref: { source: 'ytmusic', id: 'x2' } as const,
    };
    const data = searchData(answer(song({ kind: 'streamable' }), other), empty);
    expect(searchOffers(data, 'ytmusic:lYBUbBu4W08')).toBe(true);
    expect(searchOffers(data, 'ytmusic:x2')).toBe(false);
    expect(searchOffers(data, 'ytmusic:nowhere')).toBe(false);
    const playing = searchHeard(data, { music: true, refused: null });
    expect(searchOffers(playing, 'ytmusic:lYBUbBu4W08')).toBe(true);
  });

  it('keeps its menu and status while music plays and its button says Play next', () => {
    const data = searchData(answer(song({ kind: 'requested', status: 'importing' })), empty);
    const [row] = searchHeard(data, { music: true, refused: null }).outside.music[0]!.follows;
    expect(row?.status).toBe('Importing');
    expect(row?.menu).toEqual([]);
  });

  it('looks again while a song it lists is being kept, and not once none is', async () => {
    const loaded = (...songs: SearchSong[]) =>
      loadSearchPage(
        createApiClient({
          baseUrl: 'http://auralis.test',
          fetch: async () => Response.json(answer(...songs)),
        }),
        { q: 'never' },
        empty,
      );
    expect((await loaded(song({ kind: 'streamable' }))).moving).toBe(false);
    expect((await loaded(song({ kind: 'requested', status: 'requested' }))).moving).toBe(true);
    expect((await loaded(song({ kind: 'requested', status: 'failed' }))).moving).toBe(false);
  });

  it('keeps the song by POST /api/keep with its ref, then has the page load again', async () => {
    const asked: { url: string; method: string; body: unknown }[] = [];
    const api = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async (input: Request) => {
        asked.push({ url: input.url, method: input.method, body: await input.json() });
        return Response.json({}, { status: 200 });
      },
    });
    expect(await searchVerb(api, 'ytmusic:lYBUbBu4W08', 'keep')).toEqual({ reload: true });
    expect(asked).toEqual([{ url: 'http://auralis.test/api/keep', method: 'POST', body: { ref } }]);
  });

  it('asks nothing for a verb it does not know or a ref that names no song', async () => {
    let asked = 0;
    const api = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async () => {
        asked += 1;
        return Response.json({});
      },
    });
    await expect(searchVerb(api, 'ytmusic:lYBUbBu4W08', 'delete')).rejects.toThrow();
    await expect(searchVerb(api, 'not a ref', 'keep')).rejects.toThrow();
    expect(asked).toBe(0);
  });

  it('throws SignedOut when the keep is refused for want of a sign-in', async () => {
    const api = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async () => Response.json({ error: 'unauthorized' }, { status: 401 }),
    });
    await expect(searchVerb(api, 'ytmusic:lYBUbBu4W08', 'keep')).rejects.toBeInstanceOf(SignedOut);
  });
});

describe('[M3.albums] an album the library lacks, in Search', () => {
  const MBID = '5990b23f-6412-3eaf-989c-a4831f4f95f7';
  const album = (over: Partial<SearchAlbum> = {}): SearchAlbum => ({
    ref: {
      medium: 'album',
      target: { title: 'The Slip', creator: 'Nine Inch Nails', ids: { mbid: MBID } },
    },
    title: 'The Slip',
    artist: 'Nine Inch Nails',
    year: 2008,
    type: 'album',
    art: `/api/search/albums/${MBID}/art`,
    status: null,
    progress: null,
    item: null,
    kept: 0,
    ...over,
  });
  const answered = (...albums: SearchAlbum[]) =>
    SearchResults.parse({
      query: 'the slip',
      results: [],
      books: [],
      albums,
      songs: [],
      podcasts: [],
      artists: [],
      playlists: [],
      streaming: 'ok',
      hasRequests: false,
    });
  const rows = (...albums: SearchAlbum[]) => searchData(answered(...albums), empty).outside.albums;

  it('offers an album nobody has asked for as Add to library, with the request its string ref stands for', () => {
    const [row] = rows(album());
    expect(row?.standing).toEqual([]);
    expect(row?.arrived).toEqual([]);
    expect(row?.asking[0]).toMatchObject({
      title: 'The Slip',
      meta: 'Album · Nine Inch Nails · 2008',
      status: null,
      tone: null,
      action: 'Add to library',
    });
    expect(row?.asking[0]?.image).toContain(`/api/search/albums/${MBID}/art`);
    expect(requestOf(row?.asking[0]?.ref ?? '')).toEqual(album().ref);
  });

  it('names a kind other than an album, and says how many of its songs the person kept', () => {
    expect(rows(album({ type: 'ep' }))[0]?.asking[0]?.meta).toBe('EP · Nine Inch Nails · 2008');
    expect(rows(album({ type: 'single' }))[0]?.asking[0]?.meta).toBe(
      'Single · Nine Inch Nails · 2008',
    );
    expect(rows(album({ kept: 1 }))[0]?.asking[0]?.meta).toBe(
      'Album · Nine Inch Nails · 2008 · 1 song kept',
    );
    expect(rows(album({ kept: 3 }))[0]?.asking[0]?.meta).toBe(
      'Album · Nine Inch Nails · 2008 · 3 songs kept',
    );
  });

  it('leaves out what it does not know of an album', () => {
    const [row] = rows(album({ artist: null, year: null, type: null, art: null }));
    expect(row?.asking[0]?.meta).toBe('Album');
    expect(row?.asking[0]?.image).toBe('');
  });

  it('draws a request on its way or failed as its status alone, leading to Requests', () => {
    const say = (over: Partial<SearchAlbum>) => {
      const [row] = rows(album(over));
      expect(row?.asking).toEqual([]);
      expect(row?.arrived).toEqual([]);
      expect(Object.keys(row?.standing[0] ?? {})).not.toContain('action');
      return [row?.standing[0]?.status, row?.standing[0]?.tone];
    };
    expect(say({ status: 'searching' })).toEqual(['Searching…', 'progress']);
    expect(say({ status: 'needsChoice' })).toEqual(['Needs choice', 'request']);
    expect(say({ status: 'downloading', progress: 0.4 })).toEqual([
      'Downloading · 40%',
      'progress',
    ]);
    expect(say({ status: 'failed' })).toEqual(['Failed', 'error']);
  });

  it('draws an album its request brought as In library, opening and playing the album it became', () => {
    const [row] = rows(
      album({ status: 'inLibrary', item: { source: 'jellyfin', id: 'al1' }, kept: 2 }),
    );
    expect(row?.asking).toEqual([]);
    expect(row?.standing).toEqual([]);
    expect(row?.arrived[0]).toMatchObject({
      status: 'In library',
      tone: 'library',
      ref: 'jellyfin:al1',
    });
  });

  it('says on its row that a tap did not go through, leaving the books alone', () => {
    const answer = SearchResults.parse({ ...answered(album()), books: [] });
    const data = searchData(answer, empty);
    const said = searchRequestFailed(data, data.outside.albums[0]!.asking[0]!.ref);
    expect(said.outside.albums[0]!.asking[0]).toMatchObject({
      status: 'Request failed',
      tone: 'error',
      action: 'Add to library',
    });
    expect(said.errors).toEqual([]);
  });

  it('counts albums as found, and looks again while one is on its way', async () => {
    const loaded = (...albums: SearchAlbum[]) =>
      loadSearchPage(
        createApiClient({
          baseUrl: 'http://auralis.test',
          fetch: async () => Response.json(answered(...albums)),
        }),
        { q: 'the slip' },
        empty,
      );
    expect((await loaded(album())).found).toBe(true);
    expect((await loaded(album())).moving).toBe(false);
    expect((await loaded(album({ status: 'downloading', progress: 0.1 }))).moving).toBe(true);
    expect((await loaded(album({ status: 'needsChoice' }))).moving).toBe(true);
    expect((await loaded(album({ status: 'failed' }))).moving).toBe(false);
    expect((await loaded(album({ status: 'inLibrary' }))).moving).toBe(false);
  });
});

describe('[M3.spotify] a pasted Spotify playlist link in Search', () => {
  const pasted = {
    from: 'https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe',
    name: 'All Out 80s',
    count: 150,
    art: '/api/search/playlists/ab67706f000000027b7e9a5c3b5ab5b1d7c3e5f2/art',
  };
  const answered = (playlists: unknown[]) =>
    SearchResults.parse({
      query: pasted.from,
      results: [],
      books: [],
      albums: [],
      podcasts: [],
      songs: [],
      artists: [],
      playlists,
      streaming: 'ok',
      hasRequests: false,
    });

  it('[M3.spotify] answers the playlist’s row: its name, its size and cover, importing by its link', () => {
    expect(searchData(answered([pasted]), empty).outside.playlist).toEqual([
      {
        title: 'All Out 80s',
        meta: 'Spotify playlist · 150 songs',
        image: `${pasted.art}?size=small`,
        from: pasted.from,
      },
    ]);
    expect(searchData(answered([]), empty).outside.playlist).toEqual([]);
  });

  it('[M3.spotify] counts the playlist’s row as something found', async () => {
    const client = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async () =>
        new Response(JSON.stringify(answered([pasted])), {
          headers: { 'content-type': 'application/json' },
        }),
    });
    expect((await loadSearchPage(client, { q: pasted.from }, empty)).found).toBe(true);
  });
});

describe('[M3.podcasts] a podcast in Search', () => {
  const ref = {
    medium: 'podcast' as const,
    target: {
      title: 'Maintenance Phase',
      creator: 'Aubrey Gordon & Michael Hobbes',
      ids: { feedUrl: 'https://feeds.example.org/maintenance', itunesId: '1511103325' },
    },
  };
  const show = (over: Partial<SearchShow> = {}): SearchShow => ({
    ref,
    title: 'Maintenance Phase',
    host: 'Aubrey Gordon & Michael Hobbes',
    episodes: 162,
    art: '/api/search/podcasts/1511103325/art',
    status: null,
    item: null,
    following: false,
    ...over,
  });
  const answered = (...podcasts: SearchShow[]) =>
    SearchResults.parse({
      query: 'maintenance phase',
      results: [],
      books: [],
      albums: [],
      songs: [],
      podcasts,
      artists: [],
      playlists: [],
      streaming: 'ok',
      hasRequests: false,
    });
  const rows = (...shows: SearchShow[]) => searchData(answered(...shows), empty).outside.podcasts;
  const subscribe = { on: 'Subscribed', off: 'Subscribe' };

  it('offers a show the household lacks as Subscribe, asking for it with the request its ref stands for', () => {
    const [row] = rows(show());
    expect(row?.follows).toEqual([]);
    expect(row?.asking[0]).toMatchObject({
      title: 'Maintenance Phase',
      meta: 'Podcast · Aubrey Gordon & Michael Hobbes · 162 episodes',
      status: null,
      tone: null,
      action: 'Subscribe',
    });
    expect(row?.asking[0]?.image).toContain('/api/search/podcasts/1511103325/art');
    expect(requestOf(row?.asking[0]?.ref ?? '')).toEqual(ref);
  });

  it('leaves out what it does not know of a show, and counts one episode as one', () => {
    expect(rows(show({ host: null, episodes: null, art: null }))[0]?.asking[0]).toMatchObject({
      meta: 'Podcast',
      image: '',
    });
    expect(rows(show({ episodes: 1 }))[0]?.asking[0]?.meta).toBe(
      'Podcast · Aubrey Gordon & Michael Hobbes · 1 episode',
    );
  });

  it('draws a show the household holds as one that opens its page and follows from its own button', () => {
    const held = { source: 'abs' as const, id: 'li_show' };
    const [unfollowed] = rows(show({ item: held, following: false }));
    expect(unfollowed?.asking).toEqual([]);
    expect(unfollowed?.follows[0]).toMatchObject({
      title: 'Maintenance Phase',
      item: 'abs:li_show',
      following: false,
      status: null,
      tone: null,
      subscribe,
    });
    const [followed] = rows(show({ item: held, following: true, status: 'inLibrary' }));
    expect(followed?.follows[0]).toMatchObject({ item: 'abs:li_show', following: true });
  });

  it('draws a request on its way with its status and no button to ask again', () => {
    const [row] = rows(show({ status: 'importing' }));
    expect(row?.asking[0]).toMatchObject({ status: 'Importing', tone: 'progress' });
    expect(requestOf(row?.asking[0]?.ref ?? '')).toBeNull();
  });

  it('draws a failed request as failed, its button asking again', () => {
    const [row] = rows(show({ status: 'failed' }));
    expect(row?.asking[0]).toMatchObject({ status: 'Failed', tone: 'error', action: 'Subscribe' });
    expect(requestOf(row?.asking[0]?.ref ?? '')).toEqual(ref);
  });

  it('says on its row that a tap did not go through', () => {
    const data = searchData(answered(show()), empty);
    const said = searchRequestFailed(data, data.outside.podcasts[0]!.asking[0]!.ref);
    expect(said.outside.podcasts[0]!.asking[0]).toMatchObject({
      status: 'Request failed',
      tone: 'error',
      action: 'Subscribe',
    });
    expect(said.errors).toEqual([]);
  });

  it('counts shows as found, and looks again while one is on its way', async () => {
    const loaded = (...shows: SearchShow[]) =>
      loadSearchPage(
        createApiClient({
          baseUrl: 'http://auralis.test',
          fetch: async () => Response.json(answered(...shows)),
        }),
        { q: 'maintenance phase' },
        empty,
      );
    expect((await loaded(show())).found).toBe(true);
    expect((await loaded(show())).moving).toBe(false);
    expect((await loaded(show({ status: 'searching' }))).moving).toBe(true);
    expect((await loaded(show({ status: 'failed' }))).moving).toBe(false);
    expect(
      (await loaded(show({ status: 'inLibrary', item: { source: 'abs' as const, id: 'x' } })))
        .moving,
    ).toBe(false);
  });
});
