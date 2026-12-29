/**
 * Browse's recommendations (`GET /api/feed/shelves`), composed from the pool its job filled (recommend/), and
 * what the person played most (`GET /api/feed/top`). What of the household's books they have begun is asked of
 * their own Audiobookshelf, at most once a minute; while it does not say in time, none of those is featured.
 */
import { getFeedShelves, getFeedTop, HomeRowId } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { within } from '../catalogues/within.js';
import { accessOf } from '../listening/place.js';
import type { StoredRow } from '../libraryIndex/store.js';
import { composeBrowse } from '../recommend/compose.js';
import { topPlayed } from '../home/top.js';
import { serve } from '../route.js';
import { Reads } from '../runs/follow.js';
import type { Db } from '../store/connection.js';
import { playedOf } from '../store/played.js';
import type { User } from '../store/users.js';
import type { Reach } from '../upstream/reach.js';
import { signedIn } from './auth.js';

/** How long the shelves wait for what the person's own account says. */
const ACCOUNT_LIMIT_MS = 2_000;

export function browseRoutes(
  app: FastifyInstance,
  options: { db: Db; reach: Reach; now: () => number },
): void {
  const { db, reach, now } = options;

  /** Whether a book of the household's is one the person can play and has neither begun nor finished. */
  const newTo = async (user: User): Promise<(book: StoredRow) => boolean> => {
    const none = () => false;
    if (reach.isCutOff(user, 'abs')) return none;
    const asked = reach.ownAbs(user, 'tap').catch(() => undefined);
    const own = await within(
      asked,
      ACCOUNT_LIMIT_MS,
      new AbortController().signal,
      () => undefined,
    );
    const access =
      own === undefined
        ? null
        : accessOf(new Reads(db, user.id), own, reach.household('abs') !== null);
    if (access === null) return none;
    const begun = new Set([...access.begun, ...playedOf(db, user.id, 'abs')]);
    return ({ id, libraryId }) => {
      const { progress, finished } = access.standing(id);
      return access.open(libraryId) && !begun.has(id) && progress === null && !finished;
    };
  };

  serve(app, getFeedShelves, async (request) => {
    const user = signedIn(request);
    return {
      ...composeBrowse(db, user.id, now(), await newTo(user)),
      // What was begun comes first, then music, then the rest.
      rows: HomeRowId.options,
    };
  });

  serve(app, getFeedTop, async (request, _reply, _body, { query }) =>
    topPlayed(db, signedIn(request).id, query.period, now()),
  );
}
