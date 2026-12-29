/**
 * Albums and artists outside the library, from YouTube Music, whose answers come in well under a second
 * where MusicBrainz takes several or is busy. An album's row is asked for by its page there, and
 * MusicBrainz is asked only for what a request needs: the release group that album is (`match`).
 *
 * What is found is remembered in `found_albums` and `found_artists`, so a client can only name a page or
 * a picture this server found, and an album is matched once. A search's answer is kept five minutes.
 * A search waits only up to the limit, and what goes wrong there is no rows. Once a search settles, its first albums
 * are matched in the background, one at a time, and the same person's next search stops that, so
 * nothing asked for an old search waits ahead of a new one.
 */
import type { SearchAlbum, SearchArtist } from '@auralis/schema';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import type { ReleaseGroupHit } from '../adapters/musicbrainz/schemas.js';
import type {
  YtAlbum,
  YtAlbumPage,
  YtArtist,
  YtMusicClient,
  YtSong,
} from '../adapters/ytmusic/client.js';
import { foundRows } from './albums.js';
import type { Db } from '../store/connection.js';
import { rememberTracks } from '../store/streamedTracks.js';
import { latinLookalikes, plainTitle, searchFold, titleKey } from '../text/fold.js';
import { type Failed, noneOf, within } from './within.js';

const SEARCH_LIMIT_MS = 4_000;
const KEPT_MS = 5 * 60_000;
const MOST_KEPT = 200;
/** How many of a search's albums are matched ahead of a request, and how long after the search. */
const MATCHED_AHEAD = 3;
const SETTLES_MS = 1_500;
/** An album MusicBrainz did not know is asked about again after a day, as people add to it. */
const ASK_AGAIN_MS = 24 * 3_600_000;
/** An artist's albums are kept a day, as each asks for three pages. */
const ALBUMS_KEPT_MS = 24 * 3_600_000;

export type AlbumPages = Pick<
  YtMusicClient,
  'searchAlbums' | 'searchArtists' | 'album' | 'albumsOf'
>;

export interface OutsideMusicDeps {
  client: AlbumPages;
  db: Db;
  now: () => number;
  log: { warn: (details: Record<string, unknown>, message: string) => void };
  /** Null while MusicBrainz is switched off, when no album can be matched. */
  musicBrainz: Pick<MusicBrainzClient, 'groupsNamed' | 'releaseGroup'> | null;
  limitMs?: number;
  settlesMs?: number;
}

interface Stored {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  type: YtAlbum['type'];
  art_url: string | null;
  mbid: string | null;
  matched_at: number | null;
}

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : 'unknown');
const fold = (text: string) => searchFold(text).trim();
const creditOf = (hit: ReleaseGroupHit) =>
  hit.artistCredit.map(({ name, joinPhrase }) => `${name}${joinPhrase}`).join('');
/** `Bowie, Brian Eno & Lou Reed` and `Bowie & Brian Eno, Lou Reed` are one credit. */
const names = (line: string) =>
  fold(line)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** An answer kept for a while: one ask at a time for each key, and a failure not kept. */
class Kept<V> {
  private readonly kept = new Map<string, { at: number; value: Promise<V> }>();
  constructor(
    private readonly now: () => number,
    private readonly forMs: number,
  ) {}

  get(key: string, ask: () => Promise<V>): Promise<V> {
    const held = this.kept.get(key);
    if (held !== undefined && this.now() - held.at < this.forMs) return held.value;
    const value = ask();
    value.catch(() => this.kept.delete(key));
    this.kept.delete(key);
    this.kept.set(key, { at: this.now(), value });
    const oldest = this.kept.keys().next().value;
    if (this.kept.size > MOST_KEPT && oldest !== undefined) this.kept.delete(oldest);
    return value;
  }
}

/** The kinds a release group may be for each of YouTube Music's, best first, as the two differ on EPs. */
const KINDS = {
  album: ['album', 'ep'],
  ep: ['ep', 'single', 'album'],
  single: ['single', 'ep'],
} as const;
const kindOf = (hit: ReleaseGroupHit) => {
  const kind = hit.primaryType?.toLowerCase();
  return kind === 'single' || kind === 'ep' ? kind : 'album';
};

/**
 * The release group an album is: of its title and its artist, of its kind, and of its year where
 * several are left. Null when none is, or when no year tells two apart: a request never guesses.
 */
export function groupOf(
  album: Pick<YtAlbum, 'title' | 'artist' | 'year' | 'type'>,
  hits: readonly ReleaseGroupHit[],
): string | null {
  const by = names(album.artist);
  const named = hits.filter(
    (hit) =>
      titleKey(hit.title) === titleKey(album.title) &&
      (names(creditOf(hit)) === by || hit.artistCredit.some(({ name }) => names(name) === by)),
  );
  // Brackets tell some albums apart, as Weezer's colours do, which MusicBrainz keeps by the title.
  const exact = named.filter(({ title, disambiguation }) =>
    [title, `${title} (${disambiguation ?? ''})`].some((one) => fold(one) === fold(album.title)),
  );
  const titled = exact.length > 0 ? exact : named;
  const left =
    KINDS[album.type]
      .map((kind) => titled.filter((hit) => kindOf(hit) === kind))
      .find((hits) => hits.length > 0) ?? [];
  if (left.length <= 1) return left[0]?.id ?? null;
  const { year } = album;
  if (year === null) return null;
  const apart = (hit: ReleaseGroupHit) =>
    hit.firstReleaseDate === null
      ? Infinity
      : Math.abs(Number(hit.firstReleaseDate.slice(0, 4)) - year);
  const nearest = [...left].sort((a, b) => apart(a) - apart(b));
  const [first, second] = nearest;
  return apart(first!) <= 1 && apart(first!) < apart(second!) ? first!.id : null;
}

