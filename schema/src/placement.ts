/**
 * Where an added item lands in a queue, in each queue style, and the ids a whole thing's entries go
 * under. Pure, and the only copy in TypeScript: the server's engine and the web's player both use it,
 * so a player that is offline puts an item where the server will.
 */
import type { MediaRef } from './play.js';
import type { QueueStyle } from './sessions.js';

/**
 * A queue's lists, in the order they play: `user`, what plays right after the current item; `context`,
 * what the queue plays from; `line`, what is lined up after that.
 */
export type QueueList = 'user' | 'context' | 'line';

/**
 * Where in a list: before everything in it, right after the entries put there with Play next that it
 * begins with, or after everything. An older Play next deeper in the list, as a change of style leaves
 * one, draws nothing behind it.
 */
export type QueueSpot = 'first' | 'afterNext' | 'end';

export interface Placement {
  list: QueueList;
  at: QueueSpot;
  /** What the queue played from, as far as it has not played, gives way to it; what was added stays. */
  replaces?: true;
}

/** Added with Play, Play next or Play last. */
export type AddedWith = 'now' | 'next' | 'end';

type Table = Record<AddedWith, { single: Placement; whole: Placement }>;

const FIRST: Placement = { list: 'user', at: 'first' };
const LAST: Placement = { list: 'user', at: 'end' };

const TABLE: Record<QueueStyle, Table> = {
  youtube: {
    now: { single: FIRST, whole: { ...FIRST, replaces: true } },
    next: { single: FIRST, whole: FIRST },
    end: { single: LAST, whole: LAST },
  },
  spotify: {
    now: { single: FIRST, whole: { list: 'context', at: 'first' } },
    next: { single: FIRST, whole: FIRST },
    end: { single: LAST, whole: LAST },
  },
  auralis: {
    now: { single: FIRST, whole: { list: 'context', at: 'first', replaces: true } },
    next: {
      single: { list: 'user', at: 'afterNext' },
      whole: { list: 'line', at: 'afterNext' },
    },
    end: { single: { list: 'line', at: 'end' }, whole: { list: 'line', at: 'end' } },
  },
};

/**
 * Where an item lands: a whole thing (an album, a playlist, a book, or several loose songs or episodes
 * added at once) or a single one. With `now` its first entry plays, and this is where the rest of it
 * goes; a single thing has no rest, so nothing moves. An episode played now from its podcast's page is a
 * `whole` in this: it has no rest, and `replaces` is about what it takes the place of.
 */
export const placement = (style: QueueStyle, how: AddedWith, whole: boolean): Placement =>
  TABLE[style][how][whole ? 'whole' : 'single'];

/** The index in `list` a spot is at. */
export function indexAt(list: readonly { asked?: 'next' | 'last' }[], at: QueueSpot): number {
  if (at === 'first') return 0;
  const other = at === 'end' ? -1 : list.findIndex(({ asked }) => asked !== 'next');
  return other === -1 ? list.length : other;
}

/**
 * The ids the entries of a command's things go under, in their order: the command's id with its last
 * 48 bits changed by a hash of the entry's ref, its chapter and how many of the same came before it.
 * Any player works them out as the server does, with no crypto call, which a browser lacks over plain
 * HTTP. They come from what an entry is, not from where it stands, so a playlist edited meanwhile
 * never has an id name another song.
 */
export function entryIds(
  commandId: string,
  entries: readonly { ref: MediaRef; chapter?: number | undefined }[],
): string[] {
  const seen = new Map<string, number>();
  return entries.map(({ ref, chapter }) => {
    const what = `${ref.source}:${ref.id}:${chapter ?? ''}`;
    const before = seen.get(what) ?? 0;
    seen.set(what, before + 1);
    return changedBy(commandId, `${what}:${before}`);
  });
}

/**
 * The id of the `n`th group a command brings, from 0: the command's own for the first, which is all an
 * `add` of one thing has, and for the others that changed by a hash of `group:<n>`, as an entry's is.
 */
export const groupId = (commandId: string, n = 0): string =>
  n === 0 ? commandId.toLowerCase() : changedBy(commandId, `group:${n}`);

/** `commandId` with its last 48 bits changed by a hash of `text`. */
function changedBy(commandId: string, text: string): string {
  const id = commandId.toLowerCase();
  const [high, low] = hash(text);
  return id.slice(0, 24) + hex(parseInt(id.slice(24, 28), 16) ^ high, 4) + hex(tail(id) ^ low, 8);
}

const tail = (id: string) => parseInt(id.slice(28), 16);
const hex = (n: number, digits: number) => (n >>> 0).toString(16).padStart(digits, '0');

/** 48 bits of `text`'s UTF-16 units, as 16 and 32: two 32-bit multiply-and-xor hashes, mixed. */
function hash(text: string): [high: number, low: number] {
  let a = 0x811c9dc5;
  let b = 0x41c6ce57;
  for (let at = 0; at < text.length; at += 1) {
    a = Math.imul(a ^ text.charCodeAt(at), 0x9e3779b1);
    b = Math.imul(b ^ text.charCodeAt(at), 0x5f356495);
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
  b = Math.imul(b ^ (b >>> 16), 0x85ebca6b) ^ Math.imul(a ^ (a >>> 13), 0xc2b2ae35);
  return [b >>> 16, a >>> 0];
}
