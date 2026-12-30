/**
 * Following and unfollowing a podcast the household holds, for the signed-in person alone. Following
 * claims it as subscribed: it joins their library and The Digest. Unfollowing takes it out of
 * their library, The Digest and their own digests, and a play Audiobookshelf reports for them does
 * not bring it back (`store/claims.ts`); playlists keep the episodes already in them, and their
 * progress stays upstream. Neither asks any upstream, and everyone else's standing with the podcast stays;
 * once the last follower has left, a podcast nobody uses any other way goes from Audiobookshelf a day after
 * (`library/leftPodcasts.ts`). Anything but an indexed podcast answers 404. A podcast the household lacks is
 * followed by requesting it.
 */
import { followPodcast, parseMediaRefKey, unfollowPodcast, type MediaRef } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { indexedRow } from '../libraryIndex/store.js';
import { Refusal, serve } from '../route.js';
import * as claims from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { signedIn } from './auth.js';

export function subscriptionRoutes(app: FastifyInstance, options: { db: Db; now: () => number }) {
  const { db, now } = options;

  /** The indexed podcast `key` names, else 404. */
  const podcastOf = (key: string): MediaRef => {
    const ref = parseMediaRefKey(key);
    const row = ref === null ? undefined : indexedRow(db, ref.source, ref.id);
    if (ref === null || row?.kind !== 'podcast' || row.parentId !== null) {
      throw new Refusal('not_found');
    }
    return ref;
  };

  serve(app, followPodcast, async (request, _reply, _body, { params }) => {
    const user = signedIn(request);
    claims.followPodcast(db, user.id, podcastOf(params.ref), now());
    return { ok: true };
  });

  serve(app, unfollowPodcast, async (request, _reply, _body, { params }) => {
    const user = signedIn(request);
    claims.unfollowPodcast(db, user.id, podcastOf(params.ref), now());
    return { ok: true };
  });
}
