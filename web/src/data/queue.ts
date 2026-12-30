import { mediaRefKey, type QueueType, type QueueViewItem, type SessionView } from '@auralis/schema';
import { type QueueData } from '../generated/pages/Queue';
import { restOf, unshown } from '../player/line';
import { clock, span } from './format';

/**
 * The queue page's data: the queue the controls drive (`GET /api/sessions/this`), what played,
 * what plays now and what plays next, then autoplay's picks. When the session moves over to
 * the other queue after the current item (`switchAfterCurrent`), up next runs on into that queue,
 * its first entry marked where playback moves over, and this queue's rest follows, marked where it
 * waits. Autoplay's picks stand under the mix, digest or radio that keeps the queue going, by its name, a
 * radio's being its song's: they are its coming turns, which a tap goes on to, passing over those before,
 * and which nothing moves or removes.
 * What played lists only that queue's own plays, each naming what it was, those skipped among
 * them: a row has no way to say one was. Entries carry no art yet, so each row draws
 * its art's fallback.
 */

/** Each queue's name, as the page's switch names it. */
export const QUEUES: QueueData['queues'] = [
  { key: 'music', label: 'Music' },
  { key: 'spoken', label: 'Spoken' },
];

const NOUN: Record<QueueType, [string, string]> = {
  music: ['song', 'songs'],
  spoken: ['item', 'items'],
};

const labelOf = (type: QueueType) => QUEUES.find((q) => q.key === type)?.label ?? type;

/** A row of up next; the canvas's type holds only the mixes its samples show. */
type Row = QueueData['items'][number];

const named = ({ title, sub, duration }: Pick<QueueViewItem, 'title' | 'sub' | 'duration'>) => ({
  title,
  sub: sub ?? '',
  time: duration === null ? '' : clock(duration),
  image: '',
});

const rowOf = (entry: QueueViewItem): Row => ({ id: entry.itemId, ...named(entry) }) as Row;

/** The page's data with nothing queued: the controls' queue named, every list empty. */
export function emptyQueue(active: QueueType): QueueData {
  return {
    context: `${labelOf(active)} queue`,
    queues: QUEUES,
    queue: active,
    played: [],
    items: [],
    autoplay: { title: '', items: [] },
  };
}

/** The session as the page shows it, by the queue the controls drive. */
export function queueData(session: SessionView): QueueData {
  const active = session.queues[session.active];
  const then =
    session.switchAfterCurrent === null ? null : session.queues[session.switchAfterCurrent];
  const own = restOf(active);
  // The picks follow the queue that plays last.
  const { going } = then ?? active;
  const other = then === null ? [] : [...(then.current ? [then.current] : []), ...restOf(then)];
  const next: Row[] = [
    ...other.map((entry, i) =>
      i === 0 && then !== null
        ? ({
            ...rowOf(entry),
            handoff: `Then the ${labelOf(then.type).toLowerCase()} queue`,
          } as Row)
        : rowOf(entry),
    ),
    ...own.map((entry, i) =>
      i === 0 && other.length > 0
        ? ({
            ...rowOf(entry),
            waiting: `Waiting in the ${labelOf(active.type).toLowerCase()} queue`,
          } as Row)
        : rowOf(entry),
    ),
  ];
  const upNext = [...other, ...own];
  const [one, many] = NOUN[active.type];
  const more = unshown(active) + (then === null ? 0 : unshown(then));
  const count = upNext.length + more;
  // How long the entries not shown last is not known.
  const total = more > 0 ? 0 : upNext.reduce((sum, entry) => sum + (entry.duration ?? 0), 0);
  const context =
    upNext.length === 0
      ? `${labelOf(active.type)} queue`
      : `${labelOf(active.type)} queue · ${count} ${count === 1 ? one : many}` +
        (total > 0 ? `, ${span(total)}` : '');
  return {
    context,
    queues: QUEUES,
    queue: active.type,
    played: active.played
      .filter((entry) => entry.queue === active.type)
      .map((entry) => ({
        id: `played-${entry.seq}`,
        ref: mediaRefKey(entry.ref),
        ...named(entry),
      })),
    items: [
      ...(active.current ? [{ ...rowOf(active.current), current: true } as Row] : []),
      ...next,
    ],
    autoplay: {
      title: (going === null || going.kind === 'podcast' ? null : going.title) ?? '',
      items: session.upcoming.filter((e) => e.autoplay).map(rowOf),
    },
  };
}
