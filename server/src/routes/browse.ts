/** Browse's recommendations (`GET /api/feed/shelves`), composed from the pool its job filled (browse/). */
import { getFeedShelves } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { composeBrowse } from '../browse/compose.js';
import { serve } from '../route.js';
import type { Db } from '../store/connection.js';
import { signedIn } from './auth.js';

export function browseRoutes(app: FastifyInstance, options: { db: Db; now: () => number }): void {
  serve(app, getFeedShelves, async (request) => ({
    shelves: composeBrowse(options.db, signedIn(request).id, options.now()),
  }));
}