export class OutsideMusic {
  private readonly albumSearches: Kept<YtAlbum[]>;
  private readonly artistSearches: Kept<YtArtist[]>;
  private readonly discographies: Kept<YtAlbum[]>;
  private readonly pages: Kept<YtAlbumPage | null>;
  private readonly matching = new Map<string, Promise<string | null>>();
  /** Each person's last search, which is the only one whose albums are matched ahead. */
  private readonly latest = new Map<string, object>();

  constructor(private readonly deps: OutsideMusicDeps) {
    const { now } = deps;
    this.albumSearches = new Kept(now, KEPT_MS);
    this.artistSearches = new Kept(now, KEPT_MS);
    this.discographies = new Kept(now, ALBUMS_KEPT_MS);
    this.pages = new Kept(now, KEPT_MS);
  }

  /** The album rows this search finds for this person; null when YouTube Music names no album. */
  async albums(
    q: string,
    userId: string,
    gone: AbortSignal,
    failed: Failed,
  ): Promise<SearchAlbum[] | null> {
    const mine = {};
    this.latest.set(userId, mine);
    const found = await this.waited(this.searched(q), gone, failed);
    if (found.length === 0) return null;
    const timer = setTimeout(
      () => void this.matchAhead(found, () => this.latest.get(userId) === mine),
      this.deps.settlesMs ?? SETTLES_MS,
    );
    timer.unref();
    return this.rows(userId, found);
  }

  async artists(q: string, gone: AbortSignal, failed: Failed): Promise<SearchArtist[]> {
    const found = await this.waited(this.artistsNamed(q), gone, failed);
    return found.map(({ id, name, artUrl }) => ({
      name,
      art: artUrl === null ? null : `/api/search/artists/${id}/art`,
    }));
  }

  /** Every album of the artist of exactly this name; null when YouTube Music knows none such. */
  async albumsBy(name: string, userId: string): Promise<SearchAlbum[] | null> {
    const found = await this.discographies.get(names(name), async () => {
      const artist = (await this.artistsNamed(name)).find((one) => names(one.name) === names(name));
      if (artist === undefined) return [];
      const albums = await this.deps.client.albumsOf(artist);
      this.remember(albums);
      return albums;
    });
    return found.length === 0 ? null : this.rows(userId, found);
  }

  /**
   * An album's page, by its id here, or by its release group and what it is called. Null when it is
   * not found. Its release group is looked for meanwhile, as a request may follow.
   */
  async page(
    id: string,
    hint: { title?: string | undefined; artist?: string | undefined },
    userId: string,
  ): Promise<{ album: SearchAlbum | null; songs: YtSong[] } | null> {
    const here = id.startsWith('MPREb_') ? id : await this.pageOfGroup(id, hint);
    if (here === null) return null;
    const found = await this.read(here);
    if (found === null) return null;
    this.match(here).catch(() => undefined);
    return { album: this.rows(userId, [found.album])[0] ?? null, songs: found.songs };
  }

  /** An album's page and songs, to fetch it from: by its id here, or by its release group and names. */
  async whole(wanted: {
    youtubeAlbumId?: string | undefined;
    mbid?: string | undefined;
    title: string;
    artist?: string | undefined;
  }): Promise<YtAlbumPage | null> {
    const { youtubeAlbumId, mbid, title, artist } = wanted;
    const here =
      youtubeAlbumId ??
      (mbid === undefined ? null : await this.pageOfGroup(mbid, { title, artist }));
    return here === null ? null : this.read(here);
  }

  /**
   * The release group of an album found here; null when MusicBrainz knows none that it surely is. A
   * MusicBrainz that is busy or away throws, as then nothing is known.
   */
  match(id: string): Promise<string | null> {
    const running = this.matching.get(id);
    if (running !== undefined) return running;
    const asked = this.asked(id).finally(() => this.matching.delete(id));
    this.matching.set(id, asked);
    return asked;
  }

  /** Where the picture of an album or an artist found here is; null for any other. */
  artUrl(id: string): string | null {
    const table = id.startsWith('UC') ? 'found_artists' : 'found_albums';
    const row = this.deps.db.prepare(`SELECT art_url FROM ${table} WHERE id = ?`).get(id) as
      { art_url: string | null } | undefined;
    return row?.art_url ?? null;
  }

