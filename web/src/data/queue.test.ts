import {
  type QueueType,
  QueueView,
  type QueueViewItem,
  type SessionView,
  type UpcomingEntry,
} from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { emptyQueue, QUEUES, queueData } from './queue';

let n = 0;
const entry = (title: string, duration: number | null = 240): QueueViewItem => ({
  itemId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  ref: { source: 'abs', id: title.toLowerCase().replaceAll(' ', '-') },
  title,
  sub: 'Rosa Elin',
  duration,
});

const view = (type: QueueType, over: Partial<QueueView>): QueueView =>
  QueueView.parse({
    type,
    current: null,
    position: null,
    user: [],
    context: null,
    line: [],
    going: null,
    groups: [],
    more: { user: 0, context: 0, line: 0 },
    digest: null,
    rev: 3,
    autoplay: null,
    played: [],
    ...over,
  });

const played = (seq: number, queue: QueueType, title: string) => ({
  seq,
  queue,
  ref: { source: 'abs' as const, id: `item-${seq}` },
  playedAt: seq,
  title,
  sub: null,
  duration: null,
});

const listed = (item: QueueViewItem): UpcomingEntry => ({
  ...item,
  queue: 'music',
  art: null,
  autoplay: false,
  startAt: 0,
  tracks: null,
});

const session = ({
  music = {},
  spoken = {},
  ...over
}: Partial<Omit<SessionView, 'queues'>> & {
  music?: Partial<QueueView>;
  spoken?: Partial<QueueView>;
}): SessionView => ({
  person: 'kara',
  rev: 3,
  style: 'spotify',
  active: 'music',
  switchAfterCurrent: null,
  switchAtEnd: null,
  shuffle: false,
  repeat: 'off',
  currents: { music: null, spoken: null },
  upcoming: [],
  ...over,
  queues: { music: view('music', music), spoken: view('spoken', spoken) },
});

const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

describe('[M1.shell] the queue page from GET /api/sessions/this', () => {
  it('shows what plays now, then your queue and what is left of playing-from as up next', () => {
    const now = entry('Femininomenon', 219);
    const data = queueData(
      session({
        music: {
          current: now,
          user: [entry('Red Wine Supernova', 193)],
          context: {
            group: 'g1',
            from: { kind: 'album', ref: { source: 'abs', id: 'album' }, title: 'An Album' },
            items: [entry('After Midnight', 254)],
          },
        },
      }),
    );
    expect(data.queue).toBe('music');
    expect(data.queues).toEqual(QUEUES);
    expect(data.items[0]).toEqual({
      id: now.itemId,
      title: 'Femininomenon',
      sub: 'Rosa Elin',
      time: '3:39',
      image: '',
      current: true,
    });
    expect(titles(data.items.slice(1))).toEqual(['Red Wine Supernova', 'After Midnight']);
    expect(data.context).toBe('Music queue · 2 songs, 7 min');
  });

  it('[M2.layers] shows what is lined up last, and counts what the answer leaves out, its length unknown', () => {
    const data = queueData(
      session({
        music: {
          current: entry('Femininomenon'),
          user: [entry('Casual')],
          line: [entry('Pink Pony Club')],
          more: { user: 0, context: 0, line: 898 },
        },
      }),
    );
    expect(titles(data.items.slice(1))).toEqual(['Casual', 'Pink Pony Club']);
    expect(data.context).toBe('Music queue · 900 songs');
  });

  it('runs up next on into the other queue when the session moves over after the current item', () => {
    const data = queueData(
      session({
        switchAfterCurrent: 'spoken',
        music: { current: entry('Femininomenon'), user: [entry('Casual')] },
        spoken: { current: entry('Part Two', 2790), user: [entry('Part Three', 2791)] },
      }),
    );
    const next = data.items.slice(1);
    expect(titles(next)).toEqual(['Part Two', 'Part Three', 'Casual']);
    expect(next[0]).toMatchObject({ handoff: 'Then the spoken queue' });
    expect(next[2]).toMatchObject({ waiting: 'Waiting in the music queue' });
    expect(next[1]).not.toHaveProperty('handoff');
  });

  it('lists what played, newest last, by what it was, and autoplay’s picks as entries', () => {
    const pick = entry('Part Four', 60);
    const data = queueData(
      session({
        active: 'spoken',
        spoken: { current: entry('Part Two'), played: [played(4, 'spoken', 'Part One')] },
        upcoming: [listed(entry('Part Three')), { ...listed(pick), autoplay: true }],
      }),
    );
    expect(data.played).toEqual([
      { id: 'played-4', ref: 'abs:item-4', title: 'Part One', sub: '', time: '', image: '' },
    ]);
    expect(data.autoplay.items).toEqual([
      { id: pick.itemId, title: 'Part Four', sub: 'Rosa Elin', time: '1:00', image: '' },
    ]);
    expect(data.context).toBe('Spoken queue');
  });

  it('[M1.queue/e] lists what was skipped among what played, as any other row', () => {
    const data = queueData(
      session({
        music: {
          played: [
            played(1, 'music', 'A Song'),
            { ...played(2, 'music', 'B Song'), skipped: true },
          ],
        },
      }),
    );
    expect(titles(data.played)).toEqual(['A Song', 'B Song']);
  });

  it('lists only what played on the queue it shows, never the other queue’s plays', () => {
    const data = queueData(
      session({
        music: {
          played: [
            played(1, 'music', 'A Song'),
            played(2, 'spoken', 'A Chapter'),
            played(3, 'music', 'B Song'),
          ],
        },
      }),
    );
    expect(titles(data.played)).toEqual(['A Song', 'B Song']);
  });

  it('shows an empty queue named for the queue the controls drive', () => {
    expect(emptyQueue('spoken')).toEqual({
      context: 'Spoken queue',
      queues: QUEUES,
      queue: 'spoken',
      played: [],
      items: [],
      autoplay: { title: '', items: [] },
    });
  });
});
