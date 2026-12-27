/**
 * Deletes a show from Audiobookshelf, its files with it, once its last follower unsubscribed. It goes a day
 * after (`LEFT_FOR_MS`), so following it again within that keeps everything. `left_shows` (migration 76)
 * holds the shows somebody left with no follower behind; one that never had any is not there, and stays.
 *
 * A show anyone follows again leaves the table, and so does one somebody listens to in Audiobookshelf
 * without following it here: a person who has not unfollowed it, or an account that is nobody's here.
 * That is asked of Audiobookshelf last thing before a delete, and a failure to answer deletes nothing.
 */
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { AbsProvisioner } from '../adapters/audiobookshelf/provision.js';
import { emptyCounts, indexedRow, removeItem } from '../libraryIndex/store.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import { unfollowed } from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { findLinkByUpstreamUser } from '../store/upstreamLinks.js';

/** How long a show nobody follows is kept. */
export const LEFT_FOR_MS = 24 * 3_600_000;
const LOOK_EVERY_MS = 3_600_000;

export interface LeftShowsDeps {
  db: Db;
  abs: Pick<AbsProvisioner, 'accounts' | 'listenerProgress' | 'showEpisodes' | 'deleteShow'>;
  now: () => number;
  log: JobLog & { info: JobLog['error'] };
}

/** Whether somebody listens to the show in Audiobookshelf and has not unfollowed it here. */
async function hasListener({ db, abs }: LeftShowsDeps, show: MediaRef): Promise<boolean> {
  const episodes = new Set((await abs.showEpisodes(show.id)).map(({ id }) => id));
  const active = new Set((await abs.accounts()).filter((a) => !a.disabled).map(({ id }) => id));
  const listeners = (await abs.listenerProgress())
    .filter(({ userId, episodeId }) => active.has(userId) && episodes.has(episodeId))
    .map(({ userId }) => userId);
  return [...new Set(listeners)].some((account) => {
    const link = findLinkByUpstreamUser(db, 'abs', account);
    return link === null || !unfollowed(db, link.userId, show);
  });
}

/** One look: deletes each show left a day ago that nobody has come back to. */
export async function deleteLeftShows(deps: LeftShowsDeps): Promise<void> {
  const { db, abs, now, log } = deps;
  const due = z.array(z.string()).parse(
    db
      .prepare(`SELECT item_id FROM left_shows WHERE source = 'abs' AND left_at <= ?`)
      .pluck()
      .all(now() - LEFT_FOR_MS),
  );
  const isFollowed = (id: string) =>
    db.prepare(`SELECT 1 FROM library_claims WHERE source = 'abs' AND item_id = ?`).get(id) !==
    undefined;
  const settle = (id: string) =>
    db.prepare(`DELETE FROM left_shows WHERE source = 'abs' AND item_id = ?`).run(id);
  for (const id of due) {
    const show: MediaRef = { source: 'abs', id };
    try {
      if (isFollowed(id) || indexedRow(db, 'abs', id)?.kind !== 'show') {
        settle(id);
        continue;
      }
      if (await hasListener(deps, show)) {
        settle(id);
        log.info({ show: id }, 'A show nobody follows stays: somebody listens to it');
        continue;
      }
      // Asking takes a while, in which somebody may have followed it.
      if (isFollowed(id)) continue;
      await abs.deleteShow(id);
      db.transaction(() => {
        removeItem(db, 'abs', id, emptyCounts());
        settle(id);
      })();
      log.info({ show: id }, 'A show its last follower left was deleted');
    } catch (err) {
      log.error({ show: id, err }, 'A show nobody follows could not be deleted');
    }
  }
}

/** Looks every hour; answers what stops it. Off with no provisioning key, or while the index is not kept. */
export function startLeftShows(
  config: { index: { everyMinutes: number } },
  { abs, ...deps }: Omit<LeftShowsDeps, 'abs' | 'now'> & { abs: LeftShowsDeps['abs'] | null },
): () => void {
  if (abs === null || config.index.everyMinutes === 0) return () => undefined;
  return scheduleJob(
    {
      name: 'left-shows',
      everyMs: LOOK_EVERY_MS,
      run: () => deleteLeftShows({ ...deps, abs, now: Date.now }),
    },
    deps.log,
  );
}
