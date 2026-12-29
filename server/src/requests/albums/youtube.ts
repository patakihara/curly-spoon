/**
 * An album taken from YouTube Music, the last resort when no torrent brings it: every song of its page
 * there, as the original Opus streams. It is one more release a search ends on (`youtubeRelease`), so a
 * torrent that fails gives way to it like to any other.
 *
 * Its download reads the songs one at a time through the stream cache into the start key's own folder,
 * `MEDIA_DIR/.auralis-albums/<key>/`: `<id>.<size>.part` while it grows, `<id>.webm` once whole. The
 * files are the progress, so a read lost to a restart or an outage goes on from the bytes there at the
 * next poll; a stream of another size than the part's is another encoding, and starts afresh. After a
 * read that broke off, polls go on saying so until more bytes are there, so an outage adds up to the
 * job's limit rather than passing for a download.
 * A song YouTube refuses fails the download, as an album is never brought with a song missing.
 */
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { YtAlbumPage } from '../../adapters/ytmusic/client.js';
import type { JobLog } from '../../jobs/schedule.js';
import { changingMusic } from '../../music/folders.js';
import { RangeRefused, type StreamAnswer } from '../../music/streamCache.js';
import type { TrackTags } from '../../music/tags.js';
import { titleKey } from '../../text/fold.js';
import { failedRead, sizeOf, type SongStream, stagedPath } from '../songs/download.js';
import { MATCH_LENGTH_MS } from '../songs/match.js';
import { keptIdOf } from '../songs/place.js';
import {
  type DownloadHandle,
  type DownloadSteps,
  type DownloadTarget,
  type PollOutcome,
  type Release,
  StepUnavailable,
} from '../steps.js';
import type { Edition } from './editions.js';

/** The folder beside Music where each album's files are staged, by key. */
export const ALBUM_STAGING = '.auralis-albums';

const Song = z
  .object({
    id: z.string().regex(/^[\w-]{1,64}$/),
    title: z.string(),
    artists: z.array(z.string()),
    /** Seconds. */
    duration: z.number(),
  })
  .strict();
export type YoutubeAlbumSong = z.infer<typeof Song>;

const YoutubeAlbum = z
  .object({
    youtubeAlbumId: z.string().regex(/^[\w-]{1,64}$/),
    title: z.string(),
    artist: z.string(),
    year: z.number().int().nullable(),
    songs: z.array(Song).min(1),
  })
  .strict();
export type YoutubeAlbum = z.infer<typeof YoutubeAlbum>;

/** The download's handle: the album, and the key its songs are staged under. */
export const YoutubeHandle = z.object({
  key: z.string().regex(/^[\w-]{1,64}$/),
  youtubeAlbum: YoutubeAlbum,
});

/** The handle with the paths its import noted before placing each. */
const Placing = YoutubeHandle.extend({ placing: z.array(z.string()).optional() });
export type YoutubeHandle = z.infer<typeof YoutubeHandle>;

/** The album's page on YouTube Music as a release; null for one with no songs, or not all that play. */
export function youtubeRelease(page: YtAlbumPage): Release | null {
  const { id, title, artist, year } = page.album;
  if (page.songs.length === 0 || page.missing > 0) return null;
  const youtubeAlbum: YoutubeAlbum = {
    youtubeAlbumId: id,
    title,
    artist: artist || (page.songs[0]!.artists[0] ?? title),
    year,
    songs: page.songs.map((song) => ({
      id: song.id,
      title: song.title,
      artists: song.artists,
      duration: song.duration,
    })),
  };
  return {
    id,
    title: `${youtubeAlbum.artist} - ${title}`,
    source: 'YouTube Music',
    size: null,
    details: { youtubeAlbum },
    lastResort: true,
  };
}

const isYoutube = (target: DownloadTarget): boolean =>
  'handle' in target
    ? target.handle['youtubeAlbum'] !== undefined
    : target.release.details['youtubeAlbum'] !== undefined;

/** The share of an edition's titles the page's songs must have. */
const TITLES_SAME = 0.7;

