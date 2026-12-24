/**
 * Browse's job: works out what each person listened to, then asks about the seeds not asked about in
 * a week, one at a time with each service's gap between, at most `MOST_ASKS` a run. A service that
 * fails keeps what the pool had, and one that fails three times running is left until the next run.
 */
import type { MediaRef } from '@auralis/schema';
import type { JellyfinClient, PlayedTrack } from '../adapters/jellyfin/client.js';
import type { SongFinder } from '../history/find.js';
import type { JobLog } from '../jobs/schedule.js';
import {
  askedAt,
  type BrowseMedium,
  type Candidate,
  replaceSeeds,
  type Seed,
  seedsOf,
  writeCandidates,
} from '../store/browse.js';
import type { Db } from '../store/connection.js';
import { importedPlays, importedSong } from '../store/importedPlays.js';
import { userPlays } from '../store/listening.js';
import { listUsers, type User } from '../store/users.js';
import type { Upstreams } from '../upstream/links.js';
import { absAccess } from '../upstream/reach.js';
import {
  albumArtists,
  type ElsewhereSong,
  heaviestElsewhere,
  IMPORTED_SINCE_MS,
  type Listened,
  seedsFrom,
} from './seeds.js';
import type { BrowseSources } from './sources.js';
import { topToFind } from './top.js';

export const ASK_AGAIN_MS = 7 * 24 * 60 * 60_000;
export const MOST_ASKS = 60;
const FAILURES_IN_A_ROW = 3;
const PAGE = 500;
const MOST_TRACKS = 10_000;

export interface BrowseJobDeps {
  db: Db;
  sources: BrowseSources;
  /** Finds songs played elsewhere here (history/find.ts). Absent where songs do not stream. */
  songs?: Pick<SongFinder, 'begin' | 'find' | 'improve'>;
  /** An artist's albums to request; absent where albums cannot be. */
  albumsBy?: (artist: string) => Promise<Candidate[]>;
  /** This person's own clients. */
  clients: (user: User) => Upstreams;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: JobLog;
  /** Whether the server is stopping, so nothing more is asked or written. */
  stopped?: () => boolean;
}

const MEDIA: readonly BrowseMedium[] = ['music', 'books', 'podcasts'];
const reason = (err: unknown) => (err instanceof Error ? err.message : 'unknown');

async function playedTracks(jellyfin: JellyfinClient): Promise<PlayedTrack[]> {
  const all: PlayedTrack[] = [];
  for (;;) {
    const { tracks, total } = await jellyfin.getPlayedTracks({
      limit: PAGE,
      startIndex: all.length,
    });
    all.push(...tracks);
    if (tracks.length === 0 || all.length >= Math.min(total, MOST_TRACKS)) return all;
  }
}

/** The songs a person played most elsewhere, those never looked for looked for first. */
async function playedElsewhere(
  { db, songs, now, stopped }: BrowseJobDeps,
  heaviest: readonly ElsewhereSong[],
): Promise<Listened['imported']> {
  const found: { ref: MediaRef; weight: number }[] = [];
  for (const song of heaviest) {
    if (stopped?.() === true) break;
    const ref = (await songs?.find(song)) ?? importedSong(db, song.song, now()) ?? null;
    if (ref !== null) found.push({ ref, weight: song.weight });
  }
  return found;
}

/**
 * The person's seeds, written; a medium whose service failed keeps the ones it had. Returns the songs
 * played elsewhere they come from.
 */
