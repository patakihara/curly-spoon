/**
 * The new episodes a person may be told of (`GET /api/feed/new`), for a client that notifies them: of the podcasts
 * they follow, out within the last `NEWS_DAYS` days, and since they followed the podcast, as what was there
 * then is no news. One begun or played is none either. A YouTube channel counts as one. The same
 * episodes are answered each time, so a client tells only of those it has not told of before.
 */
import { type FeedCard, NEWS_DAYS, NEWS_MAX, type NewEpisode } from '@auralis/schema';
import { episodesOut, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { opens, type Reader } from '../lists/reader.js';
import { claimsOf } from '../store/claims.js';
import { cardOf } from './upNext.js';

const DAY_MS = 24 * 60 * 60_000;

const isUntouched = ({ progress, finished }: FeedCard) => progress === null && finished !== true;

/** Newest first. */
export function newsOf(r: Reader): NewEpisode[] {
  const followedAt = new Map<string, number>();
  for (const { ref, at } of claimsOf(r.db, r.userId)) {
    if (ref.source === 'abs' && indexedRow(r.db, ref.source, ref.id)?.kind === 'show') {
      followedAt.set(ref.id, at);
    }
  }
  const span = { since: r.now - NEWS_DAYS * DAY_MS, until: r.now };
  const out = [...episodesOut(r.db, [...followedAt.keys()], span, 'newest').values()].flat();
  const isSince = (row: StoredRow) => row.publishedAt! > followedAt.get(row.parentId!)!;
  return out
    .filter((row) => isSince(row) && opens(r, row))
    .map((row) => ({ ...cardOf(r, row), publishedAt: row.publishedAt! }))
    .filter(isUntouched)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, NEWS_MAX);
}
