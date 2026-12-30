/**
 * Deletes a podcast from Audiobookshelf, its files with it, once its last follower unsubscribed. It goes a day
 * after (`LEFT_FOR_MS`), so following it again within that keeps everything. `left_podcasts` (migration 76)
 * holds the podcasts somebody left with no follower behind; one that never had any is not there, and stays.
 *
 * A podcast anyone follows again leaves the table, and so do one somebody has listened to in Audiobookshelf
 * since they unfollowed it here, or never having, and one with episodes bought on Patreon, or that say
 * nothing of where they came from, which could not be had again. One still on a list, in a queue or what
 * keeps one going, or that a person who sees everyone's library has not unfollowed, waits: its day begins
 * once it no longer is. Audiobookshelf is asked last thing before a delete, and a failure
 * to answer deletes nothing.
 */
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { AbsProvisioner } from '../adapters/audiobookshelf/provision.js';
import { emptyCounts, indexedChildren, indexedRow, removeItem } from '../libraryIndex/store.js';
import type { JobLog, ServerJob } from '../jobs/schedule.js';
import { unfollowedSince } from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { isInUse } from '../store/inUse.js';
import { findLinkByUpstreamUser } from '../store/upstreamLinks.js';
import { isPatreonAddress } from '../stubs/format.js';
import { channelOfItem } from '../libraryIndex/youtube.js';

/** How long a podcast nobody follows is kept. */
export const LEFT_FOR_MS = 24 * 3_600_000;
const LOOK_EVERY_MS = 3_600_000;
/** One the index has not held for this long since is taken for gone. */
const GONE_AFTER_MS = 7 * LEFT_FOR_MS;
/** A play that ended as somebody unfollowed may tell its place this much later. */
const PLAYED_OUT_MS = 2 * 60_000;

export interface LeftPodcastsDeps {
  db: Db;
  abs: Pick<AbsProvisioner, 'accounts' | 'listenerProgress' | 'podcastEpisodes' | 'deletePodcast'>;
  now: () => number;
  log: JobLog & { info: JobLog['error'] };
}

/** Whether somebody listens to the podcast in Audiobookshelf, and not only from before they unfollowed it. */
async function hasListener({ db, abs }: LeftPodcastsDeps, podcast: MediaRef): Promise<boolean> {
  const active = new Set((await abs.accounts()).filter((a) => !a.disabled).map(({ id }) => id));
  return (await abs.listenerProgress()).some(({ userId, podcastId, updatedAt }) => {
    if (podcastId !== podcast.id || !active.has(userId)) return false;
    const link = findLinkByUpstreamUser(db, 'abs', userId);
    if (link === null || updatedAt === null) return true;
    return !unfollowedSince(db, link.userId, podcast, updatedAt - PLAYED_OUT_MS);
  });
}

/**
 * Whether the podcast has episodes bought on Patreon, which may be gone when next asked for, or that may be:
 * a file Audiobookshelf has no address for. A YouTube channel's have none and can be had again.
 */
async function isBought({ db, abs }: LeftPodcastsDeps, id: string): Promise<boolean> {
  const feed = db
    .prepare(
      `SELECT value FROM index_ids WHERE source = 'abs' AND upstream_id = ? AND scheme = 'feed_url'`,
    )
    .pluck()
    .get(id) as string | undefined;
  if (feed !== undefined && isPatreonAddress(feed)) return true;
  const isChannel = channelOfItem(db, { source: 'abs', id }) !== null;
  return (await abs.podcastEpisodes(id)).some(({ enclosureUrl }) =>
    enclosureUrl === null ? !isChannel : isPatreonAddress(enclosureUrl),
  );
}

const isFollowed = (db: Db, id: string): boolean =>
  db.prepare(`SELECT 1 FROM library_claims WHERE source = 'abs' AND item_id = ?`).get(id) !==
  undefined;

/**
 * Whether the podcast or an episode of it is on a list or in a queue, or what a queue goes on
 * with, or is a person's who sees everyone's library.
 */
function isPodcastInUse(db: Db, id: string): boolean {
  const episodes = indexedChildren(db, { source: 'abs', id }).map((episode) => episode.id);
  return (
    isInUse(db, [id, ...episodes], ['listed', 'queued', 'going', 'picked']) ||
    db
      .prepare(
        `SELECT 1 FROM user_settings WHERE show_everyone = 1 AND user_id NOT IN
           (SELECT user_id FROM podcast_unfollows WHERE source = 'abs' AND item_id = ?)`,
      )
      .get(id) !== undefined
  );
}

/** One look: deletes each podcast left a day ago that nobody has come back to. */
export async function deleteLeftPodcasts(deps: LeftPodcastsDeps): Promise<void> {
  const { db, abs, now, log } = deps;
  const left = z
    .array(z.object({ id: z.string(), leftAt: z.number() }))
    .parse(
      db
        .prepare(`SELECT item_id AS id, left_at AS leftAt FROM left_podcasts WHERE source = 'abs'`)
        .all(),
    );
  const stillUsed = db.prepare(
    `UPDATE left_podcasts SET left_at = ? WHERE source = 'abs' AND item_id = ?`,
  );
  const settle = (id: string) =>
    db.prepare(`DELETE FROM left_podcasts WHERE source = 'abs' AND item_id = ?`).run(id);
  for (const { id, leftAt } of left) {
    const podcast: MediaRef = { source: 'abs', id };
    try {
      if (isFollowed(db, id)) {
        settle(id);
        continue;
      }
      if (indexedRow(db, 'abs', id)?.kind !== 'podcast') {
        if (leftAt <= now() - GONE_AFTER_MS) settle(id);
        continue;
      }
      if (isPodcastInUse(db, id)) {
        stillUsed.run(now(), id);
        continue;
      }
      if (leftAt > now() - LEFT_FOR_MS) continue;
      if ((await isBought(deps, id)) || (await hasListener(deps, podcast))) {
        settle(id);
        log.info(
          { podcast: id },
          'A podcast nobody follows stays: it is listened to, or was bought',
        );
        continue;
      }
      // Asking takes a while, in which somebody may have come back to it. From here on it is not found, so
      // nobody follows or plays what is going; if it cannot be deleted, the next index pass brings it back.
      const isLeft = db.transaction(() => {
        if (isFollowed(db, id) || isPodcastInUse(db, id)) return false;
        removeItem(db, 'abs', id, emptyCounts());
        return true;
      })();
      if (!isLeft) continue;
      await abs.deletePodcast(id);
      settle(id);
      log.info({ podcast: id }, 'A podcast its last follower left was deleted');
    } catch (err) {
      log.error({ podcast: id, err }, 'A podcast nobody follows could not be deleted');
    }
  }
}

/**
 * Looks every hour, first an hour after start. Null while it is off: with no provisioning key, or while the
 * index is not kept.
 */
export function leftPodcastsJob(
  config: { index: { everyMinutes: number } },
  { abs, ...deps }: Omit<LeftPodcastsDeps, 'abs' | 'now'> & { abs: LeftPodcastsDeps['abs'] | null },
): ServerJob | null {
  if (abs === null || config.index.everyMinutes === 0) return null;
  let isStart = true;
  return {
    name: 'left-podcasts',
    everyMs: LOOK_EVERY_MS,
    run: async () => {
      if (!isStart) await deleteLeftPodcasts({ ...deps, abs, now: Date.now });
      isStart = false;
    },
  };
}
