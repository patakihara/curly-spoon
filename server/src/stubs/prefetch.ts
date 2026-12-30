/**
 * The episodes each person is about to reach, ported from the old reconciler (`get_prefetch_paths`).
 * A stub's first read waits for the whole download, long enough for a player moving on to it by
 * itself to give up, so those next in line are filled beforehand.
 */
import type { HeldEpisode, ListenerProgress } from '../adapters/audiobookshelf/provision.js';

export const PREFETCH_AHEAD = 3;
const ACTIVE_MS = 14 * 24 * 3600 * 1000;

/**
 * For each person and each podcast they listened to in the last 14 days: the first unfinished episodes
 * from the one they last played, that one and 3 after it, oldest first; then the newest unfinished
 * one, where Audiobookshelf's Android app goes on. As Audiobookshelf's paths, each once.
 */
export function upcoming(
  podcasts: readonly { readonly episodes: readonly HeldEpisode[] }[],
  progress: readonly ListenerProgress[],
  now: number,
): string[] {
  const byUser = new Map<string, Map<string, ListenerProgress>>();
  for (const row of progress) {
    const rows = byUser.get(row.userId) ?? new Map<string, ListenerProgress>();
    byUser.set(row.userId, rows.set(row.episodeId, row));
  }
  const paths = new Set<string>();
  for (const { episodes } of podcasts) {
    const dated = episodes
      .flatMap((e) => (e.publishedAt === null ? [] : [{ ...e, publishedAt: e.publishedAt }]))
      .sort((a, b) => a.publishedAt - b.publishedAt);
    for (const rows of byUser.values()) {
      const playedAt = (e: HeldEpisode) => rows.get(e.id)?.updatedAt ?? -Infinity;
      const last = dated.reduce<(typeof dated)[number] | undefined>(
        (best, e) => (playedAt(e) > (best ? playedAt(best) : -Infinity) ? e : best),
        undefined,
      );
      if (last === undefined || now - playedAt(last) > ACTIVE_MS) continue;
      const unfinished = dated.filter((e) => rows.get(e.id)?.isFinished !== true);
      const next = unfinished
        .filter((e) => e.publishedAt >= last.publishedAt)
        .slice(0, PREFETCH_AHEAD + 1);
      for (const { path } of [...next, ...unfinished.slice(-1)]) if (path !== null) paths.add(path);
    }
  }
  return [...paths];
}