async function readListening(deps: BrowseJobDeps, user: User): Promise<ElsewhereSong[]> {
  const { db, log, now } = deps;
  const { abs, jellyfin } = deps.clients(user);
  const failed = new Set<BrowseMedium>();
  const read = async <T>(media: BrowseMedium[], none: T, ask: () => Promise<T>): Promise<T> => {
    try {
      return await ask();
    } catch (err) {
      log.error({ user: user.id, media, err: reason(err) }, 'browse: listening not read');
      for (const medium of media) failed.add(medium);
      return none;
    }
  };
  const songs = importedPlays(db, user.id, now() - IMPORTED_SINCE_MS);
  const heaviest = heaviestElsewhere(
    songs.filter(({ source }) => source !== 'airwyrm'),
    now(),
  );
  const listened: Listened = {
    heard:
      abs === null
        ? []
        : await read(['books', 'podcasts'], [], async () => (await absAccess(abs)).heard),
    tracks: jellyfin === null ? [] : await read(['music'], [], () => playedTracks(jellyfin)),
    plays: userPlays(db, user.id),
    airwyrm: songs.filter(({ source }) => source === 'airwyrm'),
    imported: await playedElsewhere(deps, heaviest),
  };
  if (deps.stopped?.() === true) return heaviest;
  const seeds = seedsFrom(db, listened, now());
  for (const medium of MEDIA) {
    if (!failed.has(medium)) replaceSeeds(db, user.id, medium, seeds[medium]);
  }
  return heaviest;
}

/** Everyone's seeds in turns, each person's heaviest first, once each. */
function* turns(lists: readonly (readonly Seed[])[]): Generator<string> {
  const given = new Set<string>();
  for (let i = 0; i < Math.max(0, ...lists.map((list) => list.length)); i++) {
    for (const list of lists) {
      const seed = list[i]?.seed;
      if (seed === undefined || given.has(seed)) continue;
      given.add(seed);
      yield seed;
    }
  }
}

function refOf(seed: string): MediaRef {
  const at = seed.indexOf(':');
  return { source: seed.slice(0, at) as MediaRef['source'], id: seed.slice(at + 1) };
}

export async function runBrowse(deps: BrowseJobDeps): Promise<void> {
  const { db, sources, log, now, sleep } = deps;
  const stopped = () => deps.stopped?.() === true;
  const users = listUsers(db);
  deps.songs?.begin();
  const heaviest: ElsewhereSong[] = [];
  for (const user of users) {
    if (stopped()) return;
    heaviest.push(...(await readListening(deps, user)));
  }

  const { albumsBy } = deps;
  if (albumsBy !== undefined) {
    let failures = 0;
    for (const artist of new Set(users.flatMap(({ id }) => albumArtists(db, id)))) {
      const at = askedAt(db, 'albums', artist);
      if (at !== null && now() - at < ASK_AGAIN_MS) continue;
      try {
        const found = await albumsBy(artist);
        if (stopped()) return;
        writeCandidates(db, 'albums', artist, found, now());
        failures = 0;
      } catch (err) {
        log.error({ medium: 'albums', err: reason(err) }, 'browse: albums not looked for');
        // MusicBrainz is often busy for a moment; the next run asks for what is left.
        if (++failures >= FAILURES_IN_A_ROW) break;
      }
    }
  }

  let asks = 0;
  for (const medium of MEDIA) {
    const source = sources[medium];
    if (source === undefined) continue;
    let failures = 0;
    for (const seed of turns(users.map(({ id }) => seedsOf(db, id, medium)))) {
      if (asks >= MOST_ASKS || failures >= FAILURES_IN_A_ROW || source.ready?.() === false) break;
      const at = askedAt(db, medium, seed);
      if (at !== null && now() - at < ASK_AGAIN_MS) continue;
      asks += 1;
      try {
        const found = await source.similar(refOf(seed));
        if (stopped()) return;
        writeCandidates(db, medium, seed, found, now());
        failures = 0;
      } catch (err) {
        if (stopped()) return;
        failures += 1;
        log.error({ medium, err: reason(err) }, 'browse: a seed not answered');
      }
      await sleep(source.gapMs);
      if (stopped()) return;
    }
  }

  // Last, as there may be many: the lists' songs never looked for, then those found by less.
  const { songs } = deps;
  if (songs === undefined) return;
  const wanted = users.flatMap(({ id }) => topToFind(db, id, now()));
  for (const song of wanted) if (!stopped()) await songs.find(song);
  for (const song of [...heaviest, ...wanted]) if (!stopped()) await songs.improve(song);
}
