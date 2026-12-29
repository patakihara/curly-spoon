/**
 * An album request's search step. MusicBrainz names the album by its release group id, and the
 * request's title and artist, a client's text, are never sent on: the queries are made from the
 * group's own title and artist credit.
 *
 * Prowlarr is asked one query form a turn, in order, stopping at the first clear winner:
 *   1. `<artist> <album>`, the credit as written, the title's brackets dropped and its dashes
 *      hyphens (MusicBrainz writes "Ghosts I–IV" where torrents write "Ghosts I-IV");
 *   2. `<album>` alone, skipped for a title of one short word ("Discovery", "Rumours"), which then
 *      finds only noise, and always run for Various Artists;
 *   3. `<artist> discography`, not for Various Artists;
 *   4. `<artist>` alone, only when the forms before found nothing that may be the album.
 * A letter standing in for a Latin one is sent as that letter: "Яevolução" as "Revolução".
 * One search takes about 30 s (live) and a step may take 120 s, so a turn asks at most one thing of
 * Prowlarr: one form, or one link of the best few FLAC rows whose fit is unknown, which give a file
 * list (a `.torrent`) or a hash (a magnet) before any download. Whatever it already asked within
 * the day is read back. A turn with more left to ask answers `waiting`.
 *
 * A clear winner is picked with up to 3 others that are clear too, so a stall or a wrong release
 * goes on only to an equally clear one. Once every form is asked with none clear, a person chooses
 * from the best 10, lossy rows and packs included. With no single album among them, nobody is asked:
 * the best seeded pack is picked (a person chooses only when none is and YouTube Music has no page), of which only the album is fetched. Every pick and choice ends on
 * the album's page on YouTube Music, taken when no torrent brings it, and picked at once when there is
 * none; with no page either it is `noRelease`.
 */
import type { ProwlarrRelease } from '../../adapters/prowlarr/client.js';
import type { JobLog } from '../../jobs/schedule.js';
import type { Db } from '../../store/connection.js';
import { nameRequest, releasesOf, type StoredRequest } from '../../store/requests.js';
import { latinLookalikes, plainTitle } from '../../text/fold.js';
import type { MediumSteps, SearchOutcome } from '../steps.js';
import { type AlbumEditions, targetEdition } from './editions.js';
import type { ProwlarrCache } from './prowlarrCache.js';
import {
  type AlbumFacts,
  albumFacts,
  type AlbumRow,
  isClear,
  rankAlbumRows,
  type ScoredRow,
  toRelease,
  VARIOUS_ARTISTS_ID,
} from './score.js';
import type { Release } from '../../store/requestMachine.js';

/** The most a picked release takes along for when it fails, as many as the job starts by itself. */
const MAX_OTHERS = 3;
/** The most a person is offered. */
const MAX_CANDIDATES = 10;
/** How many unproved FLAC rows have their links asked. */
const LINKS_ASKED = 3;
/** A title of one word this long or shorter is not searched alone. */
const SHORT_WORD = 10;

const DASHES = /[‐-―−]/g;

export interface AlbumSearchDeps {
  db: Db;
  editions: Pick<AlbumEditions, 'read'>;
  prowlarr: Pick<ProwlarrCache, 'kept' | 'search' | 'keptLink' | 'askLink'>;
  log?: JobLog;
  /** The release group of an album named by its page on YouTube Music; null when none surely is. */
  match?: (youtubeAlbumId: string) => Promise<string | null>;
  /** The album on YouTube Music as a release; null when it is not there. */
  youtube?: (album: WantedAlbum) => Promise<Release | null>;
}

/** An album as YouTube Music is asked for it: by its page there, or by its group and names. */
export interface WantedAlbum {
  youtubeAlbumId: string | undefined;
  mbid: string | undefined;
  title: string;
  artist: string | undefined;
}

interface Group {
  title: string;
  artistCredit: readonly { name: string; joinPhrase: string; artistId: string }[];
}

const creditOf = (group: Group): string =>
  group.artistCredit.map((credit) => `${credit.name}${credit.joinPhrase}`).join('');
const asSent = (text: string): string => latinLookalikes(text).replace(DASHES, '-').trim();

/** The artist alone, asked last; null for Various Artists or no artist. */
export function artistForm(group: Group): string | null {
  if (group.artistCredit[0]?.artistId === VARIOUS_ARTISTS_ID) return null;
  return asSent(creditOf(group)) || null;
}

/** The query forms for a release group, in the order they are asked. */
export function queryForms(group: Group): string[] {
  const various = group.artistCredit[0]?.artistId === VARIOUS_ARTISTS_ID;
  const artist = asSent(creditOf(group));
  const title = asSent(plainTitle(group.title));
  const oneShortWord = !/\s/.test(title) && title.length <= SHORT_WORD;
  return [
    ...(artist === '' ? [] : [`${artist} ${title}`]),
    ...(various || !oneShortWord ? [title] : []),
    ...(various || artist === '' ? [] : [`${artist} discography`]),
  ];
}

/** The recordings of songs kept, or being kept, from this release group. */
function keptRecordings(db: Db, groupId: string, log?: JobLog): string[] {
  return releasesOf(db, 'song', log).flatMap(({ details }) => {
    const match = details.match as Partial<Record<string, unknown>> | undefined;
    return match?.releaseGroupId === groupId && typeof match.recordingId === 'string'
      ? [match.recordingId]
      : [];
  });
}

