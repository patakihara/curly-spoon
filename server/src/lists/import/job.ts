/**
 * The import job: one Spotify import at a time across the server, the rest waiting in
 * `list_imports`, oldest started first. It reads the playlist's order, then resolves each entry
 * not yet handled, matched by track (state.ts `unhandled`; catalogues/spotify/resolve.ts), writing each
 * song to the list as it matches, ahead of any the person added, so it fills in Spotify's order and
 * a restart goes on with the tracks left, wherever Spotify's order now has them.
 *
 * The reader's refusals stop the import, never fail the server: `playlist_not_found` and
 * `spotify_unavailable` as themselves, any other Spotify failure as `spotify_unavailable`, and
 * YouTube Music streaming off, or its search failing, as `medium_unavailable`. A stopped import
 * asked to run again goes on from where it stopped, keeping the songs it added; a finished one
 * asked again starts over, keeping the songs the person added (lists/import/state.ts `requeueImport`).
 * Nothing upstream is asked while none is queued.
 *
 * A song the person's library holds is taken from there, else YouTube Music's (catalogues/spotify/resolve.ts). An
 * import from Spotify's data export runs on the entries it came with and asks Spotify only for each
 * track's length and ISRC: refused, it goes by what the file names and leaves Spotify alone for
 * `SPOTIFY_REST_MS`, never stopping.
 *
 * The person's queues playing the list are given its songs every `GIVEN_EVERY` found, and at its end or
 * stop (`queues/followList.ts`). One import run again takes a song out of them only once it has ended
 * without it. Were that to fail, it is logged, and the songs wait for the next time.
 */
import type { ListImportStop } from '@auralis/schema';
import type { Clock } from '../../adapters/musicbrainz/client.js';
import { AdapterError } from '../../adapters/http/fetch.js';
import { SpotifyError, type SpotifyPlaylist } from '../../adapters/spotify/client.js';
import type { SpotifyTrack } from '../../adapters/spotify/schemas.js';
import type { YtSong } from '../../adapters/ytmusic/client.js';
import { pacedSearch, resolveEntries } from '../../catalogues/spotify/resolve.js';
import type { StoredRow } from '../../libraryIndex/store.js';
import { librarySongs } from '../../catalogues/spotify/library.js';
import type { Db } from '../../store/connection.js';
import {
  fileEntries,
  handled,
  importOf,
  nextImport,
  orderRead,
  setState,
  type StoredImport,
  unhandled,
} from './state.js';

/** How long file imports ask Spotify nothing after it refused: each refusal may take a minute. */
export const SPOTIFY_REST_MS = 10 * 60_000;

/** How many songs an import finds between two times the queues playing its list are given them. */
export const GIVEN_EVERY = 20;

/** What the job reads of Spotify: a playlist's name, cover and order, and one track. */
export interface SpotifyReader {
  playlistHeader(id: string): Promise<{ name: string; cover: string | null }>;
  playlist(id: string): Promise<SpotifyPlaylist>;
  track(id: string): Promise<SpotifyTrack | null>;
}

export interface ImportJobDeps {
  db: Db;
  spotify: SpotifyReader;
  /** YouTube Music's song search; paced here, apart from the search route's own. */
  search: (query: string) => Promise<YtSong[]>;
  /** Whether YouTube Music streaming is on. */
  available: () => boolean;
  /** Which indexed Jellyfin tracks a person may open. */
  opens: (userId: string) => Promise<(row: StoredRow) => boolean>;
  /** Gives the person's queues playing the list what was found since; `whole`, once that is all. */
  give: (userId: string, listId: string, found: { whole: boolean }) => void;
  clock: Clock;
  log: { warn(details: object, message: string): void };
}

/** A failure that stops an import, with the reason it is shown with. */
class Stop extends Error {
  constructor(readonly reason: ListImportStop) {
    super(reason);
  }
}

export class ImportJob {
  private running: Promise<void> | null = null;
  private stopping = false;
  /** Until when file imports ask Spotify nothing. */
  private spotifyRestsUntil = Number.NEGATIVE_INFINITY;
  private readonly search: (query: string) => Promise<YtSong[]>;