/**
 * The first edition the page's songs are: as many, in order, each of its track's title or within 4 s
 * of its length, and most of them of its title. Null when they are none.
 */
export function youtubeEdition(
  songs: readonly YoutubeAlbumSong[],
  editions: readonly Edition[],
): Edition | null {
  const isOne = ({ tracks }: Edition) => {
    if (tracks.length !== songs.length) return false;
    const same = tracks.map(({ title }, i) => titleKey(title) === titleKey(songs[i]!.title));
    const near = tracks.map(
      ({ length }, i) =>
        length !== null && Math.abs(length - songs[i]!.duration * 1000) <= MATCH_LENGTH_MS,
    );
    return (
      tracks.every((_, i) => same[i] || near[i]) &&
      same.filter(Boolean).length >= TITLES_SAME * tracks.length
    );
  };
  return editions.find(isOne) ?? null;
}

/** The songs' tags on YouTube Music's own names, for an album that is no edition MusicBrainz lists. */
export function youtubeTags(album: YoutubeAlbum, releaseGroupId: string | undefined): TrackTags[] {
  return album.songs.map((song, i) => ({
    title: song.title,
    artist: song.artists.join(', ') || album.artist,
    artists: song.artists.map((name) => ({ name })),
    album: album.title,
    albumArtist: album.artist,
    trackNumber: i + 1,
    trackTotal: album.songs.length,
    date: album.year === null ? null : String(album.year),
    releaseGroupId: releaseGroupId ?? null,
  }));
}

const PART = /^([\w-]+)\.(\d+)\.part$/;
/** The song a part is of, and its stream's size; null for any other file. */
const partOf = (name: string) => {
  const [, id, size] = PART.exec(name) ?? [];
  return id === undefined ? null : { id, size: Number(size) };
};

/** A read's failure as a poll answers it: an outage throws, a song refused fails the download. */
function failed(error: unknown): PollOutcome {
  if (error instanceof StepUnavailable) throw error;
  return failedRead(error);
}

/** One album's songs being read, in the background. */
interface Run {
  stop: AbortController;
  /** Of the song being read, how much is there. */
  part: number;
  ended: boolean;
  failure: unknown;
  over: Promise<void>;
}

export interface YoutubeDownloadDeps {
  stream: SongStream;
  mediaDir: string;
  log: JobLog;
}