/** The rows with what their links answered: a hash, and a torrent's files and web seed. */
function withAnswers(deps: AlbumSearchDeps, pool: readonly ProwlarrRelease[]): AlbumRow[] {
  return pool.map((release) => {
    const { link } = release.details;
    const answer = link === undefined ? undefined : deps.prowlarr.keptLink(link);
    if (answer === undefined || answer === null) return { release };
    return {
      release: { ...release, details: { ...release.details, infoHash: answer.hash } },
      files: answer.files,
      webSeed: answer.webSeed,
    };
  });
}

/**
 * The links worth asking: those of the best few FLAC single-album rows whose fit is unknown, as the
 * rows rank before any link is asked, so the same pool always names the same links.
 */
function linksWorthAsking(pool: readonly ProwlarrRelease[], album: AlbumFacts): string[] {
  return rankAlbumRows(
    pool.map((release) => ({ release })),
    album,
  )
    .filter((one) => one.facts.format === 'flac' && !one.facts.pack && one.fit === 'unknown')
    .filter((one) => one.row.links.length > 0)
    .slice(0, LINKS_ASKED)
    .flatMap((one) => one.row.links);
}

/** The first of `rows` picked, with the next few and YouTube Music's last; null for none of either. */
function pick(rows: readonly ScoredRow[], youtube: Release | null): SearchOutcome | null {
  const last = youtube === null ? [] : [youtube];
  const torrents = rows.slice(0, 1 + MAX_OTHERS).map(toRelease);
  const [release, ...others] = [...torrents, ...last];
  return release === undefined ? null : { kind: 'picked', release, others };
}

/** The release group a request is for, looked up and noted on it when it names only a page. */
async function releaseGroupOf(
  { db, match }: AlbumSearchDeps,
  { id, target }: StoredRequest,
): Promise<string | undefined> {
  const { mbid, youtubeAlbumId } = target.ids;
  if (mbid !== undefined || youtubeAlbumId === undefined) return mbid;
  const found = (await match?.(youtubeAlbumId)) ?? null;
  if (found === null) return undefined;
  const ref = {
    medium: 'album' as const,
    target: { ...target, ids: { youtubeAlbumId, mbid: found } },
  };
  return nameRequest(db, id, ref) ? found : 'joined';
}

export function albumSearch(deps: AlbumSearchDeps): MediumSteps['search'] {
  return async (request): Promise<SearchOutcome> => {
    const groupId = await releaseGroupOf(deps, request);
    // Another request turned out to be for the same album, so its people joined that one.
    if (groupId === 'joined') return { kind: 'waiting' };
    const found = groupId === undefined ? null : await deps.editions.read(groupId);
    const { ids, title, creator } = request.target;
    const youtube = async (): Promise<Release | null> =>
      (await deps.youtube?.({
        youtubeAlbumId: ids.youtubeAlbumId,
        mbid: groupId,
        title: found?.group.title ?? title,
        artist: (found === null ? creator : creditOf(found.group)) ?? undefined,
      })) ?? null;
    const none: SearchOutcome = { kind: 'none', reason: 'noRelease' };
    if (groupId === undefined || found === null) return pick([], await youtube()) ?? none;
    const target = targetEdition(found.editions, keptRecordings(deps.db, groupId, deps.log));
    if (target === null) return pick([], await youtube()) ?? none;
    const album = albumFacts(found.group, found.editions, target);

    /** YouTube Music's while there are torrents to go by, so it may be away. */
    const spareOne = () =>
      youtube().catch((err: unknown) => {
        deps.log?.error({ request: request.id, err }, 'YouTube Music not asked for an album');
        return null;
      });
    /** The clear rows of the pool picked. */
    const clearPick = async (): Promise<SearchOutcome | null> => {
      const clear = rankAlbumRows(withAnswers(deps, pool), album).filter(isClear);
      return clear.length === 0 ? null : pick(clear, await spareOne());
    };

    let asked = false;
    const pool: ProwlarrRelease[] = [];
    const last = artistForm(found.group);
    for (const query of [...queryForms(found.group), ...(last === null ? [] : [last])]) {
      if (query === last && rankAlbumRows(withAnswers(deps, pool), album).length > 0) break;
      let rows = await deps.prowlarr.kept(query);
      if (rows === null) {
        if (asked) return { kind: 'waiting' };
        rows = await deps.prowlarr.search(query);
        asked = true;
      }
      pool.push(...rows);
      const clear = await clearPick();
      if (clear !== null) return clear;

      const [link, ...links] = linksWorthAsking(pool, album).filter(
        (one) => deps.prowlarr.keptLink(one) === undefined,
      );
      if (link === undefined) continue;
      if (asked) return { kind: 'waiting' };
      await deps.prowlarr.askLink(link);
      asked = true;
      const proved = await clearPick();
      if (proved !== null) return proved;
      if (links.length > 0) return { kind: 'waiting' };
    }
    const ranked = rankAlbumRows(withAnswers(deps, pool), album);
    if (ranked.length === 0) return pick([], await youtube()) ?? none;
    const spare = await spareOne();
    if (ranked.every((one) => one.facts.pack)) {
      const found = pick(
        ranked.filter((one) => one.alive < 2),
        spare,
      );
      if (found !== null) return found;
    }
    const offered = ranked.slice(0, MAX_CANDIDATES - (spare === null ? 0 : 1)).map(toRelease);
    return { kind: 'choose', candidates: spare === null ? offered : [...offered, spare] };
  };
}
