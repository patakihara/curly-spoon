/**
 * [M4.reco] Finding songs played elsewhere: MusicBrainz's links on its recordings, else YouTube Music's
 * search, with who is away asked later and a refusal obeyed.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdapterError } from '../adapters/http/fetch.js';
import { recordingSchema } from '../adapters/http/recording.js';
import { replayFetch } from '../adapters/http/replay.js';
import { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import type { LinkedRecording } from '../adapters/musicbrainz/schemas.js';
import type { SpotifyTrack } from '../adapters/spotify/schemas.js';
import { SONG_LINKS } from '../adapters/record-musicbrainz.js';
import { type YtSong, YtMusicClient } from '../adapters/ytmusic/client.js';
import { StepUnavailable } from '../requests/steps.js';
import { type Db, openDatabase } from '../store/connection.js';
import { importPlays, rememberSong, songFound, songKey } from '../store/importedPlays.js';
import { rememberTracks } from '../store/streamedTracks.js';
import { upsertUser } from '../store/users.js';
import { MOST_AGAIN, SongFinder, type SongFinderDeps, videosOf, YOUTUBE_REST_MS } from './find.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), '..', 'adapters');
const recorded = (upstream: string, call: string) =>
  recordingSchema.parse(
    JSON.parse(readFileSync(join(adapters, upstream, 'recordings', `${call}.json`), 'utf8')),
  );

const TITLE = 'Never Gonna Give You Up';
const ARTIST = 'Rick Astley';
const MUSIC = 'Om61naQC8is';
const VIDEO = 'dQw4w9WgXcQ';
const song = { song: songKey(TITLE, ARTIST), title: TITLE, artist: ARTIST };
const track: SpotifyTrack = {
  title: TITLE,
  artists: [ARTIST],
  album: 'Whenever You Need Somebody',
  durationMs: 213_000,
  isrc: SONG_LINKS.isrc,
};
const row = (id: string, more: Partial<YtSong> = {}): YtSong => ({
  id,
  title: TITLE,
  artists: [ARTIST],
  album: 'Whenever You Need Somebody',
  duration: 213,
  artUrl: null,
  type: 'ATV',
  ...more,
});
const refused = () => new AdapterError('status', 'POST /youtubei/v1/search', 'answered 403', 403);

let db: Db;
let now: number;
let userId: string;
beforeEach(() => {
  db = openDatabase(':memory:');
  now = 1_800_000_000_000;
  userId = upsertUser(db, { username: 'kara', role: 'member' }).id;
});

function played(
  source: 'spotify' | 'youtube',
  ids: string[],
  name = { title: TITLE, artist: ARTIST },
) {
  importPlays(
    db,
    { userId, source, label: `${source}-${ids.join()}-${name.title}`, at: now },
    ids.map((trackId, n) => ({ trackId, ...name, at: n + 1, playedMs: 200_000, skipped: false })),
  );
}

type Mb = NonNullable<SongFinderDeps['musicBrainz']>;
const linked = (id: string, links: string[], length: number | null = 213_000): LinkedRecording => ({
  id,
  title: TITLE,
  length,
  links,
});

/** A finder over `rows`, what YouTube Music has, with every ask it makes counted. */
function finder(options: {
  rows?: YtSong[];
  search?: (q: string) => YtSong[];
  mb?: Partial<Mb> | null;
  spotify?: SongFinderDeps['spotify'];
}) {
  const has = options.rows ?? [];
  const youtube = {
    available: () => true,
    song: vi.fn(async (id: string) => {
      const found = has.find((one) => one.id === id) ?? null;
      if (found !== null) rememberTracks(db, [found], now);
      return found;
    }),
    search: vi.fn(async (q: string) => options.search?.(q) ?? []),
  };
  const mb = {
    recordingsOfIsrc: vi.fn(async () => [] as LinkedRecording[]),
    recordingsLinkedTo: vi.fn(async () => [] as string[]),
    recording: vi.fn(async () => null as LinkedRecording | null),
    searchRecordings: vi.fn(async () => ({ count: 0, recordings: [] })),
    ...options.mb,
  } as unknown as { [K in keyof Mb]: ReturnType<typeof vi.fn> };
  const songs = new SongFinder({
    db,
    now: () => now,
    log: { error: () => undefined },
    youtube,
    spotify: options.spotify ?? (async () => track),
    musicBrainz: options.mb === null ? null : (mb as unknown as Mb),
  });
  return { songs, youtube, mb };
}
const how = () => songFound(db, song.song, now);

