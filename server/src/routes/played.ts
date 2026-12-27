/**
 * Marking an episode played or unplayed by hand, for the signed-in person alone. Each is told to
 * their own Audiobookshelf where it reaches the episode, else kept in Auralis (`upstream/reach.ts`),
 * and answers once that is done, so the page read next shows it. The play of it that is open on any
 * of their devices is closed first: its last report lands before the mark and never undoes it.
 * Anything but an indexed episode they may open answers 404.
 */
import {
  markPlayed,
  markUnplayed,
  mediaRefKey,
  parseMediaRefKey,
  type MediaRef,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { indexedRow } from '../libraryIndex/store.js';
import { Refusal, serve } from '../route.js';
import type { Sessions } from '../queues/sessions.js';
import type { Db } from '../store/connection.js';
import { dropHeld } from '../store/heldProgress.js';
import { dropPlayed } from '../store/played.js';
import { restartOn } from '../store/runs.js';
import { finishEpisode, isHeldHere } from '../upstream/finish.js';
import { Reach } from '../upstream/reach.js';
import type { YoutubeSync } from '../youtube/sync.js';
import { signedIn } from './auth.js';
import { refusalFor, type UpstreamAccess } from './play.js';

export function playedRoutes(
  app: FastifyInstance,
  options: {
    db: Db;
    upstreams: UpstreamAccess | null;
    /** Closes the person's plays of an item opened up to then, on every device. */
    closePlays: (userId: string, refKey: string, before: number) => Promise<void>;
    /** Whose autoplay passes over what is marked played. */
    sessions: Pick<Sessions, 'reworkAutoplay'>;
    /** Tells the person's YouTube account; null while there is none to tell. */
    youtube: Pick<YoutubeSync, 'send'> | null;
    now: () => number;
  },
) {
  const { db, closePlays, sessions, youtube, now } = options;
  const reach = new Reach(db, options.upstreams);

  /** The episode `key` names, with who acts for the person on it; its plays are closed. */
  const episodeOf = async (request: FastifyRequest, key: string) => {
    const user = signedIn(request);
    const ref = parseMediaRefKey(key);
    const row = ref === null ? undefined : indexedRow(db, ref.source, ref.id);
    if (ref?.source !== 'abs' || row?.kind !== 'episode' || row.parentId === null) {
      throw new Refusal(404, 'not_found');
    }
    const acting = await reach.pick(user, 'abs', row, true).catch(refusalFor);
    if (acting === null) throw new Refusal(404, 'not_found');
    await closePlays(user.id, mediaRefKey(ref), now()).catch((err: unknown) =>
      app.log.warn({ err, ref }, 'a play could not be closed before its episode was marked'),
    );
    return { user, ref: ref as MediaRef, row: { ...row, parentId: row.parentId }, acting };
  };

  serve(app, markPlayed, async (request, _reply, _body, { params }) => {
    const { user, ref, row, acting } = await episodeOf(request, params.ref);
    await finishEpisode(db, user.id, row, acting, now).catch(refusalFor);
    sessions.reworkAutoplay(user);
    if (row.duration !== null) youtube?.send(user.id, ref, row.duration, row.duration);
    return { ok: true };
  });

  serve(app, markUnplayed, async (request, _reply, _body, { params }) => {
    const { user, ref, row, acting } = await episodeOf(request, params.ref);
    if (!isHeldHere(ref, acting)) {
      await acting.client.markEpisodeUnplayed(row.parentId, ref.id).catch(refusalFor);
    }
    dropHeld(db, user.id, ref, now());
    dropPlayed(db, user.id, ref);
    restartOn(db, user.id, ref.id);
    sessions.reworkAutoplay(user);
    return { ok: true };
  });
}
