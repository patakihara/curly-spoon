/**
 * What the pages have read of the songs and episodes they show, by ref: enough for a row of the queue,
 * so one put next has its row at once, before the server has answered or while it is out of reach.
 * Whatever plays as several entries, such as an album, waits for the server to say which.
 */
import {
  type ItemDetail,
  type MediaRef,
  mediaRefKey,
  type QueueType,
  type SearchResults,
  type UpcomingEntry,
} from '@auralis/schema';

/** One item as the queue shows it. */
export type Known = Pick<
  UpcomingEntry,
  'ref' | 'kind' | 'title' | 'sub' | 'duration' | 'art' | 'parent' | 'youtube'
> & {
  queue: QueueType;
};

/** The most items remembered; the page showing longest ago goes first. */
const MOST = 1_000;

const items = new Map<string, Known>();

const note = (item: Known) => {
  const key = mediaRefKey(item.ref);
  items.delete(key);
  items.set(key, item);
  if (items.size > MOST) items.delete(items.keys().next().value!);
};

export const knownItem = (ref: MediaRef): Known | null => items.get(mediaRefKey(ref)) ?? null;

const flagged = (youtube: boolean | undefined) => (youtube === undefined ? {} : { youtube });

/** Notes the songs and episodes a search found. */
export function noteSearch({ results, songs }: SearchResults): void {
  for (const { ref, kind, title, creators, parent, duration, art, youtube } of results) {
    if (kind !== 'track' && kind !== 'episode') continue;
    const song = kind === 'track';
    const sub = song ? creators.join(', ') : (parent?.title ?? '');
    const item = { ref, kind, title, sub: sub === '' ? null : sub, duration, art, parent };
    note({ ...item, queue: song ? 'music' : 'spoken', ...flagged(youtube) });
  }
  for (const { ref, kind, title, creators, duration, art, parent } of songs) {
    note({ ref, kind, title, sub: creators.join(', '), duration, art, parent, queue: 'music' });
  }
}

/** Notes the episode whose page was read. */
export function noteItem(item: ItemDetail): void {
  const { ref, kind, title, sub, duration, art, parent, youtube } = item;
  if (kind !== 'episode') return;
  note({ ref, kind, title, sub, duration, art, parent, queue: 'spoken', ...flagged(youtube) });
}
