/**
 * What a plan plays, entry by entry: an album's songs, a book's chapters, or the one item. The
 * player tells by it which entry is heard, whether the plan runs on into what plays next, and how
 * an entry of the session's `upcoming` plays with no plan asked for.
 */
import {
  type MediaRef,
  mediaRefKey,
  type PlaybackPlan,
  type QueueItem,
  type UpcomingEntry,
} from '@auralis/schema';

/** The span of a plan one queue entry plays, in seconds from the plan's start. */
export interface Part {
  start: number;
  end: number;
  /** Whether `entry` is what this span plays. */
  plays(entry: QueueItem & { tracks?: UpcomingEntry['tracks'] }): boolean;
}

/** An entry with a way to play it. */
export type Ready = UpcomingEntry & { tracks: NonNullable<UpcomingEntry['tracks']> };

export const isReady = (entry: UpcomingEntry | undefined): entry is Ready =>
  entry !== undefined && entry.tracks !== null;

export const lengthOf = (plan: Pick<PlaybackPlan, 'tracks'> | null): number => {
  const last = plan?.tracks.at(-1);
  return last === undefined ? 0 : last.offset + last.duration;
};

const sameRef = (a: MediaRef, b: MediaRef) => mediaRefKey(a) === mediaRefKey(b);

/**
 * The parts of the plan answered for `ref`: a song to a track, and a chapter to a chapter when the
 * session queues the book by its chapters, as `current` says.
 */
export function partsOf(plan: PlaybackPlan, ref: MediaRef, current: QueueItem | null): Part[] {
  if (plan.meta.variant === 'music') {
    return plan.tracks.map(({ url, offset, duration }) => ({
      start: offset,
      end: offset + duration,
      // A song kept in the library streams as the track it was kept as, so its address says more.
      plays: (entry) =>
        entry.tracks?.[0]?.url === url ||
        url.includes(`/${mediaRefKey(entry.ref)}/`) ||
        (plan.tracks.length === 1 && sameRef(entry.ref, ref)),
    }));
  }
  if (current?.chapter === undefined || plan.chapters.length === 0) {
    return [{ start: 0, end: lengthOf(plan), plays: (e) => sameRef(e.ref, ref) }];
  }
  return plan.chapters.map(({ start, end }, chapter) => ({
    start,
    end,
    plays: (e) => sameRef(e.ref, ref) && e.chapter === chapter,
  }));
}

/** The part playing at `position`: the last one begun by then. */
export const partAt = (parts: readonly Part[], position: number): number =>
  Math.max(
    0,
    parts.findLastIndex(({ start }) => start <= position),
  );

/**
 * How `line`'s first entry plays from its own tracks, the chapters that follow it in the same book
 * with it, so that they run on without a break. It has no play on the server yet.
 */
export function planOf(line: readonly UpcomingEntry[]): { plan: PlaybackPlan; parts: Part[] } {
  const first = line[0] as Ready;
  const run: Ready[] = [first];
  for (const entry of line.slice(1)) {
    const last = run.at(-1)!;
    const follows =
      last.endAt !== undefined &&
      last.chapter !== undefined &&
      entry.chapter === last.chapter + 1 &&
      sameRef(entry.ref, last.ref);
    if (!follows || !isReady(entry)) break;
    run.push(entry);
  }
  const tracks = [...new Map(run.flatMap((e) => e.tracks).map((t) => [t.url, t])).values()];
  const { title, sub, art, parent, youtube, chapter, speed } = first;
  // The server can always say what a thing with files to play is; its schema cannot say so.
  const kind = first.kind ?? (first.queue === 'music' ? 'track' : 'book');
  const book = chapter !== undefined && sub !== null;
  let start = tracks[0]!.offset;
  const parts = run.map((entry): Part => {
    const end = entry.endAt ?? lengthOf(entry);
    const part = {
      start,
      end,
      plays: (e: QueueItem) => sameRef(e.ref, entry.ref) && e.chapter === entry.chapter,
    };
    start = end;
    return part;
  });
  return {
    plan: {
      meta: {
        kind,
        // A chapter's row is under its book's title, which is what a book's player shows.
        title: book ? sub : title,
        sub: book ? null : sub,
        art,
        parent,
        variant: first.queue,
        ...(youtube === undefined ? {} : { youtube }),
      },
      tracks,
      chapters: [],
      startAt: first.startAt,
      ...(speed === undefined ? {} : { speed }),
      progressTarget: { playId: '' },
    },
    parts,
  };
}
