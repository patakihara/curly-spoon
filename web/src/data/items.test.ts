import { ItemDetail, type RequestRef } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { createApiClient } from '../api/client';
import { frame as album } from '../generated/pages/Album';
import { frame as book } from '../generated/pages/Book';
import { frame as episodePage } from '../generated/pages/Episode';
import { frame as show } from '../generated/pages/Show';
import {
  albumData,
  albumVerb,
  bookData,
  episodeData,
  followShow,
  showAwaited,
  showData,
} from './items';
import { SignedOut } from './store';

const detail = (over: Partial<ItemDetail>): ItemDetail =>
  ItemDetail.parse({
    ref: { source: 'abs', id: 'b1' },
    kind: 'book',
    title: 'The Salt Road',
    sub: 'Rosa Elin',
    art: '/api/media/abs:b1/art',
    progress: null,
    duration: null,
    availability: { kind: 'owned' },
    chapters: [],
    episodes: [],
    tracks: [],
    request: null,
    ...over,
  });

describe('[M1.shell] a book’s page from GET /api/items/{ref}', () => {
  const data = bookData(
    detail({
      progress: 0.25,
      duration: 7200,
      chapters: [
        { title: 'Prologue', start: 0, end: 1080 },
        { title: 'The Harbour', start: 1080, end: 4800 },
        { title: 'Low Tide', start: 4800, end: 7200 },
      ],
    }),
    book.placeholder,
  );

  it('heads the page with the book, its author, art, progress, length and what is left', () => {
    expect(data).toMatchObject({
      ref: 'abs:b1',
      title: 'The Salt Road',
      kind: book.placeholder.kind,
      author: 'Rosa Elin',
      image: '/api/media/abs:b1/art?size=medium',
      progress: 0.25,
      meta: '2 h 0 m · 1 h 30 m left',
    });
  });

  it('lists its chapters with where each starts and how long it is, marking the one you are in', () => {
    expect(data.chapters).toEqual([
      { number: 1, title: 'Prologue', meta: '0:00 · 18 min', status: null, tone: null },
      {
        number: 2,
        title: 'The Harbour',
        meta: '18:00 · 1 h 2 m',
        status: '50 min left',
        tone: 'library',
      },
      { number: 3, title: 'Low Tide', meta: '1:20:00 · 40 min', status: null, tone: null },
    ]);
  });

  it('leaves what the answer does not hold empty: series, narrations, rating, more, about', () => {
    expect(data.series).toEqual({ label: '', ref: '' });
    expect(data.narrations).toEqual([]);
    expect(data.more.series.items).toEqual([]);
    expect(data.more.author.items).toEqual([]);
    expect(data.about).toBe('');
    expect(data.menu).toEqual([]);
  });

  it('draws a book with no art and no length without a broken image or a stray fact', () => {
    const bare = bookData(detail({ art: null }), book.placeholder);
    expect(bare.image).toBe('');
    expect(bare.meta).toBe('');
    expect(bare.progress).toBe(0);
  });
});

describe('[M1.shell] a show’s page from GET /api/items/{ref}', () => {
  const data = showData(
    detail({
      ref: { source: 'abs', id: 's1' },
      kind: 'show',
      title: 'Megacorp',
      art: '/api/media/abs:s1/art',
      sort: 'newest',
      following: true,
      episodes: [
        {
          ref: { source: 'abs', id: 'e2' },
          title: 'Part Two',
          description: 'The second part.',
          publishedAt: Date.UTC(2023, 8, 6),
          duration: 3120,
          progress: 0.4,
          finished: false,
          played: false,
          absent: false,
        },
        {
          ref: { source: 'abs', id: 'e1' },
          title: 'Part One',
          description: null,
          publishedAt: null,
          duration: null,
          progress: null,
          finished: true,
          played: true,
          absent: false,
        },
      ],
    }),
    show.placeholder,
  );

  it('heads the page with the show, its host, art and how many episodes are unplayed', () => {
    expect(data).toMatchObject({
      title: 'Megacorp',
      ref: 'abs:s1',
      kind: show.placeholder.kind,
      host: 'Rosa Elin',
      image: '/api/media/abs:s1/art?size=medium',
      meta: '2 episodes · 0 unplayed',
      following: true,
      subscribe: show.placeholder.subscribe,
    });
  });

  it('lists its episodes in the show’s order, each playing by its own ref', () => {
    expect(data.episodes).toEqual([
      {
        title: 'Part Two',
        ref: 'abs:e2',
        description: 'The second part.',
        meta: ['6 Sept 2023', '52 min', '31 min left'],
        image: '/api/media/abs:s1/art?size=small',
        progress: 0.4,
        finished: false,
        absent: false,
      },
      {
        title: 'Part One',
        ref: 'abs:e1',
        description: '',
        meta: [],
        image: '/api/media/abs:s1/art?size=small',
        progress: null,
        finished: true,
        absent: false,
      },
    ]);
    expect(data.related).toEqual([]);
    expect(data.about).toBe('');
  });

  it('[M2.sorting] names the order its episodes came in on its sort bar, whose menu offers both', () => {
    expect(data.sort).toEqual({
      ref: 'abs:s1',
      value: 'Newest first',
      options: show.placeholder.sort.options,
    });
    const serial = showData(
      detail({ ref: { source: 'abs', id: 's1' }, kind: 'show', sort: 'oldest', following: true }),
      show.placeholder,
    );
    expect(serial.sort.value).toBe('Oldest first');
  });
});