export function youtubeDownload({ stream, mediaDir, log }: YoutubeDownloadDeps): DownloadSteps {
  const runs = new Map<string, Run>();
  /** The last failure of each album's reads, and the bytes there then. */
  const broken = new Map<string, { failure: unknown; bytes: number }>();
  const folderOf = (key: string) => join(mediaDir, ALBUM_STAGING, key);
  const bytesIn = async (folder: string): Promise<number> => {
    let bytes = 0;
    for (const name of await readdir(folder).catch(() => [])) {
      bytes += (await stat(join(folder, name)).catch(() => null))?.size ?? 0;
    }
    return bytes;
  };

  /** Reads one song from the bytes there on, and names it whole once it is. */
  async function stage(folder: string, id: string, run: Run): Promise<void> {
    const begun = (await readdir(folder)).find((name) => partOf(name)?.id === id);
    const known = begun === undefined ? null : partOf(begun)!.size;
    const from = begun === undefined ? 0 : (await stat(join(folder, begun))).size;
    const afresh = async () => {
      if (begun !== undefined) await rm(join(folder, begun), { force: true });
    };
    let part = begun === undefined ? '' : join(folder, begun);
    let answer: StreamAnswer | null = null;
    try {
      answer = await stream.open(id, `bytes=${from}-`, run.stop.signal);
    } catch (error) {
      if (!(error instanceof RangeRefused) || from === 0) throw error;
      if (error.size !== from || known !== from) {
        await afresh();
        throw new StepUnavailable('a staged song was not its stream’s size');
      }
    }
    if (answer !== null) {
      const size = sizeOf(answer);
      if (known !== null && known !== size) {
        await answer.body.cancel();
        await afresh();
        throw new StepUnavailable('a song’s stream changed');
      }
      part = join(folder, `${id}.${size}.part`);
      let have = from;
      const file = await open(part, 'a');
      try {
        for await (const chunk of answer.body) {
          if (run.stop.signal.aborted) return;
          await file.write(chunk);
          have += chunk.byteLength;
          run.part = have / size;
        }
      } finally {
        await file.close();
      }
      if (have !== size) {
        if (have > size) await rm(part, { force: true });
        throw new StepUnavailable('a song’s stream ended early');
      }
    }
    await rename(part, stagedPath(folder, id));
  }

  function read(key: string, { songs }: YoutubeAlbum): void {
    const run: Run = {
      stop: new AbortController(),
      part: 0,
      ended: false,
      failure: null,
      over: Promise.resolve(),
    };
    runs.set(key, run);
    run.over = (async () => {
      const folder = folderOf(key);
      await mkdir(folder, { recursive: true });
      for (const { id } of songs) {
        if (run.stop.signal.aborted) return;
        run.part = 0;
        if (!existsSync(stagedPath(folder, id))) await stage(folder, id, run);
      }
    })()
      .catch((error: unknown) => {
        run.failure = error;
        if (!run.stop.signal.aborted) {
          log.error({ reason: (error as Error).name }, 'an album from YouTube Music stopped');
        }
      })
      .finally(() => {
        run.ended = true;
      });
  }

  /** Takes away what an import that never arrived placed in Music, where it is still the album's. */
  async function unplace(handle: DownloadHandle): Promise<void> {
    const { placing = [], youtubeAlbum } = Placing.parse(handle);
    const ids = new Set(youtubeAlbum.songs.map(({ id }) => id));
    for (const relPath of placing) {
      const path = join(mediaDir, 'Music', relPath);
      const id = await keptIdOf(path);
      if (id !== null && ids.has(id)) await rm(path, { force: true });
    }
  }

  return {
    async start(_request, release, key) {
      const youtubeAlbum = YoutubeAlbum.parse(release.details['youtubeAlbum']);
      if (runs.get(key)?.ended !== false) read(key, youtubeAlbum);
      return { key, youtubeAlbum };
    },

    async poll(handle): Promise<PollOutcome> {
      const { key, youtubeAlbum } = YoutubeHandle.parse(handle);
      const { songs } = youtubeAlbum;
      const run = runs.get(key);
      const whole = songs.filter(({ id }) => existsSync(stagedPath(folderOf(key), id))).length;
      if (whole === songs.length) {
        runs.delete(key);
        broken.delete(key);
        return { kind: 'done' };
      }
      const bytes = await bytesIn(folderOf(key));
      if (run?.ended === true && run.failure !== null) {
        const before = broken.get(key)?.bytes ?? -1;
        broken.set(key, { failure: run.failure, bytes: Math.max(bytes, before) });
        runs.delete(key);
        return failed(run.failure);
      }
      if (run?.ended !== false) read(key, youtubeAlbum);
      const last = broken.get(key);
      if (last !== undefined && bytes <= last.bytes) return failed(last.failure);
      broken.delete(key);
      return { kind: 'downloading', progress: (whole + (run?.part ?? 0)) / songs.length };
    },

    async cancel(target) {
      const key = 'handle' in target ? YoutubeHandle.parse(target.handle).key : target.key;
      const run = runs.get(key);
      runs.delete(key);
      broken.delete(key);
      run?.stop.abort();
      await run?.over;
      await rm(folderOf(key), { recursive: true, force: true });
      if ('handle' in target) {
        const { handle } = target;
        await changingMusic(join(mediaDir, 'Music'), () => unplace(handle));
      }
    },
  };
}

/** An album's download: its torrents', or YouTube Music's for the release that comes from there. */
export function eitherDownload(torrent: DownloadSteps, youtube: DownloadSteps): DownloadSteps {
  const of = (target: DownloadTarget) => (isYoutube(target) ? youtube : torrent);
  return {
    start: (request, release, key) => of({ key, release }).start(request, release, key),
    poll: (handle) => of({ handle }).poll(handle),
    cancel: (target) => of(target).cancel(target),
  };
}
