/**
 * Browse's recommendations (`GET /api/feed/shelves`), composed from the pool its job filled (recommend/), and
 * what the person played most (`GET /api/feed/top`). What of the household's books they have begun is as
 * their own Audiobookshelf said last, for whatever asked it; until it has, none of those is featured.
 */
import { getFeedShelves, getFeedTop, HomeRowId } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { OwnBooks } from '../catalogues/books.js';
import { accessOf } from '../listening/place.js';
import { composeBrowse } from '../recommend/compose.js';
import { topPlayed } from '../home/top.js';
import { serve } from '../route.js';
import { Reads } from '../runs/follow.js';
import type { Db } from '../store/connection.js';
import { playedOf } from '../store/played.js';
import type { User } from '../store/users.js';
import type { Reach } from '../upstream/reach.js';
import { signedIn } from './auth.js';

export function browseRoutes(
  app: FastifyInstance,
  options: { db: Db; reach: Reach; now: () => number },
): void {
  const { db, reach, now } = options;

  /** How they stand with the household's books; null while their own account has not said. */
  const ownBooks = (user: User): OwnBooks | null => {
    const own = reach.lastAbs(user);
    const isSilent = own === undefined && reach.own(user).abs !== null;
    if (isSilent || reach.isCutOff(user, 'abs')) return null;
    const isHousehold = reach.household('abs') !== null;
    const access = accessOf(new Reads(db, user.id), own ?? null, isHousehold);
    if (access === null) return null;
    const begun = new Set([...access.begun, ...playedOf(db, user.id, 'abs')]);
    return {
      plays: ({ libraryId }) => access.open(libraryId),
      begun: ({ id }) => {
        const { progress, finished } = access.standing(id);
        return begun.has(id) || progress !== null || finished;
      },
    };
  };

  serve(app, getFeedShelves, (request) => {
    const user = signedIn(request);
    return {
      ...composeBrowse(db, user.id, now(), ownBooks(user)),
      // What was begun comes first, then music, then the rest.
      rows: HomeRowId.options,
    };
  });

  serve(app, getFeedTop, async (request, _reply, _body, { query }) =>
    topPlayed(db, signedIn(request).id, query.period, now()),
  );
}