describe('[M4.reco] MusicBrainz’s links, on its recordings', () => {
  const client = (calls: string[]) =>
    new MusicBrainzClient({
      baseUrl: 'http://upstream.invalid',
      fetch: replayFetch(calls.map((call) => recorded('musicbrainz', call))),
      userAgent: 'test',
      clock: { now: () => 0, sleep: async () => undefined },
    });

  it('[M4.reco] an ISRC gives its recordings with their links in one ask', async () => {
    const found = await client(['isrc-never-gonna']).recordingsOfIsrc(SONG_LINKS.isrc);
    const one = found.find(({ id }) => id === SONG_LINKS.recording)!;
    expect(one.length).toBe(212_946);
    expect(videosOf(one.links)).toEqual([MUSIC, VIDEO]);
    expect(await client(['isrc-none']).recordingsOfIsrc(SONG_LINKS.none)).toEqual([]);
  });

  it('[M4.reco] a Spotify address gives the recording, and the recording its links', async () => {
    const mb = client(['url-never-gonna', 'recording-never-gonna']);
    expect(await mb.recordingsLinkedTo(SONG_LINKS.spotify)).toContain(SONG_LINKS.recording);
    expect(videosOf((await mb.recording(SONG_LINKS.recording))!.links)[0]).toBe(MUSIC);
  });

  it('[M4.reco] a song is found by its ISRC alone, with no search', async () => {
    played('spotify', ['sp1']);
    const mb = client(['isrc-never-gonna']);
    const { songs, youtube } = finder({
      rows: [row(MUSIC), row(VIDEO, { type: 'OMV' })],
      mb: { recordingsOfIsrc: (isrc) => mb.recordingsOfIsrc(isrc) },
    });
    expect(await songs.find(song)).toEqual({ source: 'ytmusic', id: MUSIC });
    expect(how()).toMatchObject({
      by: 'isrc',
      recording: SONG_LINKS.recording,
      type: 'ATV',
      exact: true,
      settled: true,
    });
    expect(youtube.search).not.toHaveBeenCalled();
  });
});

describe('[M4.reco] a video’s address', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${VIDEO}`, [VIDEO]],
    [`https://youtu.be/${VIDEO}`, [VIDEO]],
    [`https://music.youtube.com/watch?list=x&v=${VIDEO}`, [VIDEO]],
    ['https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw', []],
    [`https://example.net/watch?v=${VIDEO}`, []],
  ])('[M4.reco] %s names %j', (link, ids) => expect(videosOf([link])).toEqual(ids));
});

describe('[M4.reco] a linked video is only taken when it is the song', () => {
  const link = (id: string) => `https://www.youtube.com/watch?v=${id}`;

  it('[M4.reco] a video with a long intro, or an upload, is passed over for the search', async () => {
    played('spotify', ['sp1']);
    const { songs, youtube } = finder({
      rows: [row(VIDEO, { duration: 260, type: 'OMV' })],
      mb: { recordingsOfIsrc: async () => [linked('rec', [link(VIDEO), link('uploaded000')])] },
      search: () => {
        rememberTracks(db, [row('searched000')], now);
        return [row('searched000')];
      },
    });
    expect(await songs.find(song)).toEqual({ source: 'ytmusic', id: 'searched000' });
    expect(youtube.song).toHaveBeenCalledTimes(2);
    // The recording is known, and the song exact: a link worth giving back.
    expect(how()).toMatchObject({
      by: 'search',
      recording: 'rec',
      type: 'ATV',
      exact: true,
      settled: true,
    });
  });

  it('[M4.reco] another mix under the same ISRC is not asked about', async () => {
    played('spotify', ['sp1']);
    const { songs, youtube } = finder({
      rows: [row(VIDEO, { duration: 179 })],
      mb: { recordingsOfIsrc: async () => [linked('mix', [link(VIDEO)], 179_000)] },
    });
    expect(await songs.find(song)).toBeNull();
    expect(youtube.song).not.toHaveBeenCalled();
    expect(how()).toMatchObject({ by: 'none', recording: null });
  });

  it('[M4.reco] a remaster of another length is taken, and is not exact', async () => {
    played('spotify', ['sp1']);
    const { songs } = finder({
      search: () => {
        rememberTracks(db, [row('remaster000', { duration: 222 })], now);
        return [row('remaster000', { duration: 222 })];
      },
    });
    expect(await songs.find(song)).toEqual({ source: 'ytmusic', id: 'remaster000' });
    expect(how()).toMatchObject({ by: 'search', exact: false });
  });

  it('[M4.reco] by its Spotify address when the ISRC has no link, the id played most', async () => {
    played('spotify', ['sp1', 'sp2', 'sp2']);
    const spotify = vi.fn(async () => ({ ...track, isrc: null }));
    const { songs, mb } = finder({
      rows: [row(VIDEO, { type: 'OMV' })],
      spotify,
      mb: {
        recordingsLinkedTo: vi.fn(async () => ['rec']),
        recording: async () => linked('rec', [link(VIDEO)]),
      },
    });
    expect(await songs.find(song)).toEqual({ source: 'ytmusic', id: VIDEO });
    expect(spotify).toHaveBeenCalledWith('sp2');
    expect(mb.recordingsLinkedTo).toHaveBeenCalledWith('https://open.spotify.com/track/sp2');
    expect(how()).toMatchObject({ by: 'spotifyLink', recording: 'rec', type: 'OMV', exact: true });
  });
});

