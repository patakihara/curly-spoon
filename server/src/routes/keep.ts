/**
 * Keeping a song from YouTube Music: `POST /keep {ref}`. `requests/songs/keep.ts` says how; a ref that
 * is no song of YouTube Music's answers 404.
 */
import { keepSong } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { Wake } from '../requests/job.js';
import { Refusal, serve } from '../route.js';
import { signedIn } from './auth.js';
import { requestDoor, type RequestDoorDeps } from '../requests/ask.js';
import { songKeeper } from '../requests/songs/keep.js';

export function keepRoutes(app: FastifyInstance, deps: RequestDoorDeps & { wake: Wake }): void {
  const { viewOf } = requestDoor(deps);
  const keep = songKeeper(deps);

  serve(app, keepSong, async (request, _reply, { ref }) => {
    if (ref.source !== 'ytmusic') throw new Refusal(404, 'not_found');
    return viewOf(await keep(signedIn(request).id, ref.id));
  });
}
