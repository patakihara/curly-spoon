/**
 * [M4.browse] and [M4.providers]: what Browse's job gathers from each service's recording, and the
 * shelves composed from it. The seeds are a recorded book, a recorded show and an owned song.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browse, BrowseSong, type MediaRef, mediaRefKey } from '@auralis/schema';
import { describe, expect, it, vi } from 'vitest';
import { ApplePodcastsClient } from './adapters/applepodcasts/client.js';
import { AbsClient } from './adapters/audiobookshelf/client.js';
import { AudibleClient } from './adapters/audible/client.js';
import { itemSummarySchema } from './adapters/audiobookshelf/schemas.js';
import {
  book as listenedBook,
  bookRef,
  index,
  karaMe,
  listsServer,
  one,
  SEPT_15,
  show1,
  two,
} from './adapters/http/listsServer.js';
import { recordingSchema } from './adapters/http/recording.js';
import { replayFetch } from './adapters/http/replay.js';
import { ItunesClient } from './adapters/itunes/client.js';
import { YtMusicClient } from './adapters/ytmusic/client.js';
import { composeBrowse } from './browse/compose.js';
import { ASK_AGAIN_MS, runBrowse } from './browse/job.js';
import { albumArtists, seedsFrom } from './browse/seeds.js';
import { topPlayed } from './browse/top.js';
import {
  albumsBy,
  bookSource,
  type BrowseSource,
  musicSource,
  podcastSource,
} from './browse/sources.js';
import { absTree, type IndexRow } from './libraryIndex/rows.js';
import { applyTree, emptyCounts } from './libraryIndex/store.js';
import { SongCatalogue } from './music/catalogue.js';
import { candidatesOf, foundAsin, replaceSeeds, seedsOf, writeCandidates } from './store/browse.js';
import { type Db, openDatabase } from './store/connection.js';
import {
  fillAlbums,
  importedPlays,
  importPlays,
  listPlayImports,
  rememberSong,
  removePlayImport,
} from './store/importedPlays.js';
import { rememberTracks } from './store/streamedTracks.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), 'adapters');
const recording = (upstream: string, call: string) =>
  recordingSchema.parse(
    JSON.parse(readFileSync(join(adapters, upstream, 'recordings', `${call}.json`), 'utf8')),
  );
const baseUrl = 'http://upstream.invalid';
const NOW = SEPT_15;
const log = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** "You Just Need to Lose Weight", which its Audiobookshelf folder gives no Audible id. */
const unmarked = itemSummarySchema.parse(
  (recording('audiobookshelf', 'index-book-1').response.body as { json: unknown }).json,
);
const book: MediaRef = { source: 'abs', id: unmarked.id };
const SONG_ID = 'lYBUbBu4W08';
const song: MediaRef = { source: 'ytmusic', id: SONG_ID };

function household(): Db {
  const db = openDatabase(':memory:');
  index(db);
  applyTree(db, absTree(unmarked), 1, emptyCounts());
  return db;
}

const audible = (calls: string[]) =>
  new AudibleClient({ baseUrl, fetch: replayFetch(calls.map((c) => recording('audible', c))) });

const podcasts = (db: Db) =>
  podcastSource({
    db,
    apple: {
      alsoLike: () =>
        new ApplePodcastsClient({
          baseUrl,
          fetch: replayFetch([recording('applepodcasts', 'also-like')]),
        })
          .alsoLike('1535408667')
          .then((ids) => ids.slice(0, 2)),
    },
    itunes: new ItunesClient({ baseUrl, fetch: replayFetch([recording('itunes', 'lookup')]) }),
  });

const music = (db: Db) => {
  const catalogue = new SongCatalogue({
    client: new YtMusicClient({
      baseUrl,
      fetch: replayFetch([recording('ytmusic', 'next-radio')]),
      now: () => NOW,
    }),
    db,
    now: () => NOW,
    log,
  });
  return musicSource({
    available: () => true,
    seedFor: (id: string) => catalogue.seedFor(id),
    radio: (id: string) => catalogue.radio(id),
  } as Parameters<typeof musicSource>[0]);
};