describe('[M3.podcasts] following a show from its page', () => {
  const episode = (absent: boolean) => ({
    ref: { source: 'abs' as const, id: 'e1' },
    title: 'Part One',
    description: null,
    publishedAt: null,
    duration: null,
    progress: null,
    finished: false,
    played: false,
    absent,
  });
  const page = (following: boolean) =>
    showData(
      detail({
        ref: { source: 'abs', id: 's1' },
        kind: 'show',
        sort: 'oldest',
        following,
        episodes: [episode(!following)],
      }),
      show.placeholder,
    );

  it('draws a show you follow as Subscribed, its episodes as yours', () => {
    expect(page(true).following).toBe(true);
    expect(page(true).episodes[0]?.absent).toBe(false);
  });

  it('draws a show you do not follow as Subscribe, its episodes greyed as the server says', () => {
    expect(page(false).following).toBe(false);
    expect(page(false).episodes[0]?.absent).toBe(true);
  });

  const answering = (status = 200) => {
    const asked: { method: string; path: string }[] = [];
    const api = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async (input: Request) => {
        asked.push({ method: input.method, path: new URL(input.url).pathname });
        return new Response(status === 200 ? '{"ok":true}' : '{}', {
          status,
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    return { api, asked };
  };

  it('follows the show with PUT /api/subscriptions/{ref} and unfollows it with DELETE', async () => {
    const { api, asked } = answering();
    await followShow(api, 'abs:s1', true);
    await followShow(api, 'abs:s1', false);
    expect(asked).toEqual([
      { method: 'PUT', path: '/api/subscriptions/abs%3As1' },
      { method: 'DELETE', path: '/api/subscriptions/abs%3As1' },
    ]);
  });

  it('asks nothing for a ref that names no item', async () => {
    const { api, asked } = answering();
    await expect(followShow(api, 'salt-and-signal', true)).rejects.toThrow();
    expect(asked).toEqual([]);
  });

  it('goes to sign in when the server wants one, and fails when it refuses', async () => {
    await expect(followShow(answering(401).api, 'abs:s1', true)).rejects.toBeInstanceOf(SignedOut);
    await expect(followShow(answering(404).api, 'abs:s1', false)).rejects.toThrow();
  });
});

describe('[M2.sorting] a show’s page before its episodes answer', () => {
  it('names the order its address asks on the sort bar, and none when it asks none', () => {
    expect(showAwaited(show.placeholder, 'oldest').sort).toEqual({
      ref: '',
      value: 'Oldest first',
      options: [],
    });
    expect(showAwaited(show.placeholder, undefined).sort.value).toBe('');
    expect(showAwaited(show.placeholder, 'newest').episodes).toEqual([]);
  });
});

describe('[M1.shell] an album’s page from GET /api/items/{ref}', () => {
  const id = '65de8562c54b89ceef199f91bacd8709';
  const data = albumData(
    detail({
      ref: { source: 'jellyfin', id },
      kind: 'album',
      title: 'Rumours',
      sub: 'Fleetwood Mac',
      art: `/api/media/jellyfin:${id}/art`,
      duration: 2400,
      tracks: [
        {
          ref: { source: 'jellyfin', id: '7c8b8e35e6ec0f40736aadee1f8979bb' },
          number: 1,
          title: 'Second Hand News',
          sub: 'Fleetwood Mac',
          duration: 163,
        },
        {
          ref: { source: 'jellyfin', id: '5130cb0d529d7281f503eb95c427dd7b' },
          number: null,
          title: 'Dreams',
          sub: null,
          duration: null,
        },
      ],
    }),
    album.placeholder,
  );

  it('heads the page with the album, its artist, art, track count and length, playing by its ref', () => {
    expect(data).toMatchObject({
      ref: `jellyfin:${id}`,
      title: 'Rumours',
      kind: album.placeholder.kind,
      artist: 'Fleetwood Mac',
      image: `/api/media/jellyfin:${id}/art?size=medium`,
      meta: '2 tracks · 40 min',
    });
  });

  it('lists its tracks in order, numbered as the album numbers them', () => {
    expect(data.tracks).toEqual([
      {
        number: 1,
        title: 'Second Hand News',
        meta: 'Fleetwood Mac · 2:43',
        status: null,
        menu: [],
      },
      { number: 2, title: 'Dreams', meta: '', status: null, menu: [] },
    ]);
    expect(data.more.items).toEqual([]);
    expect(data.editions).toEqual({ label: '' });
  });
});

describe('[M1.shell] an episode’s page from GET /api/items/{ref}', () => {
  const data = episodeData(
    detail({
      ref: { source: 'abs', id: 'ep-1' },
      kind: 'episode',
      title: 'The Night Ferry',
      sub: 'The Long Read',
      art: '/api/media/abs:show-1/art',
      progress: 0.5,
      duration: 3120,
      episode: {
        show: { source: 'abs', id: 'show-1' },
        description: 'A crossing logged at six hours.',
        publishedAt: Date.UTC(2026, 7, 12),
        finished: false,
        played: false,
      },
    }),
    episodePage.placeholder,
  );

  it('heads the page with the episode, its show to open, when it came out, its length and what is left', () => {
    expect(data).toMatchObject({
      ref: 'abs:ep-1',
      title: 'The Night Ferry',
      kind: episodePage.placeholder.kind,
      show: 'The Long Read',
      showRef: 'abs:show-1',
      meta: '12 Aug 2026 · 52 min · 26 min left',
      progress: 0.5,
      image: '/api/media/abs:show-1/art?size=medium',
      notes: 'A crossing logged at six hours.',
    });
  });

  it('lists no other episodes and no menu of the canvas’s: the show’s page lists them', () => {
    expect(data.more).toEqual([]);
    expect(data.menu).toEqual([]);
  });

  it('shows a finished episode with no progress and nothing left', () => {
    const done = episodeData(
      detail({
        ref: { source: 'abs', id: 'ep-1' },
        kind: 'episode',
        progress: null,
        duration: 600,
        episode: {
          show: { source: 'abs', id: 'show-1' },
          description: null,
          publishedAt: null,
          finished: true,
          played: true,
        },
      }),
      episodePage.placeholder,
    );
    expect(done).toMatchObject({ meta: '10 min', progress: 0, notes: '' });
  });
});

describe('[M3.albums] a kept-only album’s page offers its lossless copy', () => {
  const id = '65de8562c54b89ceef199f91bacd8709';
  const request: RequestRef = {
    medium: 'album',
    target: {
      title: 'The Slip',
      creator: 'Nine Inch Nails',
      ids: { mbid: '5990b23f-6412-3eaf-989c-a4831f4f95f7' },
    },
  };
  const page = (over: Partial<ItemDetail> = {}) =>
    detail({
      ref: { source: 'jellyfin', id },
      kind: 'album',
      title: 'The Slip',
      sub: 'Nine Inch Nails',
      art: null,
      ...over,
    });

  it('gives an album whose every track is a kept song Add to library, in the canvas’s words', () => {
    const offered = album.placeholder.menu.find((item) => item.key === 'addToLibrary');
    expect(albumData(page({ request }), album.placeholder).menu).toEqual([offered]);
  });

  it('gives every other album no menu', () => {
    expect(albumData(page(), album.placeholder).menu).toEqual([]);
  });

  const answering = (item: ItemDetail, status = 202) => {
    const asked: { method: string; path: string; body: unknown }[] = [];
    const api = createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async (input: Request) => {
        const body = input.method === 'POST' ? await input.json() : null;
        asked.push({ method: input.method, path: new URL(input.url).pathname, body });
        if (input.method === 'GET') return Response.json(item);
        return new Response(status === 202 ? '{"id":"r1"}' : '{}', {
          status,
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    return { api, asked };
  };

  it('asks for the album with the page’s own request, then loads the page again', async () => {
    const { api, asked } = answering(page({ request }));
    expect(await albumVerb(api, `jellyfin:${id}`, 'addToLibrary')).toEqual({ reload: true });
    expect(asked.at(-1)).toEqual({ method: 'POST', path: '/api/requests', body: { ref: request } });
  });

  it('asks for nothing on an album with no request, or for any other verb', async () => {
    const none = answering(page());
    await expect(albumVerb(none.api, `jellyfin:${id}`, 'addToLibrary')).rejects.toThrow();
    expect(none.asked.filter(({ method }) => method === 'POST')).toEqual([]);
    const other = answering(page({ request }));
    await expect(albumVerb(other.api, `jellyfin:${id}`, 'artist')).rejects.toThrow();
    expect(other.asked).toEqual([]);
  });

  it('goes to sign in when the server wants one', async () => {
    const { api } = answering(page({ request }), 401);
    await expect(albumVerb(api, `jellyfin:${id}`, 'addToLibrary')).rejects.toBeInstanceOf(
      SignedOut,
    );
  });
});
