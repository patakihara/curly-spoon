/**
 * Listening sessions, for the signed-in person's own device only: a session is read whole, with
 * what plays next, and changed by commands alone. The session list shows only the caller's own
 * devices, so another person's device is never reachable.
 */
import { getSession, listSessions, sendCommands } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { Sessions } from '../queues/sessions.js';
import { serve } from '../route.js';
import { signedIn } from './auth.js';

export function sessionRoutes(app: FastifyInstance, { sessions }: { sessions: Sessions }): void {
  serve(app, listSessions, (request) => ({ sessions: sessions.list(signedIn(request)) }));

  serve(app, getSession, (request) => sessions.view(signedIn(request)));

  serve(app, sendCommands, async (request, _reply, body) => {
    const caller = signedIn(request);
    const results = await sessions.apply(caller, body);
    return { session: await sessions.view(caller, { kept: true }), results };
  });
}