/** Audible's recorded similar books, whichever book is asked about. */
const similarBooks: BrowseSource = {
  gapMs: 0,
  similar: async () =>
    (await audible(['similar-hail-mary']).similar('B08G9PRS1K')).map((product) => ({
      source: 'audible',
      id: product.asin,
      item: product,
    })),
};

/** kara's server with every medium's pool filled from the recordings, and one seed of each. */
async function browsing() {
  const db = household();
  const server = await listsServer(db);
  const kara = server.users.kara!;
  for (const [medium, ref, title, source] of [
    ['music', song, 'A song', music(db)],
    ['books', book, 'You Just Need to Lose Weight', similarBooks],
    ['podcasts', show1, 'Marshall Islands', podcasts(db)],
  ] as const) {
    replaceSeeds(db, kara, medium, [{ seed: mediaRefKey(ref), title, heard: true }]);
    writeCandidates(db, medium, mediaRefKey(ref), await source.similar(ref), NOW);
  }
  const shelves = async () => server.ok(await server.call('GET', '/feed/shelves'), Browse).shelves;
  return { ...server, db, kara, shelves };
}

describe('[M4.providers] what each service says people also liked', () => {
  it('[M4.providers] YouTube Music’s radio lands in the pool, its songs kept', async () => {
    const db = household();
    const found = await music(db).similar(song);
    expect(found.length).toBeGreaterThan(10);
    expect(found.every(({ source, item }) => source === 'ytmusic' && item === null)).toBe(true);
    expect(found.map(({ id }) => id)).not.toContain(SONG_ID);
  });

  it('[M4.providers/b] a book without an Audible id is found by title and author, once', async () => {
    const db = household();
    const client = audible(['search-unmarked']);
    const search = vi.fn((q: string) => client.search(q));
    const similar = vi.fn(async (_asin: string) => []);
    const source = bookSource({ db, audible: { search, similar }, now: () => NOW });
    await source.similar(book);
    await source.similar(book);
    expect(search.mock.calls).toEqual([['You Just Need to Lose Weight Aubrey Gordon']]);
    expect(similar.mock.calls).toEqual([['B0BFJTMJ71'], ['B0BFJTMJ71']]);
    expect(foundAsin(db, mediaRefKey(book))).toBe('B0BFJTMJ71');
  });

  it('[M4.providers/b] a book Audible does not have is not asked about again', async () => {
    const db = household();
    const search = vi.fn(async () => []);
    const source = bookSource({
      db,
      audible: { search, similar: () => Promise.reject(new Error('asked')) },
      now: () => NOW,
    });
    expect(await source.similar(book)).toEqual([]);
    expect(await source.similar(book)).toEqual([]);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('[M4.providers] Apple’s list for a show is looked up on iTunes', async () => {
    const found = await podcasts(household()).similar(show1);
    expect(found.map(({ source, item }) => [source, (item as { title: string }).title])).toEqual([
      ['applepodcasts', 'If Books Could Kill'],
      ['applepodcasts', expect.any(String)],
    ]);
  });

  it('[M4.providers/c] serving Browse asks no service', async () => {
    const { sent, shelves } = await browsing();
    const before = sent.length;
    expect((await shelves()).length).toBeGreaterThan(0);
    expect(sent.slice(before)).toEqual([]);
  });
});

/** kara's Audiobookshelf, which says these were listened to. */
const listener = (rows: Parameters<typeof karaMe>[0]) =>
  new AbsClient({ baseUrl, token: 'kara', fetch: replayFetch([karaMe(rows)]) });
const DAY = 24 * 60 * 60_000;

describe('[M4.browse] the job', () => {
  async function job(similar: BrowseSource['similar']) {
    const db = household();
    const { users } = await listsServer(db);
    const clock = { now: NOW };
    const abs = listener([{ libraryItemId: unmarked.id, episodeId: null, lastUpdate: NOW - DAY }]);
    const run = () =>
      runBrowse({
        db,
        sources: { books: { gapMs: 0, similar } },
        clients: () => ({ abs, jellyfin: null }),
        now: () => clock.now,
        sleep: async () => undefined,
        log,
      });
    return { db, clock, run, users };
  }

  it('[M4.browse] asks about a seed once a week, whoever listened to it', async () => {
    const similar = vi.fn(async () => [{ source: 'audible', id: 'B0', item: {} }]);
    const { db, clock, run, users } = await job(similar);
    await run();
    await run();
    expect(similar.mock.calls).toEqual([[book]]);
    for (const id of Object.values(users)) {
      expect(seedsOf(db, id, 'books')).toEqual([
        { seed: mediaRefKey(book), title: 'You Just Need to Lose Weight', heard: true },
      ]);
    }
    clock.now += ASK_AGAIN_MS;
    await run();
    expect(similar).toHaveBeenCalledTimes(2);
  });

  it('[M4.browse] a service that fails leaves the pool as it was', async () => {
    const found = [{ source: 'audible', id: 'B0', item: {} }];
    const similar = vi.fn(async () => found);
    const { db, clock, run } = await job(similar);
    await run();
    clock.now += ASK_AGAIN_MS;
    similar.mockRejectedValueOnce(new Error('down'));
    await run();
    expect(similar).toHaveBeenCalledTimes(2);
    expect(candidatesOf(db, 'books', mediaRefKey(book))).toEqual(found);
  });
});

describe('[M4.browse] the seeds', () => {
  const nothing = { heard: [], tracks: [], plays: [], airwyrm: [], imported: [] };

  it('[M4.browse] the latest listened to comes first, an episode as its show', () => {
    const heard = [
      { id: unmarked.id, updatedAt: NOW - 90 * DAY },
      { id: listenedBook.id, updatedAt: NOW - DAY },
      { id: one.id, updatedAt: NOW },
      { id: two.id, updatedAt: NOW },
    ];
    const seeds = seedsFrom(household(), { ...nothing, heard }, NOW);
    expect(seeds.books.map(({ seed }) => seed)).toEqual([bookRef, book].map(mediaRefKey));
    expect(seeds.podcasts.map(({ seed }) => seed)).toEqual([mediaRefKey(show1)]);
  });

  it('[M4.browse] a listener with no music played starts from the household’s albums', () => {
    const db = household();
    const row = (id: string, kind: 'album' | 'track', parentId: string | null): IndexRow => ({
      source: 'jellyfin',
      id,
      kind,
      parentId,
      libraryId: 'music',
      title: `${kind} ${id}`,
      creators: [{ name: 'One Artist', role: 'artist' }],
      series: [],
      genres: [],
      position: kind === 'track' ? 1 : null,
      disc: null,
      duration: 60,
      year: 2000,
      publishedAt: null,
      upstreamVersion: null,
      ids: {},
      episodeOrder: null,
      hasArt: false,
      hasLyrics: false,
    });
    for (const n of ['1', '2']) {
      const top = row(`a${n}`, 'album', null);
      const children = [row(`t${n}`, 'track', `a${n}`)];
      applyTree(db, { top, children }, 1, emptyCounts());
    }
    expect(seedsFrom(db, nothing, NOW).music).toEqual([
      { seed: 'jellyfin:t1', title: 'album a1', heard: false },
    ]);
    const tracks = [{ id: 't2', albumId: 'a2', plays: 3, playedAt: NOW }];
    expect(seedsFrom(db, { ...nothing, tracks }, NOW).music).toEqual([
      { seed: 'jellyfin:t2', title: 'track t2', heard: true },
    ]);
  });
});

describe('[M4.reco] what was played elsewhere', () => {
  const play = (title: string, artist: string, daysAgo: number, more = {}) => ({
    trackId: title,
    title,
    artist,
    at: NOW - daysAgo * DAY,
    playedMs: 200_000,
    skipped: false,
    ...more,
  });

  it('[M4.reco/a] its latest songs are seeds, a skip counting half and years ago nearly nothing', async () => {
    const db = household();
    const { users } = await listsServer(db);
    const user = Object.values(users)[0]!;
    const long = Array.from({ length: 40 }, (_, n) => play('Old Love', 'Then', 900 + n));
    importPlays(db, { userId: user, source: 'spotify', label: 'x', at: NOW }, [
      ...long,
      play('Now', 'Today', 1),
      play('Now', 'Today', 2),
      play('Skipped', 'Half', 1, { skipped: true }),
      play('Whole', 'Full', 1),
      play('Touched', 'Barely', 1, { playedMs: 4_000 }),
      play('Nowhere', 'Unfound', 1),
    ]);
    const names: string[] = [];
    const songNamed = async (title: string, artist: string): Promise<MediaRef | null> => {
      names.push(title);
      if (title === 'Nowhere') return null;
      const id = title.padEnd(11, '0');
      const song = { id, title, artists: [artist], album: null, duration: 200, artUrl: null };
      rememberTracks(db, [song], NOW);
      return { source: 'ytmusic', id };
    };
    const run = () =>
      runBrowse({
        db,
        sources: {},
        songNamed,
        clients: () => ({ abs: null, jellyfin: null }),
        now: () => NOW,
        sleep: async () => undefined,
        log,
      });
    await run();
    expect(seedsOf(db, user, 'music').map(({ title }) => title)).toEqual([
      'Now',
      'Whole',
      'Skipped',
    ]);
    // The old one is no seed, but it is in the list of what was played most.
    expect(names.sort()).toEqual(['Now', 'Nowhere', 'Old Love', 'Skipped', 'Whole']);
    await run();
    expect(names).toHaveLength(5);
  });

  it('[M4.reco] what is played here keeps half the places, however much was played elsewhere', () => {
    const db = household();
    const add = (id: string) => {
      const known = { id, title: id, artists: [`by ${id}`], album: null, duration: 200 };
      rememberTracks(db, [{ ...known, artUrl: null }], NOW);
      return { source: 'ytmusic', id } as const;
    };
    const ten = Array.from({ length: 10 }, (_, n) => n);
    const plays = ten.map((n) => ({ ref: add(`here${n}`), queue: 'music', playedAt: NOW }));
    const imported = ten.map((n) => ({ ref: add(`away${n}`), weight: 50 + n }));
    const listened = { heard: [], tracks: [], plays: plays as never, airwyrm: [], imported };
    const seeds = seedsFrom(db, listened, NOW).music.map(({ title }) => title);
    expect(seeds.filter((title) => title.startsWith('here'))).toHaveLength(6);
    expect(seeds.slice(6)).toEqual(['away9', 'away8', 'away7', 'away6', 'away5', 'away4']);
  });
});

describe('[M4.reco] what was played most', () => {
  const lasting = { playedMs: 200_000, skipped: false };
  const plays = (title: string, album: string | null, count: number, daysAgo = 1, more = {}) =>
    Array.from({ length: count }, (_, n) => ({
      trackId: `${title}-${album}-${daysAgo}-${n}`,
      title,
      artist: 'Someone',
      album,
      at: NOW - daysAgo * DAY + n,
      ...lasting,
      ...more,
    }));
  const played = async () => {
    const db = household();
    const { users } = await listsServer(db);
    const userId = Object.values(users)[0]!;
    const from = { userId, source: 'spotify', label: 'x', at: NOW } as const;
    importPlays(db, from, [
      ...plays('First', 'Record', 3),
      ...plays('First - 2011 Remaster', 'Record (Remastered)', 2),
      ...plays('Second', 'Record', 3, 1, { skipped: true }),
      ...plays('Hardly', 'Record', 9, 1, { playedMs: 10_000 }),
      ...plays('Alone', 'Alone', 4),
      ...plays('Long ago', 'Older', 20, 400),
      ...plays('Longer ago', 'Older', 1, 400),
    ]);
    return { db, userId };
  };

  it('counts a song once across its editions, a skip as half, and one hardly heard as nothing', async () => {
    const { db, userId } = await played();
    const { songs, albums } = topPlayed(db, userId, 'halfYear', NOW);
    expect(songs.map(({ title, plays: n }) => [title, n])).toEqual([
      ['First', 5],
      ['Alone', 4],
      ['Second', 2],
    ]);
    // Two of its songs were played, and only one of the other's.
    expect(albums).toEqual([
      { ref: null, title: 'Record', artist: 'Someone', art: null, plays: 7 },
    ]);
    const all = topPlayed(db, userId, 'all', NOW);
    expect(all.songs[0]).toMatchObject({ title: 'Long ago', plays: 20, ref: null });
    expect(all.albums.map(({ title }) => title)).toEqual(['Older', 'Record']);
  });

  it('gives a song that streams its ref and cover, and its album that cover too', async () => {
    const { db, userId } = await played();
    const found = { id: 'first000000', title: 'First', artists: ['Someone'], album: 'Record' };
    rememberTracks(db, [{ ...found, duration: 9, artUrl: 'https://lh3.example/x' }], NOW);
    rememberSong(db, 'first\nsomeone', { source: 'ytmusic', id: 'first000000' }, NOW);
    const { songs, albums } = topPlayed(db, userId, 'halfYear', NOW);
    const art = '/api/media/ytmusic:first000000/art';
    expect(songs[0]).toMatchObject({ ref: { id: 'first000000' }, duration: 9, art });
    expect(albums[0]).toMatchObject({ ref: null, art });
  });

  it('counts an album once, whoever sings its songs, and never two of one title', async () => {
    const { db, userId } = await played();
    const by = (artist: string, title: string, album: string, at: number) => ({
      ...{ trackId: `${title}-${at}`, title, artist, album, at: NOW - DAY + at * 60_000 },
      ...lasting,
    });
    importPlays(db, { userId, source: 'spotify', label: 'z', at: NOW }, [
      // Played through: each song follows another's.
      by('Lead', 'One', 'Musical', 100),
      by('Second Lead', 'Two', 'Musical', 103),
      by('Third Lead', 'Three', 'Musical', 106),
      // Two bands' own, which once came one after the other.
      by('A Band', 'Hit', 'Greatest Hits', 200),
      by('A Band', 'Other Hit', 'Greatest Hits', 203),
      by('B Band', 'Tune', 'Greatest Hits', 206),
      by('B Band', 'Other Tune', 'Greatest Hits', 300),
      // Two more of that title, which once did too.
      by('C Band', 'Air', 'Greatest Hits', 400),
      by('D Band', 'Song', 'Greatest Hits', 403),
      by('D Band', 'Other Song', 'Greatest Hits', 500),
      by('D Band', 'Last Song', 'Greatest Hits', 600),
      by('C Band', 'Other Air', 'Greatest Hits', 700),
      by('C Band', 'Last Air', 'Greatest Hits', 800),
      // Twice among many plays apart.
      by('E Band', 'Ode', 'Live', 900),
      by('F Band', 'Psalm', 'Live', 903),
      ...Array.from({ length: 9 }, (_, i) => by('E Band', `Ode ${i}`, 'Live', 1000 + i)),
      by('F Band', 'Other Psalm', 'Live', 1009),
    ]);
    const { albums } = topPlayed(db, userId, 'halfYear', NOW);
    expect(albums.map(({ title, artist, plays: n }) => [title, artist, n]).sort()).toEqual([
      ['Greatest Hits', 'A Band', 2],
      ['Greatest Hits', 'B Band', 2],
      ['Greatest Hits', 'C Band', 3],
      ['Greatest Hits', 'D Band', 3],
      ['Live', 'E Band', 10],
      ['Live', 'F Band', 2],
      ['Musical', 'Various Artists', 3],
      ['Record', 'Someone', 7],
    ]);
  });

  it('shows an album the cover of any song known to be on it, whatever song was found', async () => {
    const { db, userId } = await played();
    const other = { id: 'other000000', title: 'Unplayed', artists: ['Someone'], duration: 9 };
    const artUrl = 'https://lh3.example/x';
    rememberTracks(db, [{ ...other, album: 'Record (Deluxe)', artUrl }], NOW);
    rememberTracks(db, [{ ...other, id: 'x', artists: ['Else'], album: 'Alone', artUrl }], NOW);
    const { albums } = topPlayed(db, userId, 'halfYear', NOW);
    expect(albums[0]).toMatchObject({ title: 'Record', art: '/api/media/ytmusic:other000000/art' });
  });

  it('gives plays held without an album the one their export names, once', async () => {
    const { db, userId } = await played();
    const bare = plays('Bare', null, 2);
    importPlays(db, { userId, source: 'spotify', label: 'y', at: NOW }, bare);
    const named = bare.map((play) => ({ ...play, album: 'Named' }));
    expect(fillAlbums(db, userId, 'spotify', named)).toBe(2);
    expect(fillAlbums(db, userId, 'spotify', named)).toBe(0);
  });
});

describe('[M4.browse] albums by the artists played', () => {
  const group = (id: string, title: string, year: string, more = {}) => ({
    id,
    title,
    primaryType: 'Album',
    secondaryTypes: [] as string[],
    firstReleaseDate: year,
    artistCredit: [{ name: 'Someone', joinPhrase: '', artistId: 'one', artistName: 'Someone' }],
    score: 100,
    disambiguation: null,
    ...more,
  });

  it('are the artist’s own studio albums, the newest first', async () => {
    const other = [{ name: 'Someone', joinPhrase: '', artistId: 'two', artistName: 'Someone' }];
    const releaseGroups = [
      group('a', 'Old', '1999'),
      group('b', 'New', '2020'),
      group('c', 'Live', '2021', { secondaryTypes: ['Live'] }),
      group('d', 'Of another by that name', '2022', { artistCredit: other }),
      group('e', 'By two', '2023', { artistCredit: [...other, ...other] }),
    ];
    const asked = { albumsBy: () => Promise.resolve({ count: 5, releaseGroups }) };
    expect((await albumsBy(asked, 'Someone')).map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('are on a shelf to request, without those a song was played from', async () => {
    const { db, kara } = await browsing();
    const id = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
    const heard = { id: 'heard000000', title: 'Heard', artists: ['Someone'], album: null };
    rememberTracks(db, [{ ...heard, duration: 9, artUrl: null }], NOW);
    const seed = mediaRefKey({ source: 'ytmusic', id: heard.id });
    replaceSeeds(db, kara, 'music', [{ seed, title: heard.title, heard: true }]);
    const [artist] = albumArtists(db, kara);
    const by = [{ name: artist!, joinPhrase: '', artistId: 'one', artistName: artist! }];
    const items = ['Known', 'Unknown'].map((title, n) =>
      group(id(n + 1), title, '2000', { artistCredit: by }),
    );
    const found = items.map((item) => ({ source: 'musicbrainz', id: item.id, item }));
    writeCandidates(db, 'albums', artist!, found, NOW);
    const known = { trackId: 't', title: 'x', artist: artist!, album: 'Known', at: NOW };
    importPlays(db, { userId: kara, source: 'spotify', label: 'x', at: NOW }, [
      { ...known, playedMs: 1, skipped: false },
    ]);
    const shelf = composeBrowse(db, kara, NOW).shelves.find((one) => one.id === 'albums')!;
    expect(shelf.albums).toMatchObject([
      { title: 'Unknown', artist, status: null, because: { title: artist, heard: true } },
    ]);
  });
});

describe('songs played in Airwyrm', () => {
  it('count once, by how much was heard, whatever else counted them', async () => {
    const db = household();
    const server = await listsServer(db);
    const add = (id: string) => {
      const known = { id, title: id, artists: [`by ${id}`], album: null, duration: 200 };
      rememberTracks(db, [{ ...known, artUrl: null }], NOW);
      return { source: 'ytmusic', id } as const;
    };
    const [whole, left, sampled] = [add('whole-song0'), add('left-early0'), add('sampled-one')];
    const told = (ref: MediaRef, listened: number, planned = true) => ({
      ref,
      at: NOW - 1000,
      listened,
      position: listened,
      planned,
    });
    const plays = [
      told(whole, 200),
      told(left, 60),
      told(sampled, 4),
      told({ source: 'ytmusic', id: 'not-known-0' }, 200),
    ];
    for (let times = 0; times < 2; times++) {
      const answer = await server.call('POST', '/plays', { plays });
      expect(answer.status).toBe(200);
    }
    const airwyrm = importedPlays(db, server.users.kara!, 0);
    expect(airwyrm.filter(({ skipped }) => !skipped).map(({ title }) => title)).toEqual([
      'whole-song0',
    ]);

    const played = [sampled, left, left, whole].map((ref) => ({
      ref,
      queue: 'music',
      playedAt: NOW,
    }));
    const listened = { heard: [], tracks: [], plays: played as never, airwyrm, imported: [] };
    // One play of `left-early0` was made elsewhere, as the session counted two; `sampled-one` was hardly heard.
    const seeds = seedsFrom(db, listened, NOW).music.map(({ title }) => title);
    expect(seeds).toEqual(['left-early0', 'whole-song0']);

    const [held] = listPlayImports(db);
    expect(held).toMatchObject({ source: 'airwyrm', plays: 3 });
    expect(removePlayImport(db, held!.id)).toBe(true);
    expect(importedPlays(db, server.users.kara!, 0)).toEqual([]);
  });
});

describe('[M4.browse] the shelves', () => {
  it('[M4.reco/a] a song played elsewhere is not recommended, whatever id it had there', async () => {
    const { db, kara, shelves } = await browsing();
    const songs = async () => (await shelves()).flatMap((shelf) => shelf.songs);
    const [first] = await songs();
    const { title, artists } = first!;
    const known = { trackId: 'elsewhere', title: title.toUpperCase(), artist: artists[0]! };
    const from = { userId: kara, source: 'spotify', label: 'x', at: NOW } as const;
    importPlays(db, from, [{ ...known, at: NOW, playedMs: 200_000, skipped: false }]);
    expect((await songs()).map(({ ref }) => ref.id)).not.toContain(first!.ref.id);
  });

  it('[M4.browse/c] songs play at once; books and shows are to request', async () => {
    const all = await (await browsing()).shelves();
    const songs = all.flatMap((s) => s.songs);
    const requested = all.flatMap((s) => [...s.books, ...s.shows]);
    expect(songs.length).toBeGreaterThan(0);
    expect(requested.length).toBeGreaterThan(0);
    expect(songs.every((s) => s.availability.kind === 'streamable')).toBe(true);
    expect(requested.every((r) => r.status === null && r.ref.target.title === r.title)).toBe(true);
    expect(BrowseSong.parse(songs[0]).because).toEqual({ title: 'A song', heard: true });
  });

  it('[M4.browse] nothing is on two shelves, and a shelf has one of each artist', async () => {
    const all = await (await browsing()).shelves();
    const keys = all.flatMap((s) => [
      ...s.songs.map((c) => c.ref.id),
      ...[...s.books, ...s.shows].map((c) => JSON.stringify(c.ref)),
    ]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const { songs } of all) {
      const artists = songs.map((c) => c.artists[0]);
      expect(new Set(artists).size).toBe(artists.length);
    }
  });

  it('[M4.browse] a surprise shelf holds one of each kind, and each card says why', async () => {
    const all = await (await browsing()).shelves();
    const lucky = all.find(({ id }) => id === 'lucky')!;
    expect([lucky.songs, lucky.books, lucky.shows].map((cards) => cards.length)).toEqual([1, 1, 1]);
    expect(lucky.books[0]?.because.title).toBe('You Just Need to Lose Weight');
    const because = all.filter(({ id }) => id === 'because');
    expect(because.length).toBeGreaterThan(0);
    expect(because.every((shelf) => shelf.because !== null)).toBe(true);
  });

  it('features books that have a blurb and a cover, on no shelf besides', async () => {
    const { ok, call } = await browsing();
    const { features, shelves } = ok(await call('GET', '/feed/shelves'), Browse);
    expect(features.length).toBeGreaterThan(0);
    expect(features.every((f) => f.description !== '' && f.art !== null)).toBe(true);
    expect(features[0]!.released).toMatch(/^\d{4}-\d\d-\d\d$/);
    const titles = shelves.flatMap(({ books }) => books.map(({ title }) => title));
    expect(features.some(({ title }) => titles.includes(title))).toBe(false);
  });

  it('[M4.browse] another day starts from other cards', async () => {
    const { db, kara } = await browsing();
    const today = composeBrowse(db, kara, NOW);
    expect(composeBrowse(db, kara, NOW)).toEqual(today);
    expect(composeBrowse(db, kara, NOW + DAY)).not.toEqual(today);
  });

  it('[M4.browse] someone with no seeds has no shelves', async () => {
    const { ok, call } = await browsing();
    expect(ok(await call('GET', '/feed/shelves', undefined, 'otto'), Browse).shelves).toEqual([]);
  });
});
