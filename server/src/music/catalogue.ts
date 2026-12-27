/**
 * What outside songs a search or a radio names. A search, never a suggestion, asks YouTube Music,
 * keeps the answer five minutes, and waits for it only up to the limit: anything going wrong is no
 * rows, never a failed search. Every song named is remembered, which is what lets it play; one that
 * is no song (too long, or of no length) is not named at all. A song the household owns is told by
 * the words of its title and its artists: on Search it is left out, and on a radio it plays from
 * Jellyfin, so one song is never listed twice, and a radio holds a song once and never follows it with
 * its other video. Words in brackets, and a dash's edition, do not count; an artist counts by whole
 * words. A song kept is owned exactly, as the track its keep named, before any of that. A song with
 * a keep under way that the person is on is listed as requested, and still plays. Which song a
 * Jellyfin track is stays remembered for its newest `MOST_SEEDS` tracks.
 */
import type { MediaRef, SearchSong } from '@auralis/schema';
import type { YtSong } from '../adapters/ytmusic/client.js';
import { indexedRow } from '../libraryIndex/store.js';
import { keptTrack, liveKeep } from '../requests/songs/kept.js';
import { artOf } from '../routes/art.js';
import type { Db } from '../store/connection.js';
import { rememberTracks, streamedTrack } from '../store/streamedTracks.js';
import { searchFold, titleKey } from '../text/fold.js';
import { nameQuery, wholeTitle } from './import/match.js';

const SEARCH_LIMIT_MS = 3_000;
const KEPT_MS = 5 * 60_000;
const MOST_KEPT = 200;
/** The longest song that plays; anything longer is not a song. */
export const MOST_SONG_SECONDS = 3 * 60 * 60;
/** How many Jellyfin tracks' songs are remembered; asking YouTube Music again finds a forgotten one. */
export const MOST_SEEDS = 5_000;

interface OwnedTrack {
  id: string;
  artists: string[];
}

/** The tracks the household holds, by the words of their title. */
export type OwnedTracks = Map<string, OwnedTrack[]>;

export function ownedTracks(db: Db): OwnedTracks {
  const rows = db
    .prepare(
      `SELECT upstream_id AS id, title, creators FROM index_items
       WHERE source = 'jellyfin' AND kind = 'track'`,
    )
    .all() as { id: string; title: string; creators: string }[];
  const owned: OwnedTracks = new Map();
  for (const { id, title, creators } of rows) {
    const key = titleKey(title);
    const names = (JSON.parse(creators) as { name: string }[]).map(({ name }) => searchFold(name));
    owned.set(key, [...(owned.get(key) ?? []), { id, artists: names }]);
  }
  return owned;
}

