/**
 * What Search lists of the albums the library lacks: MusicBrainz's release-group search, kept five
 * minutes, the best five at score 90 or more, and for each the row a person sees. MusicBrainz holds
 * the release group id an album request needs. A search waits for it only up to the limit, and
 * anything going wrong is no rows, never a failed search. A row's cover is the Cover Art Archive's
 * front for its group, asked by that id alone.
 *
 * An album the household holds is left out, by its release group id where Jellyfin has one, else by
 * the folded words of its title and its album artist, as household files carry no ids. One whose
 * every track is a song kept from YouTube Music stays, as asking for it brings the lossless album
 * in their place; its row says how many of them the person kept. The same album's page offers the
 * request too (`requests/albums/lossless.ts`), when its kept songs all name one release group.
 */
import type { SearchAlbum, AlbumType } from '@auralis/schema';
import { RequestRef as RequestRefSchema } from '@auralis/schema';
import type { CoverArtClient } from '../adapters/coverart/client.js';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import type { ReleaseGroupHit } from '../adapters/musicbrainz/schemas.js';
import type { JobLog } from '../jobs/schedule.js';
import { type StoredRow, topLevelOfKind } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { peopleOn } from '../store/requests.js';
import { searchFold, titleKey } from '../text/fold.js';
import { askedCard } from '../library/cards.js';
import { NOT_ASKED, requestStanding } from '../library/standing.js';
import { keptByTrack, keptOnly } from '../library/keptSongs.js';
import { type Failed, noneOf, within } from './within.js';

const SEARCH_LIMIT_MS = 3_000;
const KEPT_MS = 5 * 60_000;
const MOST_KEPT = 200;
const ART_LIMIT_MS = 5_000;
/** The lowest MusicBrainz score listed, and the most rows. */
const LEAST_SCORE = 90;
const MOST_ROWS = 5;

export interface AlbumCover {
  type: string;
  bytes: Uint8Array;
}

export interface AlbumCatalogue {
  /** The release groups this search finds; none past the limit, on any failure, or once `gone` aborts. */
  search(q: string, gone: AbortSignal, failed: Failed): Promise<ReleaseGroupHit[]>;
  /** The albums of an artist of this name, waiting as long as MusicBrainz takes; a failure is thrown. */
  albumsBy(name: string): Promise<ReleaseGroupHit[]>;
  /** A found album's front cover; null when there is none to give. */
  art(mbid: string, gone: AbortSignal): Promise<AlbumCover | null>;
  /** Whether covers can be asked for at all. */
  hasArt: boolean;
}

export interface AlbumCatalogueDeps {
  musicBrainz: Pick<MusicBrainzClient, 'searchReleaseGroups' | 'albumsBy'>;
  /** Null when the Cover Art Archive is switched off. */
  coverArt: Pick<CoverArtClient, 'groupFront'> | null;
  now: () => number;
  log: JobLog;
  limitMs?: number;
}

/** Forgets the oldest once the map is full; a map keeps the order things were added in. */
function remember<V>(kept: Map<string, V>, key: string, value: V): void {
  kept.delete(key);
  kept.set(key, value);
  const oldest = kept.keys().next().value;
  if (kept.size > MOST_KEPT && oldest !== undefined) kept.delete(oldest);
}

export function albumCatalogue(deps: AlbumCatalogueDeps): AlbumCatalogue {
  const { musicBrainz, coverArt, now, log } = deps;
  const limitMs = deps.limitMs ?? SEARCH_LIMIT_MS;
  const searches = new Map<string, { at: number; found: Promise<ReleaseGroupHit[]> }>();

  const ask = (q: string, key: string) => {
    const found = musicBrainz
      .searchReleaseGroups(q)
      .then(({ releaseGroups }) =>
        releaseGroups.filter(({ score }) => score >= LEAST_SCORE).slice(0, MOST_ROWS),
      );
    // A failure is not kept: the next search asks again.
    found.catch(() => searches.delete(key));
    remember(searches, key, { at: now(), found });
    return found;
  };

  return {
    hasArt: coverArt !== null,

    async search(q, gone, failed) {
      const key = searchFold(q);
      const kept = searches.get(key);
      const found = kept !== undefined && now() - kept.at < KEPT_MS ? kept.found : ask(q, key);
      const none = noneOf(failed);
      try {
        return await within(found, limitMs, gone, none);
      } catch (err) {
        log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no album rows');
        return none();
      }
    },

    async albumsBy(name) {
      const { releaseGroups } = await musicBrainz.albumsBy(name);
      return releaseGroups;
    },

    async art(mbid, gone) {
      if (coverArt === null) return null;
      try {
        const cover = await within(coverArt.groupFront(mbid), ART_LIMIT_MS, gone, () => null);
        return cover === null ? null : { type: cover.mime, bytes: cover.bytes };
      } catch (err) {
        log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no album cover');
        return null;
      }
    },
  };
}

