/** How fast the signed-in person plays each book and podcast (`GET /api/speeds`, library/speeds.ts). */
import { getSpeeds } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { speedsOf } from '../library/speeds.js';
import { serve } from '../route.js';
import type { Db } from '../store/connection.js';
import { signedIn } from './auth.js';

export function speedRoutes(app: FastifyInstance, { db }: { db: Db }): void {
  serve(app, getSpeeds, (request) => ({ speeds: speedsOf(db, signedIn(request).id) }));
}