describe('[M4.reco] a song played at YouTube', () => {
  it('[M4.reco] is the video it was, with nothing else asked', async () => {
    played('youtube', [VIDEO]);
    const { songs, youtube, mb } = finder({ rows: [row(VIDEO)] });
    expect(await songs.find(song)).toEqual({ source: 'ytmusic', id: VIDEO });
    expect(how()).toMatchObject({ by: 'ownId', exact: true, settled: true });
    expect(youtube.search).not.toHaveBeenCalled();
    expect(mb.recordingsOfIsrc).not.toHaveBeenCalled();
  });

  it('[M4.reco] an upload is looked for by its name', async () => {
    played('youtube', ['uploaded000']);
    const { songs, youtube } = finder({
      search: () => {
        rememberTracks(db, [row(MUSIC)], now);
        return [row(MUSIC)];
      },
    });
    expect(await songs.find(song)).toEqual({ source: 'ytmusic', id: MUSIC });
    expect(youtube.search).toHaveBeenCalledTimes(1);
    expect(how()).toMatchObject({ by: 'search', exact: false });
  });

  it('[M4.reco] the client gives an official song by its id, on the recorded radio', async () => {
    const client = () =>
      new YtMusicClient({
        baseUrl: 'http://upstream.invalid',
        fetch: replayFetch([recorded('ytmusic', 'next-radio')]),
        now: () => now,
      });
    const own = await client().songOf('lYBUbBu4W08');
    expect(own?.id).toBe('lYBUbBu4W08');
    expect(own?.duration).toBeGreaterThan(0);
    expect((await client().radio('lYBUbBu4W08')).map(({ id }) => id)).not.toContain(own?.id);
  });
});

