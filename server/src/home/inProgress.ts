/**
 * In Progress, the mix Auralis keeps for a person: every book and podcast they are in the middle of. That is
 * a book begun and not finished, or a podcast with something left to hear, heard within the last month and
 * not hidden from Audiobookshelf's Continue Listening. It plays as any mix does (`lists/mixes.ts`), on their own
 * runs. What is new to it comes last, so the order its titles take turns in stays.
 *
 * It is brought up to date as it is read or played, while Audiobookshelf says how they stand. A title some
 * queue played from it within the last day stays until that has moved on, as its turn is still to end.
 */
import type { MediaRef } from '@auralis/schema';
import { ranked, nextOf } from './upNext.js';
import { topLevelOf } from '../libraryIndex/store.js';
import { digestQueued, playingFrom, userPlays } from '../store/listeningSessions.js';
import { ensureInProgress, setInProgress, type StoredList } from '../store/lists.js';
import type { Reader } from '../lists/reader.js';

const DAY_MS = 24 * 60 * 60_000;
const MONTH_MS = 30 * DAY_MS;

async function inTheMiddleOf(r: Reader): Promise<string[]> {
  const { db, userId, now } = r;
  const titles: string[] = [];
  for (const heard of ranked(r, userPlays(db, userId), digestQueued(db, userId))) {
    if (heard.at < now - MONTH_MS) break;
    const next = await nextOf(r, heard);
    // A finished book's next is another book.
    if (next === null || (heard.kind === 'book' && next.id !== heard.row.id)) continue;
    titles.push(topLevelOf(db, heard.row).id);
  }
  return titles;
}

/**
 * The person's In Progress, made if they have none, and what it holds from now on where that is not what it
 * held; null for no change.
 */
export async function inProgress(
  r: Reader,
): Promise<{ list: StoredList; titles: MediaRef[] | null }> {
  const { db, userId, now } = r;
  const list = ensureInProgress(db, userId, now);
  if (r.access === null || r.kept === true || r.refused === true) return { list, titles: null };
  const found = await inTheMiddleOf(r);
  const playing = playingFrom(db, list.id, now - DAY_MS).map((ref) => topLevelOf(db, ref).id);
  const had = list.items.map(({ id }) => id);
  const stay = had.filter((id) => found.includes(id) || playing.includes(id));
  const titles = [...new Set([...stay, ...found])];
  const isSame = titles.length === had.length && titles.every((id, i) => id === had[i]);
  return { list, titles: isSame ? null : titles.map((id) => ({ source: 'abs', id })) };
}

/** Brings the person's In Progress up to date, for a play of it. */
export async function freshenInProgress(r: Reader): Promise<void> {
  const { titles } = await inProgress(r);
  if (titles !== null) setInProgress(r.db, r.userId, titles, r.now);
}
