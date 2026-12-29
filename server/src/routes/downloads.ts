/**
 * What a device needs to keep a book or an episode and play it offline: `GET /api/downloads/{ref}`, the files,
 * chapters and place that a plan of it would name (`play.ts`), without opening a play. A plan makes the item the
 * device's current one and closes what it plays, which a download must not. The files themselves come from
 * `GET /api/media/{ref}/tracks/{n}`, a YouTube episode's straight from YouTube while Audiobookshelf has none, and
 * one a radio named from its show's feed.
 */
import { type Download, getDownload, mediaRefKey, parseMediaRefKey } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import { SUPPORTED_MIME_TYPES } from '../adapters/audiobookshelf/schemas.js';
import { cutTo, shownChapters } from '../chapters/kept.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { Refusal, serve } from '../route.js';
import type { Db } from '../store/connection.js';
import { feedEpisode, seeFeedEpisode } from '../store/feedEpisodes.js';
import { heldOf } from '../store/heldProgress.js';
import { speedOf } from '../store/speeds.js';
import { Reach, withHeld } from '../upstream/reach.js';
import { awaitedVideo, renamedRef } from '../youtube/awaited.js';
import { youtubeFlag } from '../youtube/flag.js';
import { artOf } from './art.js';
import { signedIn } from './auth.js';
import { refusalFor, type UpstreamAccess } from './play.js';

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
      throw new Refusal(422, 'unsupported_format');
    }
    const offset = startOffset ?? end;
    end = offset + duration;
    return { url: `/api/media/${key}/tracks/${n}`, mime, duration, offset };
  });
  if (tracks.length === 0) throw new Refusal(404, 'not_found');
  return tracks;
}

export function downloadRoutes(
  app: FastifyInstance,
  { db, upstreams, now }: { db: Db; upstreams: UpstreamAccess | null; now: () => number },
): void {
  const reach = new Reach(db, upstreams);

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
    const summary = await abs.getItemSummary(show.id);
    const episodes = summary.mediaType === 'podcast' ? summary.media.episodes : [];
    const episode = episodes.find(({ id }) => id === row.id);
    if (!episode?.audioFile) throw new Refusal(404, 'not_found');
    const { mimeType, duration } = episode.audioFile;
    const tracks = tracksOf(key, [{ mime: mimeType, duration: duration ?? row.duration }]);
    return { ...names, tracks, chapters: cutTo(episode.chapters ?? [], tracks[0]!.duration) };
  };

  serve(app, getDownload, async (request, _reply, _body, { params }): Promise<Download> => {
    const user = signedIn(request);
    const asked = parseMediaRefKey(params.ref);
    const ref = asked && renamedRef(db, asked);
    const fromFeed = ref && feedEpisode(db, ref);
    if (fromFeed) {
      seeFeedEpisode(db, ref.id, now());
      const key = mediaRefKey(ref);
      const { title, showTitle: sub, mime, duration } = fromFeed;
      const held = heldOf(db, user.id, ref);
      const speed = speedOf(db, user.id, ref);
      const ms = Math.round((held?.finished ? 0 : (held?.position ?? 0)) * 1000);
      return {
        ref,
        meta: { title, sub, art: artOf(db, ref), variant: 'spoken' },
        tracks: tracksOf(key, [{ mime, duration }]),
        chapters: [],
        ...(speed === undefined ? {} : { speed }),
        ...(held === undefined ? {} : { place: { ms, takenAt: held.updatedAt } }),
      };
    }
    const row = ref?.source === 'abs' ? indexedRow(db, 'abs', ref.id) : undefined;
    const show =
      row?.kind === 'episode' && row.parentId ? indexedRow(db, 'abs', row.parentId) : null;
    if (!ref || row === undefined || (row.kind !== 'book' && !show)) {
      throw new Refusal(404, 'not_found');
    }
    const { acting, own } = await reach.pickAbs(user, show ?? row).catch(refusalFor);
    if (acting === null) throw new Refusal(404, 'not_found');
    const key = mediaRefKey(ref);
    const { title, sub, tracks, chapters } = await (
      show ? episodeOf(acting.client, row, show, key) : bookOf(acting.client, row, key)
    ).catch(refusalFor);
    const last = tracks[tracks.length - 1]!;
    const standing = withHeld(db, user.id, own, reach.household('abs') !== null)?.standing(ref.id);
    const at = standing?.finished ? 0 : (standing?.progress ?? 0) * (last.offset + last.duration);
    const speed = speedOf(db, user.id, ref);
    return {
      ref,
      meta: {
        title,
        sub,
        art: artOf(db, show ? { source: 'abs', id: show.id } : ref),
        variant: 'spoken',
        ...youtubeFlag(db, ref),
      },
      tracks,
      chapters,
      ...(speed === undefined ? {} : { speed }),
      ...(standing?.updatedAt
        ? { place: { ms: Math.round(at * 1000), takenAt: standing.updatedAt } }
        : {}),
    };
  });
}
