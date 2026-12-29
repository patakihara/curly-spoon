/**
 * An album taken from YouTube Music, the last resort when no torrent brings it: every song of its page
 * there, as the original Opus streams. It is one more release a search ends on (`youtubeRelease`), so a
 * torrent that fails gives way to it like to any other.
 *
 * Its download stages the songs (`../staging.ts`) in the start key's own folder,
 * `MEDIA_DIR/.auralis-albums/<key>/`. A song YouTube refuses fails the download, as an album is never
 * brought with a song missing.
 */
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { YtAlbumPage } from '../../adapters/ytmusic/client.js';
import type { JobLog } from '../../jobs/schedule.js';
import { changingMusic } from '../../audioFiles/folders.js';
import type { TrackTags } from '../../audioFiles/tags.js';
import { titleKey } from '../../text/fold.js';
import { keptIdOf } from '../songs/place.js';
import { type SongStream, SongStaging } from '../staging.js';
import { type DownloadSteps, type DownloadTarget } from '../steps.js';
import type { Edition } from './editions.js';
import type { DownloadHandle, Release } from '../../store/requestMachine.js';
import { MATCH_LENGTH_MS } from '../../catalogues/spotify/match.js';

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

export interface YoutubeDownloadDeps {
  stream: SongStream;
  mediaDir: string;
  log: JobLog;
}

export function youtubeDownload({ stream, mediaDir, log }: YoutubeDownloadDeps): DownloadSteps {
  const staging = new SongStaging({ stream, log });
  const folderOf = (key: string) => join(mediaDir, ALBUM_STAGING, key);
  const staged = (key: string, { songs }: YoutubeAlbum) => ({
    folder: folderOf(key),
    ids: songs.map(({ id }) => id),
  });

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
      staging.start(staged(key, youtubeAlbum));
      return { key, youtubeAlbum };
    },

    async poll(handle) {
      const { key, youtubeAlbum } = YoutubeHandle.parse(handle);
      return staging.poll(staged(key, youtubeAlbum));
    },

    async cancel(target) {
      const { key, youtubeAlbum } =
        'handle' in target
          ? YoutubeHandle.parse(target.handle)
          : { ...target, youtubeAlbum: YoutubeAlbum.parse(target.release.details['youtubeAlbum']) };
      await staging.drop(staged(key, youtubeAlbum));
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
