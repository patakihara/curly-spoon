/**
 * Browse's recommendations (`GET /api/feed/shelves`), composed from the pool its job filled (browse/), and
 * what the person played most (`GET /api/feed/top`).
 */
import { getFeedShelves, getFeedTop, HomeRowId } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { composeBrowse } from '../browse/compose.js';
import { topPlayed } from '../browse/top.js';
import { serve } from '../route.js';
import type { Db } from '../store/connection.js';
import { signedIn } from './auth.js';

export function browseRoutes(app: FastifyInstance, options: { db: Db; now: () => number }): void {
  serve(app, getFeedShelves, async (request) => ({
    shelves: composeBrowse(options.db, signedIn(request).id, options.now()),
    // What was begun comes first, then music, then the rest.
    rows: HomeRowId.options,
  }));

  serve(app, getFeedTop, async (request, _reply, _body, { query }) =>
    topPlayed(options.db, signedIn(request).id, query.period, options.now()),
  );
}
