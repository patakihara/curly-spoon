/**
 * Browse's shelves (`GET /api/feed`): Up next and the second most recent book and show, from the
 * person's own plays on every device and their Audiobookshelf progress (home/upNext.ts). It costs
 * one Audiobookshelf `GET /api/me`: a failure of it answers 502 `upstream_failed`, and someone
 * not linked to it, or whom it turns away, gets what Auralis itself holds, or no shelves. The top of Home (`GET /api/feed/home`, home/home.ts) and what follows one episode or book
 * (`GET /api/items/{ref}/following`) is read the same way.
 */
import { getFeed, getFeedHome, getFollowing, parseMediaRefKey } from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { composeHome } from '../home/home.js';
import { composeFeed, followingOf, radioFollowing } from '../home/upNext.js';
import { indexedRow } from '../libraryIndex/store.js';
import { type ListsContext, opens, readerFor } from '../lists/reader.js';
import { Refusal, serve } from '../route.js';
import { feedEpisode } from '../store/feedEpisodes.js';
import { digestQueued, openSession, userPlays } from '../store/listeningSessions.js';
import { signedIn } from './auth.js';

export function feedRoutes(app: FastifyInstance, context: ListsContext): void {
  const reader = (request: FastifyRequest) =>
    readerFor(context, signedIn(request)).catch((error: unknown) => {
      // Audiobookshelf not finding the person's `GET /api/me` is its failure, not a missing feed.
      if (error instanceof Refusal && error.status === 404) {
        throw new Refusal(502, 'upstream_failed');
      }
      throw error;
    });

  serve(app, getFeed, async (request) => {
    const r = await reader(request);
    return {
      shelves: await composeFeed(r, userPlays(r.db, r.userId), digestQueued(r.db, r.userId)),
    };
  });

  serve(app, getFeedHome, async (request) => {
    const r = await reader(request);
    return composeHome(r, userPlays(r.db, r.userId), digestQueued(r.db, r.userId));
  });

  serve(app, getFollowing, async (request, _reply, _body, { params }) => {
    const ref = parseMediaRefKey(params.ref);
    const row = ref === null ? undefined : indexedRow(context.db, ref.source, ref.id);
    const isFromFeed = ref !== null && feedEpisode(context.db, ref) !== undefined;
    if (ref === null || (row === undefined && !isFromFeed)) throw new Refusal(404, 'not_found');
    const r = await reader(request);
    if (row !== undefined && !opens(r, row)) throw new Refusal(404, 'not_found');
    const { id, deviceId } = signedIn(request);
    const s = openSession(context.db, id, deviceId, r.now);
    if (s === null) throw new Error('invariant: a signed-in device has no listening session');
    const picked = radioFollowing(r, ref, s);
    if (picked !== null) return { items: picked };
    if (row === undefined) return { items: [] };
    return { items: await followingOf(r, row, s) };
  });
}