  constructor(private readonly deps: ImportJobDeps) {
    const paced = pacedSearch(deps.search, deps.clock);
    this.search = async (query) => {
      if (!deps.available()) throw new Stop('medium_unavailable');
      try {
        return await paced(query);
      } catch (error) {
        deps.log.warn({ error: String(error) }, 'An import’s YouTube Music search failed');
        throw new Stop('medium_unavailable');
      }
    };
  }

  /** Runs every queued import, one at a time, unless a run is under way. */
  wake(): void {
    if (this.running !== null || this.stopping) return;
    this.running = this.drain().finally(() => {
      this.running = null;
    });
  }

  /** Once the run under way, if any, is over. */
  async settled(): Promise<void> {
    await this.running;
  }

  /** Stops after the place being handled; what is left goes on at the next start. */
  async stop(): Promise<void> {
    this.stopping = true;
    await this.running;
  }

  private async drain(): Promise<void> {
    for (let next = nextImport(this.deps.db); next !== null && !this.stopping;) {
      await this.run(next);
      next = nextImport(this.deps.db);
    }
  }

  private async run(i: StoredImport): Promise<void> {
    const { db, clock } = this.deps;
    try {
      const entries = i.fromFile
        ? fileEntries(db, i.listId)
        : (await this.spotify(() => this.deps.spotify.playlist(i.playlistId))).entries;
      if (importOf(db, i.listId) === null) return;
      orderRead(db, i, entries.length);
      const deps = {
        db,
        clock,
        search: this.search,
        track: (id: string) =>
          i.fromFile ? this.trackIfAsked(id) : this.spotify(() => this.deps.spotify.track(id)),
        library: librarySongs(db, () => this.deps.opens(i.userId)),
      };
      for await (const r of resolveEntries(deps, unhandled(i, entries))) {
        handled(
          db,
          i.listId,
          r.song === null
            ? { report: r.unmatched }
            : {
                song: r.song,
                entry: {
                  position: r.position,
                  uri: r.uri,
                  title: null,
                  artists: [],
                  album: null,
                  durationMs: null,
                  near: null,
                },
              },
          clock.now(),
        );
        // A run of places that ask nothing upstream still lets the server answer between them.
        await new Promise((resolve) => setImmediate(resolve));
        // A list deleted while it imports takes its import with it: nothing more is read for it.
        const now = importOf(db, i.listId);
        if (now === null) return;
        if (now.waiting.length >= GIVEN_EVERY) this.give(i);
        if (this.stopping) return;
      }
      this.give(i, { whole: true });
      setState(db, i.listId, { state: 'done' });
    } catch (error) {
      // Anything unforeseen stops this import as Spotify's, so the queue goes on past it.
      const reason = error instanceof Stop ? error.reason : 'spotify_unavailable';
      this.deps.log.warn({ list: i.listId, reason, error: String(error) }, 'An import stopped');
      this.give(i);
      setState(db, i.listId, { state: 'stopped', stopped: reason });
    }
  }

  /** `give`, its failure logged. */
  private give({ listId, userId }: StoredImport, { whole = false } = {}): void {
    const { give, log } = this.deps;
    try {
      give(userId, listId, { whole });
    } catch (error) {
      log.warn({ list: listId, error: String(error) }, 'The queues could not follow an import');
    }
  }

  /** A track's metadata for a file import: null when Spotify has none, refuses, or rests. */
  private async trackIfAsked(id: string): Promise<SpotifyTrack | null> {
    const { clock, log, spotify } = this.deps;
    if (clock.now() < this.spotifyRestsUntil) return null;
    try {
      return await spotify.track(id);
    } catch (error) {
      log.warn({ error: String(error) }, 'A file import goes by the file’s names');
      // An answer that does not parse is about that track alone.
      if (!(error instanceof AdapterError && error.kind === 'parse')) {
        this.spotifyRestsUntil = clock.now() + SPOTIFY_REST_MS;
      }
      return null;
    }
  }

  /** A Spotify read, its refusals as the stop they cause. */
  private async spotify<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (error instanceof Stop) throw error;
      if (error instanceof SpotifyError) throw new Stop(error.code);
      this.deps.log.warn({ error: String(error) }, 'An import’s Spotify read failed');
      throw new Stop('spotify_unavailable');
    }
  }
}