  private read(here: string): Promise<YtAlbumPage | null> {
    return this.pages.get(here, async () => {
      const page = await this.deps.client.album(here);
      if (page !== null) {
        this.remember([page.album]);
        rememberTracks(this.deps.db, page.songs, this.deps.now());
      }
      return page;
    });
  }

  private async asked(id: string): Promise<string | null> {
    const { db, musicBrainz, now } = this.deps;
    const album = this.stored(id);
    if (album === undefined || musicBrainz === null) return null;
    if (album.mbid !== null) return album.mbid;
    if (album.matched_at !== null && now() - album.matched_at < ASK_AGAIN_MS) return null;
    const { releaseGroups } = await musicBrainz.groupsNamed(plainTitle(album.title), album.artist);
    const mbid = groupOf(album, releaseGroups);
    db.prepare('UPDATE found_albums SET mbid = ?, matched_at = ? WHERE id = ?').run(
      mbid,
      now(),
      id,
    );
    return mbid;
  }

  private async matchAhead(albums: readonly YtAlbum[], wanted: () => boolean): Promise<void> {
    for (const { id } of albums.slice(0, MATCHED_AHEAD)) {
      if (!wanted()) return;
      try {
        await this.match(id);
      } catch {
        // A request asks again, and says so if MusicBrainz is still busy.
        return;
      }
    }
  }

  /** This release group's page here, by its title and artist. */
  private async pageOfGroup(
    mbid: string,
    hint: { title?: string | undefined; artist?: string | undefined },
  ): Promise<string | null> {
    const { db, musicBrainz } = this.deps;
    const known = db.prepare('SELECT id FROM found_albums WHERE mbid = ?').get(mbid) as
      { id: string } | undefined;
    if (known !== undefined) return known.id;
    let { title, artist } = hint;
    if (title === undefined || artist === undefined) {
      const group = (await musicBrainz?.releaseGroup(mbid)) ?? null;
      if (group === null) return null;
      title = group.title;
      artist = group.artistCredit.map((one) => `${one.name}${one.joinPhrase}`).join('');
    }
    const by = names(artist);
    const found = (await this.searched(latinLookalikes(`${artist} ${title}`))).filter(
      (one) => names(one.artist) === by && titleKey(one.title) === titleKey(title),
    );
    return (found.find((one) => fold(one.title) === fold(title)) ?? found[0])?.id ?? null;
  }

  private searched(q: string): Promise<YtAlbum[]> {
    return this.albumSearches.get(searchFold(q), async () => {
      const found = await this.deps.client.searchAlbums(q);
      this.remember(found);
      return found;
    });
  }

  private artistsNamed(q: string): Promise<YtArtist[]> {
    return this.artistSearches.get(searchFold(q), async () => {
      const found = await this.deps.client.searchArtists(q);
      const write = this.deps.db.prepare(
        `INSERT INTO found_artists (id, name, art_url, seen_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name, art_url = excluded.art_url, seen_at = excluded.seen_at`,
      );
      const at = this.deps.now();
      this.deps.db.transaction(() => {
        for (const { id, name, artUrl } of found) write.run(id, name, artUrl, at);
      })();
      return found;
    });
  }

  private async waited<T>(found: Promise<T[]>, gone: AbortSignal, failed: Failed): Promise<T[]> {
    const none = noneOf(failed);
    try {
      return await within(found, this.deps.limitMs ?? SEARCH_LIMIT_MS, gone, none);
    } catch (err) {
      this.deps.log.warn({ err: reasonOf(err) }, 'YouTube Music did not answer a search');
      return none();
    }
  }

  private rows(userId: string, albums: readonly YtAlbum[]): SearchAlbum[] {
    const seen = new Set<string>();
    const each = albums.filter(({ title, artist, year, type }) => {
      const key = [fold(title), names(artist), year, type].join('\n');
      return !seen.has(key) && seen.add(key);
    });
    return foundRows(
      this.deps.db,
      userId,
      each.map(({ id, title, artist, year, type, artUrl }) => {
        const mbid = this.stored(id)?.mbid ?? null;
        const ids = { youtubeAlbumId: id, ...(mbid === null ? {} : { mbid }) };
        return {
          ref: { medium: 'album', target: { title, creator: artist || null, ids } },
          title,
          creators: artist === '' ? [] : [artist],
          artist: artist || null,
          year,
          type,
          art: artUrl === null ? null : `/api/search/albums/${id}/art`,
          groupId: mbid,
        };
      }),
    );
  }

  private stored(id: string): Stored | undefined {
    return this.deps.db.prepare('SELECT * FROM found_albums WHERE id = ?').get(id) as
      Stored | undefined;
  }

  private remember(albums: readonly YtAlbum[]): void {
    const { db, now } = this.deps;
    const write = db.prepare(
      `INSERT INTO found_albums (id, title, artist, year, type, art_url, seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title, artist = excluded.artist, year = excluded.year,
         type = excluded.type, art_url = excluded.art_url, seen_at = excluded.seen_at`,
    );
    const at = now();
    db.transaction(() => {
      for (const { id, title, artist, year, type, artUrl } of albums) {
        write.run(id, title, artist, year, type, artUrl, at);
      }
    })();
  }
}
