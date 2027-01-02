/**
 * What a device needs to keep a book or an episode and play it offline: `GET /api/downloads/{ref}`, the files,
 * chapters and place that a plan of it would name (`play.ts`), without opening a play. A plan makes the item the
 * device's current one and closes what it plays, which a download must not. The files themselves come from
 * `GET /api/media/{ref}/tracks/{n}`, a YouTube episode's straight from YouTube while Audiobookshelf has none, and
 * one a radio named from its show's feed. `GET /api/downloads` names what the device's spoken queue plays next, for
 * it to keep by itself.
 */
import {
  type Download,
  getAhead,
  getDownload,
  mediaRefKey,
  parseMediaRefKey,
} from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import { SUPPORTED_MIME_TYPES } from '../adapters/audiobookshelf/schemas.js';
import { cutTo, shownChapters } from '../chapters/kept.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { Reads } from '../runs/follow.js';
import { placeOf } from '../listening/place.js';
import { Refusal, serve } from '../route.js';
import type { Db } from '../store/connection.js';
import type { FeedAudio } from '../adapters/feed/audio.js';
import { awaitedEpisode, awaitedEpisodeMeasured } from '../store/awaitedEpisodes.js';
import { feedEpisode, seeFeedEpisode } from '../store/feedEpisodes.js';
import { speedOf } from '../library/speeds.js';
import { type Reach, type Stand } from '../upstream/reach.js';
import { awaitedVideo, renamedRef } from '../libraryIndex/awaited.js';
import { feedCard, metaOf, rowCard } from '../library/cards.js';
import { signedIn } from './auth.js';
import { refusalFor } from '../upstream/access.js';
import type { Sessions } from '../queues/sessions.js';

type Kept = Pick<Download, 'tracks' | 'chapters'> & { title: string; sub: string | null };

/** Each file's type and length in order, as the tracks of `key`; 422 when the clients do not play one. */
function tracksOf(
  key: string,
  files: readonly {
    mime: string | null | undefined;
    duration?: number | null | undefined;
    startOffset?: number | undefined;
  }[],
): Download['tracks'] {
  let end = 0;
  const tracks = files.map(({ mime, duration, startOffset }, n) => {
    if (!mime || !duration || !(SUPPORTED_MIME_TYPES as readonly string[]).includes(mime)) {
      throw new Refusal('unsupported_format');
    }
    const offset = startOffset ?? end;
    end = offset + duration;
    return { url: `/api/media/${key}/tracks/${n}`, mime, duration, offset };
  });
  if (tracks.length === 0) throw new Refusal('not_found');
  return tracks;
}

/** Where a player starts it, once downloaded: over from its start once finished, and when that was. */
const placeIn = (place: Stand | null): Pick<Download, 'place' | 'finishedAt'> => {
  if (place === null || place.takenAt === 0) return {};
  const { finished, ms, takenAt } = place;
  return finished ? { place: { ms: 0, takenAt }, finishedAt: takenAt } : { place: { ms, takenAt } };
};

export function downloadRoutes(
  app: FastifyInstance,
  {
    db,
    reach,
    sessions,
    feedAudio,
    now,
  }: {
    db: Db;
    reach: Reach;
    sessions: Sessions;
    feedAudio: Pick<FeedAudio, 'measured'>;
    now: () => number;
  },
): void {
  const bookOf = async (abs: AbsClient, { id }: StoredRow, key: string): Promise<Kept> => {
    const [item, detail] = await Promise.all([abs.getItem(id), abs.getBookDetail(id)]);
    const files = item.media.tracks ?? [];
    const tracks = tracksOf(
      key,
      files.map((file) => ({ ...file, mime: file.mimeType })),
    );
    const last = tracks[tracks.length - 1]!;
    const { title, authors, chapters } = detail;
    const book = { title, duration: last.offset + last.duration, chapters };
    return {
      title,
      sub: authors.join(', ') || null,
      tracks,
      chapters: shownChapters(db, id, book),
    };
  };

  const episodeOf = async (
    abs: AbsClient,
    row: StoredRow,
    show: StoredRow,
    key: string,
  ): Promise<Kept> => {
    const names = { title: row.title, sub: show.title };
    if (awaitedVideo({ source: 'abs', id: row.id }) !== null) {
      // What YouTube sends says its own type.
      const tracks = tracksOf(key, [{ mime: 'audio/webm', duration: row.duration }]);
      return { ...names, tracks, chapters: [] };
    }
    const fed = awaitedEpisode(db, { source: 'abs', id: row.id });
    if (fed !== undefined) {
      const measured = await feedAudio.measured(fed);
      if (measured === null) throw new Refusal('unsupported_format');
      awaitedEpisodeMeasured(db, fed.id, measured);
      return { ...names, tracks: tracksOf(key, [measured]), chapters: [] };
    }
    const summary = await abs.getItemSummary(show.id);
    const episodes = summary.mediaType === 'podcast' ? summary.media.episodes : [];
    const episode = episodes.find(({ id }) => id === row.id);
    if (!episode?.audioFile) throw new Refusal('not_found');
    const { mimeType, duration } = episode.audioFile;
    const tracks = tracksOf(key, [{ mime: mimeType, duration: duration ?? row.duration }]);
    return { ...names, tracks, chapters: cutTo(episode.chapters ?? [], tracks[0]!.duration) };
  };

  serve(app, getAhead, async (request) => ({ items: await sessions.ahead(signedIn(request)) }));

  serve(app, getDownload, async (request, _reply, _body, { params }): Promise<Download> => {
    const user = signedIn(request);
    const asked = parseMediaRefKey(params.ref);
    const ref = asked && renamedRef(db, asked);
    const fromFeed = ref && feedEpisode(db, ref);
    if (fromFeed) {
      seeFeedEpisode(db, ref.id, now());
      const key = mediaRefKey(ref);
      const { mime, duration } = fromFeed;
      const speed = speedOf(db, user.id, ref);
      return {
        ref,
        meta: metaOf(feedCard(fromFeed), 'spoken'),
        tracks: tracksOf(key, [{ mime, duration }]),
        chapters: [],
        ...(speed === undefined ? {} : { speed }),
        ...placeIn(placeOf(new Reads(db, user.id), ref, { own: null })),
      };
    }
    const row = ref?.source === 'abs' ? indexedRow(db, 'abs', ref.id) : undefined;
    const show =
      row?.kind === 'episode' && row.parentId ? indexedRow(db, 'abs', row.parentId) : null;
    if (!ref || row === undefined || (row.kind !== 'book' && !show)) {
      throw new Refusal('not_found');
    }
    const { acting, own } = await reach.pickAbs(user, show ?? row).catch(refusalFor);
    if (acting === null) throw new Refusal('not_found');
    const key = mediaRefKey(ref);
    const { title, sub, tracks, chapters } = await (
      show ? episodeOf(acting.client, row, show, key) : bookOf(acting.client, row, key)
    ).catch(refusalFor);
    const place = placeOf(new Reads(db, user.id), ref, {
      own: own?.stand(ref.id) ?? null,
      chapters,
    });
    const speed = speedOf(db, user.id, ref);
    return {
      ref,
      meta: metaOf({ ...rowCard(row, show), title, sub }, 'spoken'),
      tracks,
      chapters,
      ...(speed === undefined ? {} : { speed }),
      ...placeIn(place),
    };
  });
}
