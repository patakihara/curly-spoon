/**
 * The signed-in person's own YouTube account (`listening/youtubeSync.ts`): whether it is connected, connecting it
 * with a browser's cookies, and disconnecting it. No answer holds anything of the sign-in.
 */
import {
  deleteYoutubeAccount,
  getYoutubeAccount,
  putYoutubeAccount,
  type YoutubeAccount,
} from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { YoutubeSignedOut } from '../adapters/youtube/account.js';
import { Refusal, serve } from '../route.js';
import type { Db } from '../store/connection.js';
import { disconnectAccount, youtubeAccount } from '../store/youtubeAccounts.js';
import { YoutubeResting } from '../youtube/channels.js';
import { NoYoutubeCookies, type YoutubeSync } from '../listening/youtubeSync.js';
import { signedIn } from './auth.js';
import { refusalFor } from '../upstream/access.js';

function refusalOf(error: unknown): never {
  if (error instanceof NoYoutubeCookies) throw new Refusal(422, 'no_youtube_cookies');
  if (error instanceof YoutubeSignedOut) throw new Refusal(422, 'youtube_signed_out');
  if (error instanceof YoutubeResting) {
    const seconds = Math.max(1, Math.ceil((error.until - Date.now()) / 1000));
    throw new Refusal(503, 'youtube_resting', { 'retry-after': String(seconds) });
  }
  return refusalFor(error);
}

export function youtubeAccountRoutes(
  app: FastifyInstance,
  { db, sync }: { db: Db; sync: Pick<YoutubeSync, 'connect'> | null },
): void {
  const stateOf = (userId: string): YoutubeAccount => {
    const account = youtubeAccount(db, userId);
    return account === null
      ? { state: 'off', lastSyncedAt: null }
      : { state: account.state, lastSyncedAt: account.lastSyncedAt };
  };

  serve(app, getYoutubeAccount, (request) => stateOf(signedIn(request).id));

  serve(app, putYoutubeAccount, async (request, _reply, { cookies }) => {
    const { id } = signedIn(request);
    if (sync === null) throw new Refusal(503, 'streaming_unavailable');
    await sync.connect(id, cookies).catch(refusalOf);
    return stateOf(id);
  });

  serve(app, deleteYoutubeAccount, (request) => {
    const { id } = signedIn(request);
    disconnectAccount(db, id);
    return stateOf(id);
  });
}