/** A name's words, each between spaces, so that a name holds another only by whole words. */
const wordsOf = (name: string) => ` ${name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Whether any name on one side is, or holds the words of, a name on the other. No names on a side is not sure. */
export function sameArtists(ours: readonly string[], theirs: readonly string[]): boolean {
  if (ours.length === 0 || theirs.length === 0) return true;
  const words = (names: readonly string[]) => names.map(wordsOf).filter((name) => name !== '  ');
  return words(ours).some((a) => words(theirs).some((b) => a.includes(b) || b.includes(a)));
}

type Named = Pick<YtSong, 'title' | 'artists'>;

/** Whether two rows are one song, whatever video each is. */
const sameSong = (a: Named, b: Named) =>
  titleKey(a.title) === titleKey(b.title) &&
  sameArtists(a.artists.map(searchFold), b.artists.map(searchFold));

/** The Jellyfin track that is this song, when the household holds one. */
export function ownedTrack(owned: OwnedTracks, song: Named) {
  const names = song.artists.map(searchFold);
  return owned.get(titleKey(song.title))?.find((t) => sameArtists(t.artists, names))?.id ?? null;
}

/** The songs, each once, under the first video that names it. */
function eachOnce<T extends Named>(songs: readonly T[]): T[] {
  return songs.reduce<T[]>(
    (kept, song) => (kept.some((other) => sameSong(other, song)) ? kept : [...kept, song]),
    [],
  );
}

/** The Jellyfin track that is this song: the one it was kept as, else one of the same name. */
function heldAs(db: Db, owned: OwnedTracks, song: Pick<YtSong, 'id' | 'title' | 'artists'>) {
  return keptTrack(db, song.id)?.id ?? ownedTrack(owned, song);
}

/** The Jellyfin track the household holds the song `id` as; null for none, or a song never named here. */
export function trackHeldFor(db: Db, id: string): string | null {
  const song = streamedTrack(db, id);
  return song === undefined ? null : heldAs(db, ownedTracks(db), song);
}

/** Where this person stands with a song the household does not hold. */
function standing(db: Db, userId: string, id: string): SearchSong['availability'] {
  const keep = liveKeep(db, userId, id);
  if (keep === null) return { kind: 'streamable' };
  const { state } = keep;
  return state.status === 'downloading'
    ? { kind: 'requested', status: state.status, progress: state.progress }
    : { kind: 'requested', status: state.status };
}

/** Search's rows for this person: the songs the household does not hold, each once. */
export function songRows(db: Db, userId: string, songs: readonly YtSong[]): SearchSong[] {
  const owned = ownedTracks(db);
  return eachOnce(songs).flatMap((song): SearchSong[] => {
    if (heldAs(db, owned, song) !== null) return [];
    const ref: MediaRef = { source: 'ytmusic', id: song.id };
    return [
      {
        ref,
        title: song.title,
        artists: song.artists,
        album: song.album,
        duration: song.duration,
        art: artOf(db, ref),
        availability: standing(db, userId, song.id),
      },
    ];
  });
}

/** An album's songs in their order, each as the household's own track where it holds it. */
export function pageSongs(db: Db, userId: string, songs: readonly YtSong[]): SearchSong[] {
  const owned = ownedTracks(db);
  return songs.filter(playable).map((song): SearchSong => {
    const held = heldAs(db, owned, song);
    const ref: MediaRef =
      held === null ? { source: 'ytmusic', id: song.id } : { source: 'jellyfin', id: held };
    const { title, artists, album, duration } = song;
    return {
      ref,
      title,
      artists,
      album,
      duration,
      art: artOf(db, ref),
      availability: held === null ? standing(db, userId, song.id) : { kind: 'owned' },
    };
  });
}

export interface SongSource {
  search(query: string): Promise<YtSong[]>;
  radio(id: string): Promise<YtSong[]>;
}

export interface SongCatalogueDeps {
  client: SongSource;
  db: Db;
  now: () => number;
  log: { warn: (details: Record<string, unknown>, message: string) => void };
  limitMs?: number;
  /** How many Jellyfin tracks' songs are remembered; `MOST_SEEDS` by default. */
  mostSeeds?: number;
}

const playable = (song: YtSong) => song.duration > 0 && song.duration <= MOST_SONG_SECONDS;

export class SongCatalogue {
  private readonly kept = new Map<string, { at: number; songs: YtSong[] }>();
  private readonly running = new Map<string, Promise<YtSong[]>>();

  constructor(private readonly deps: SongCatalogueDeps) {}

  /** The songs this search finds; none past the limit, on any failure, or once `gone` aborts. */
  async search(q: string, gone?: AbortSignal): Promise<YtSong[]> {
    const key = searchFold(q);
    const kept = this.kept.get(key);
    if (kept !== undefined && this.deps.now() - kept.at < KEPT_MS) return kept.songs;
    let timer: NodeJS.Timeout | undefined;
    let leave: (() => void) | undefined;
    try {
      return await Promise.race([
        this.asked(key, q),
        new Promise<YtSong[]>((none) => {
          timer = setTimeout(() => none([]), this.deps.limitMs ?? SEARCH_LIMIT_MS);
          leave = () => none([]);
          if (gone?.aborted === true) leave();
          else gone?.addEventListener('abort', leave, { once: true });
        }),
      ]);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown';
      this.deps.log.warn({ reason }, 'no song rows');
      return [];
    } finally {
      clearTimeout(timer);
      if (leave !== undefined) gone?.removeEventListener('abort', leave);
    }
  }

  /**
   * The songs this search finds, waiting as long as YouTube Music takes, its failure thrown: for
   * an import, which outlives any request and must tell a failure from no rows.
   */
  async lookUp(q: string): Promise<YtSong[]> {
    const key = searchFold(q);
    const kept = this.kept.get(key);
    if (kept !== undefined && this.deps.now() - kept.at < KEPT_MS) return kept.songs;
    return this.asked(key, q);
  }

  /** One upstream ask per search at a time. A late answer is still kept for the next one. */
  private asked(key: string, q: string): Promise<YtSong[]> {
    const running = this.running.get(key);
    if (running !== undefined) return running;
    const ask = this.deps.client
      .search(q)
      .then((found) => {
        const songs = found.filter(playable);
        rememberTracks(this.deps.db, songs, this.deps.now());
        this.kept.delete(key);
        this.kept.set(key, { at: this.deps.now(), songs });
        const oldest = this.kept.keys().next().value;
        if (this.kept.size > MOST_KEPT && oldest !== undefined) this.kept.delete(oldest);
        return songs;
      })
      .finally(() => this.running.delete(key));
    // A search that stopped waiting has nothing left to tell of this failure.
    ask.catch(() => undefined);
    this.running.set(key, ask);
    return ask;
  }

  /**
   * The radio after a song, each once and never the song again, each remembered, and a song the
   * household holds as its Jellyfin track.
   */
  async radio(id: string): Promise<MediaRef[]> {
    const seed = streamedTrack(this.deps.db, id);
    const found = eachOnce((await this.deps.client.radio(id)).filter(playable)).filter(
      (song) => seed === undefined || !sameSong(seed, song),
    );
    rememberTracks(this.deps.db, found, this.deps.now());
    const owned = ownedTracks(this.deps.db);
    return found.map((song): MediaRef => {
      const track = heldAs(this.deps.db, owned, song);
      return track === null
        ? { source: 'ytmusic', id: song.id }
        : { source: 'jellyfin', id: track };
    });
  }

  /** The song by this name and artist: the household's own track of it, or a streamed one. */
  async songNamed(title: string, artist: string): Promise<MediaRef | null> {
    const found = await this.lookUp(nameQuery({ title, artists: [artist] }));
    const named = { title, artists: [artist] };
    // Else one whose title says the same words, a dash's note in a bracket: "Song - Ao Vivo".
    const whole = wholeTitle(title);
    const song =
      found.find((one) => sameSong(named, one)) ??
      found.find(
        (one) =>
          wholeTitle(one.title) === whole &&
          sameArtists([searchFold(artist)], one.artists.map(searchFold)),
      );
    if (song === undefined) return null;
    const held = heldAs(this.deps.db, ownedTracks(this.deps.db), song);
    return held === null ? { source: 'ytmusic', id: song.id } : { source: 'jellyfin', id: held };
  }

  /** The song on YouTube Music that is this Jellyfin track, or null: its radio is what can follow. */
  async seedFor(jellyfinId: string): Promise<string | null> {
    const { db } = this.deps;
    const held = db
      .prepare('SELECT id FROM streamed_seeds WHERE jellyfin_id = ?')
      .get(jellyfinId) as { id: string } | undefined;
    if (held !== undefined) return held.id;
    const row = indexedRow(db, 'jellyfin', jellyfinId);
    if (row === undefined) return null;
    const artists = row.creators.map(({ name }) => name);
    const songs = await this.search(`${row.title} ${row.creators[0]?.name ?? ''}`.trim());
    const seed = songs.find((song) => sameSong({ title: row.title, artists }, song));
    if (seed === undefined) return null;
    db.prepare('INSERT OR REPLACE INTO streamed_seeds (jellyfin_id, id) VALUES (?, ?)').run(
      jellyfinId,
      seed.id,
    );
    // A rowid only grows, so the lowest are the oldest written.
    db.prepare(
      `DELETE FROM streamed_seeds WHERE rowid NOT IN
         (SELECT rowid FROM streamed_seeds ORDER BY rowid DESC LIMIT ?)`,
    ).run(this.deps.mostSeeds ?? MOST_SEEDS);
    return seed.id;
  }
}
