/**
 * What a player passes over in an episode, for a person who may open its show: of a YouTube one what viewers marked, of
 * any other the adverts found in its file. While those are still looked for it answers 502, and a player asks again.
 * Any other item has nothing to pass over, and one the index does not hold answers 404.
 */
import { getSkips, type MediaRef, parseMediaRefKey, type Skip, type Skips } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { AdvertFinder } from '../adverts/finder.js';
import { indexedRow } from '../libraryIndex/store.js';
import { Refusal, serve } from '../route.js';
import type { Db } from '../store/connection.js';
import { feedEpisode } from '../store/feedEpisodes.js';
import { readSettings } from '../store/settings.js';
import { type Reach } from '../upstream/reach.js';
import { videoOf } from '../libraryIndex/awaited.js';
import type { VideoSkips } from '../youtube/skips.js';
import { signedIn } from './auth.js';
import { refusalFor } from '../upstream/access.js';

const none = (ref: MediaRef): Skips => ({ ref, size: null, skips: [], asks: [] });

export function skipRoutes(
  app: FastifyInstance,
  options: { db: Db; reach: Reach; skips: VideoSkips | null; adverts: AdvertFinder | null },
): void {
  const { db, reach, skips, adverts } = options;

  serve(app, getSkips, async (request, _reply, _body, { params }): Promise<Skips> => {
    const user = signedIn(request);
    const ref = parseMediaRefKey(params.ref);
    if (ref !== null && feedEpisode(db, ref) !== undefined) return none(ref);
    const row = ref === null ? undefined : indexedRow(db, ref.source, ref.id);
    if (ref === null || row === undefined) throw new Refusal('not_found');
    const video = videoOf(db, ref);
    const show = row.parentId === null ? undefined : indexedRow(db, row.source, row.parentId);
    const isPodcast = video === null && row.kind === 'episode' && show !== undefined;
    if (isPodcast ? adverts === null : video === null || skips === null) return none(ref);
    const { acting } = await reach.pickAbs(user, show ?? row).catch(refusalFor);
    if (acting === null) throw new Refusal('not_found');
    const { skips: modes } = readSettings(db, user.id);
    if (video !== null) {
      const found = await skips!.of(video, row.duration, modes).catch(refusalFor);
      return { ref, size: null, ...found };
    }
    const mode = modes.sponsor;
    if (mode === 'off') return none(ref);
    const summary = await acting.client.getItemSummary(show!.id).catch(refusalFor);
    const episodes = summary.mediaType === 'podcast' ? summary.media.episodes : [];
    const path = episodes.find(({ id }) => id === row.id)?.audioFile?.metadata?.path;
    if (path === undefined) return none(ref);
    const found = await adverts!.of(path).catch(() => null);
    if (found === null) throw new Refusal('upstream_failed');
    const parts = found.adverts.map((span): Skip => ({ kind: 'sponsor', ...span }));
    const [passed, asked] = mode === 'skip' ? [parts, []] : [[], parts];
    return { ref, size: found.size, skips: passed, asks: asked };
  });
}