const fold = (text: string) => searchFold(text).trim();

const TYPES: Record<string, AlbumType> = {
  album: 'album',
  ep: 'ep',
  single: 'single',
  broadcast: 'broadcast',
};
const typeOf = (primary: string | null): AlbumType | null =>
  primary === null ? null : (TYPES[primary.toLowerCase()] ?? 'other');

/** The group's artist credit as MusicBrainz writes it; null when it names nobody. */
const creditOf = (hit: ReleaseGroupHit): string | null => {
  const credit = hit.artistCredit
    .map(({ name, joinPhrase }) => `${name}${joinPhrase}`)
    .join('')
    .trim();
  return credit === '' ? null : credit;
};

/** Who an indexed album is by. */
export const albumArtist = (row: StoredRow) =>
  row.creators.find(({ role }) => role === 'album-artist')?.name ?? row.creators[0]?.name ?? null;

/** An album found outside the library, and its release group where that is known. */
export interface OutsideAlbum extends Pick<
  SearchAlbum,
  'title' | 'creators' | 'artist' | 'year' | 'type' | 'art'
> {
  ref: unknown;
  groupId: string | null;
}

/** One title with brackets and one without are the same album; two different brackets are not. */
function sameTitle(a: string, b: string): boolean {
  const [one, other] = [fold(a), fold(b)];
  return one === other || titleKey(a) === other || one === titleKey(b);
}

/** The rows these found albums make for this person, in the order they were found. */
export function albumRows(
  db: Db,
  userId: string,
  hits: readonly ReleaseGroupHit[],
  options: { art: boolean },
): SearchAlbum[] {
  return foundRows(
    db,
    userId,
    hits.map((hit) => {
      const artist = creditOf(hit);
      const year = hit.firstReleaseDate === null ? null : Number(hit.firstReleaseDate.slice(0, 4));
      return {
        ref: {
          medium: 'album',
          target: { title: hit.title, creator: artist, ids: { mbid: hit.id } },
        },
        title: hit.title,
        creators: hit.artistCredit.map(({ name }) => name),
        artist,
        year: year !== null && Number.isInteger(year) ? year : null,
        type: typeOf(hit.primaryType),
        art: options.art ? `/api/search/albums/${hit.id}/art` : null,
        groupId: hit.id,
      };
    }),
  );
}

export function foundRows(db: Db, userId: string, found: readonly OutsideAlbum[]): SearchAlbum[] {
  if (found.length === 0) return [];
  const owned = topLevelOfKind(db, 'album');
  const kept = keptByTrack(db);
  return found.flatMap(({ ref: wanted, groupId, ...album }) => {
    const { title, artist, year, type } = album;
    const ref = RequestRefSchema.safeParse(wanted);
    if (!ref.success) return [];
    const held = owned.filter((row) => {
      const group = row.ids['musicbrainz_release_group'];
      if (group !== undefined && groupId !== null) return group === groupId;
      const by = albumArtist(row);
      return (
        sameTitle(row.title, title) && (by === null || artist === null || fold(by) === fold(artist))
      );
    });
    const songs = held.map((row) => keptOnly(db, row, kept));
    const isOwned = held.length > 0 && songs.some((one) => one === null);
    const standing = requestStanding(db, userId, ref.data, isOwned);
    if (standing === 'owned') return [];
    const mine = new Set<string>();
    const fromGroup =
      groupId === null ? [] : [...kept.values()].filter((one) => one.releaseGroupId === groupId);
    for (const one of [...songs.flatMap((held) => held ?? []), ...fromGroup]) {
      if (peopleOn(db, one.request.id).includes(userId)) mine.add(one.request.id);
    }
    const { status, progress, item } = standing ?? NOT_ASKED;
    const card = askedCard('album', album, { status, progress });
    const row = { ref: ref.data, ...card, artist, year, type, status, progress, item };
    return [{ ...row, kept: mine.size }];
  });
}
