/**
 * What a player passes over in a YouTube episode, for a person who may open its show. Any other item has
 * nothing to pass over, and one the index does not hold answers 404.
 */
import { getSkips, parseMediaRefKey, type Skips } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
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

export function skipRoutes(
  app: FastifyInstance,
  options: { db: Db; reach: Reach; skips: VideoSkips | null },
): void {
  const { db, reach, skips } = options;

  serve(app, getSkips, async (request, _reply, _body, { params }): Promise<Skips> => {
    const user = signedIn(request);
    const ref = parseMediaRefKey(params.ref);
    if (ref !== null && feedEpisode(db, ref) !== undefined) return { ref, skips: [], asks: [] };
    const row = ref === null ? undefined : indexedRow(db, ref.source, ref.id);
    if (ref === null || row === undefined) throw new Refusal('not_found');
    const video = videoOf(db, ref);
    if (video === null || skips === null) return { ref, skips: [], asks: [] };
    const show = row.parentId === null ? undefined : indexedRow(db, row.source, row.parentId);
    const { acting } = await reach.pickAbs(user, show ?? row).catch(refusalFor);
    if (acting === null) throw new Refusal('not_found');
    const { skips: modes } = readSettings(db, user.id);
    return { ref, ...(await skips.of(video, row.duration, modes).catch(refusalFor)) };
  });
}