describe('[M4.reco] who is away', () => {
  const busy = async () => {
    throw new StepUnavailable('musicbrainz: busy 3 times');
  };
  const searched = () => {
    rememberTracks(db, [row(MUSIC)], now);
    return [row(MUSIC)];
  };

  it('[M4.reco] MusicBrainz busy is not nothing: the search answers, and it is asked again later', async () => {
    played('spotify', ['sp1']);
    const { songs } = finder({ search: searched, mb: { recordingsOfIsrc: busy } });
    await songs.find(song);
    expect(how()).toMatchObject({ by: 'search', unasked: 'musicbrainz', settled: false });

    const later = finder({
      rows: [row(VIDEO)],
      mb: {
        recordingsOfIsrc: async () => [linked('rec', [`https://www.youtube.com/watch?v=${VIDEO}`])],
      },
    });
    await later.songs.improve([song]);
    expect(how()).toMatchObject({ ref: { id: VIDEO }, by: 'isrc', settled: true });
    expect(later.youtube.search).not.toHaveBeenCalled();
  });

  it('[M4.reco] once it answers with no link, the song found stays, its recording added', async () => {
    played('spotify', ['sp1']);
    await finder({ search: searched, mb: { recordingsOfIsrc: busy } }).songs.find(song);
    const later = finder({ mb: { recordingsOfIsrc: async () => [linked('rec', [])] } });
    await later.songs.improve([song]);
    expect(how()).toMatchObject({
      ref: { id: MUSIC },
      by: 'search',
      recording: 'rec',
      exact: true,
      settled: true,
    });
    expect(later.youtube.search).not.toHaveBeenCalled();
  });

  it('[M4.reco] a refusal ends the run, writes nothing, and rests YouTube Music', async () => {
    played('spotify', ['sp1']);
    rememberSong(db, song.song, { source: 'ytmusic', id: 'bytitle0000' }, now);
    const { songs, youtube } = finder({
      search: () => {
        throw refused();
      },
    });
    await songs.improve([song]);
    expect(how()).toMatchObject({ ref: { id: 'bytitle0000' }, by: null, settled: false });
    expect(songs.ready()).toBe(false);
    songs.begin();
    expect(songs.ready()).toBe(false);
    await songs.improve([song]);
    expect(youtube.search).toHaveBeenCalledTimes(1);
    now += YOUTUBE_REST_MS;
    expect(songs.ready()).toBe(true);
  });

  it('[M4.reco] without Spotify a song found before is left as it is, and a new one gets a stopgap', async () => {
    played('spotify', ['sp1']);
    const away = async () => {
      throw new Error('spotify_unavailable');
    };
    await finder({ search: searched, spotify: away }).songs.find(song);
    expect(how()).toMatchObject({ ref: { id: MUSIC }, exact: false, unasked: 'spotify' });
    const again = finder({ search: searched, spotify: away });
    await again.songs.improve([song]);
    expect(again.youtube.search).not.toHaveBeenCalled();
    await finder({ search: searched }).songs.improve([song]);
    expect(how()).toMatchObject({ ref: { id: MUSIC }, exact: true, settled: true });
  });
});

describe('[M4.reco] songs found by their title before', () => {
  it('[M4.reco] songs MusicBrainz is busy for do not keep the others waiting', async () => {
    const titles = Array.from({ length: MOST_AGAIN + 1 }, (_, n) => `Song ${n}`);
    const all = titles.map((title) => ({ song: songKey(title, ARTIST), title, artist: ARTIST }));
    const found = { by: 'search', recording: null, type: null, exact: true } as const;
    for (const { song: key, title } of all) {
      played('spotify', ['sp1'], { title, artist: ARTIST });
      const ref = { source: 'ytmusic' as const, id: 'searched000' };
      rememberSong(db, key, ref, now, { ...found, unasked: 'musicbrainz' });
    }
    const spotify = vi.fn(async (_id: string) => track);
    const { songs } = finder({
      spotify,
      mb: {
        recordingsOfIsrc: async () => {
          throw new StepUnavailable('musicbrainz: busy 3 times');
        },
      },
    });
    const askedAt = () => all.map((one) => songFound(db, one.song, now)!.askedAt);
    const before = now;
    songs.begin();
    now += 1;
    await songs.improve(all);
    expect(askedAt().filter((at) => at === before)).toHaveLength(1);
    songs.begin();
    now += 1;
    await songs.improve(all);
    expect(askedAt()).not.toContain(before);
  });

  it('[M4.reco] are looked for again a few a run, each keeping its old answer till then', async () => {
    const names = Array.from({ length: MOST_AGAIN + 5 }, (_, n) => `Song ${n}`);
    const all = names.map((title) => ({ song: songKey(title, ARTIST), title, artist: ARTIST }));
    for (const { song: key, title } of all) {
      played('youtube', [VIDEO], { title, artist: ARTIST });
      rememberSong(db, key, { source: 'ytmusic', id: 'bytitle0000' }, now);
    }
    const { songs } = finder({ rows: [row(VIDEO)] });
    const settled = () => all.filter((one) => songFound(db, one.song, now)?.settled).length;
    songs.begin();
    for (const one of all)
      expect(await songs.find(one)).toEqual({ source: 'ytmusic', id: 'bytitle0000' });
    await songs.improve(all);
    expect(settled()).toBe(MOST_AGAIN);
    songs.begin();
    await songs.improve(all);
    expect(settled()).toBe(all.length);
  });
});
