/**
 * Test-only: listening on the real server (`sessionsServer.ts`) as people's players do it: a show of
 * numbered episodes, the recorded one with its episodes copied, and the recorded books, played on kara's
 * phone and laptop.
 */
import type { Following, MediaRef, SessionView } from '@auralis/schema';
import { expect, vi } from 'vitest';
import type { ItemSummary } from '../audiobookshelf/schemas.js';
import { absTree } from '../../libraryIndex/rows.js';
import { applyTree, emptyCounts } from '../../libraryIndex/store.js';
import { keepPlayed } from '../../store/played.js';
import { openRuns } from '../../store/runs.js';
import type { Recording } from './recording.js';
import { ref, server, show as recordedShow } from './sessionsServer.js';

export const DAY = 24 * 60 * 60_000;
export const LENGTH = 1800;
export const X = 'show-x';
export const Y = 'show-y';
export const ep = (n: number, show = X) => ref('abs', `${show}-${n}`);
export const shows = (...ids: string[]) => ids.map((id) => ref('abs', id));
export const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, n) => from + n);

/** The recorded show with `count` episodes, each a copy of its first, a day apart. */
function numbered(id: string, count: number, order: 'serial' | 'episodic') {
  if (recordedShow.mediaType !== 'podcast') throw new Error('not a show');
  const copy = structuredClone(recordedShow) as Extract<ItemSummary, { mediaType: 'podcast' }>;
  const [first] = copy.media.episodes;
  copy.id = id;
  copy.media.episodes = range(1, count).map((n) => ({
    ...structuredClone(first!),
    id: `${id}-${n}`,
    title: `Episode ${n}`,
    season: null,
    episode: String(n),
    audioFile: { ...first!.audioFile!, duration: LENGTH },
  }));
  const publishedAt = new Map(range(1, count).map((n) => [`${id}-${n}`, n * DAY]));
  return absTree(copy, { order, publishedAt });
}

export interface Setup {
  count?: number;
  sort?: 'oldest' | 'newest';
  heard?: number[];
  style?: 'youtube' | 'spotify' | 'auralis';
  recordings?: Recording[];
  household?: boolean;
  slow?: Record<string, number>;
  autoplayWaitMs?: number;
}

/** kara with show X, its page sorted `sort` and `heard` finished a day ago, and show Y of ten. */
export async function kara(setup: Setup = {}) {
  const {
    count = 20,
    sort = 'oldest',
    heard = [],
    style = 'youtube',
    recordings = [],
    household = false,
    ...rest
  } = setup;
  const s = await server({ recordings, household, ...rest });
  const { db, clock } = s;
  const release = (n: number) =>
    applyTree(db, numbered(X, n, sort === 'oldest' ? 'serial' : 'episodic'), n, emptyCounts());
  release(count);
  applyTree(db, numbered(Y, 10, 'serial'), 1, emptyCounts());
  const { userId } = s.stored('kara-phone');
  const finished = heard.map((n) => ({ id: ep(n).id, at: clock.now - DAY }));
  keepPlayed(db, userId, 'abs', finished);
  if (style !== 'youtube') {
    await s.ok(s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: style }));
  }

  const on = (device = 'phone') => s.stored(`kara-${device}`).queues.spoken.current;
  const at = (view: SessionView) => named(view.queues.spoken.current?.ref);
  const named = (item: MediaRef | undefined) =>
    item === undefined
      ? null
      : item.id.startsWith(X)
        ? Number(item.id.slice(X.length + 1))
        : item.id.replace('show-', '');
  const tell = (device: string, ...commands: Parameters<typeof s.tell>[1][]) => {
    clock.now += 1000;
    return s.tell(`kara-${device}`, ...commands);
  };
  /** Play on an episode, or on a show. */
  const press = async (what: number | MediaRef, device = 'phone') =>
    at(
      await tell(device, {
        type: 'add',
        refs: [{ ref: typeof what === 'number' ? ep(what) : what }],
        how: 'now',
      }),
    );
  const queue = (what: MediaRef, how: 'next' | 'end' = 'next', device = 'phone') =>
    tell(device, { type: 'add', refs: [{ ref: what }], how });
  /** Listens to `seconds` of what plays, from its start or on to there. */
  const hear = async (seconds: number, device = 'phone') => {
    clock.now += seconds * 1000;
    const { itemId } = on(device)!;
    const position = { ms: seconds * 1000, listened: seconds, paused: false };
    await tell(device, { type: 'position', itemId, ...position });
  };
  const following = async (item: MediaRef, device = 'phone') => {
    const url = `/api/items/abs:${item.id}/following`;
    const { items } = await s.ok<Following>(s.call(`kara-${device}`, 'GET', url));
    return items.map((card) => named(card.ref));
  };
  /** What plays now ends, and what follows it plays. */
  const ends = async (device = 'phone') => {
    const playing = on(device)!;
    const { queues } = s.stored(`kara-${device}`);
    const { user, context, line } = queues.spoken;
    const alone = [...user, ...(context?.items ?? []), ...line].length === 0;
    if (playing.chapter === undefined) await hear(LENGTH - 1, device);
    const [named] = playing.chapter === undefined ? await following(playing.ref, device) : [];
    const now = at(await tell(device, { type: 'next' }));
    if (alone && playing.chapter === undefined) expect(now, 'following').toEqual(named ?? null);
    return now;
  };
  const played = async (count: number, device = 'phone') => {
    const said = [];
    for (let n = 0; n < count; n += 1) said.push(await ends(device));
    return said;
  };
  const runs = (title = X) =>
    openRuns(db, userId, title).map((run) => [
      run.episode === null ? run.chapter : named(ref('abs', run.episode)),
      run.direction,
    ]);
  const back = async (device = 'phone') => at(await tell(device, { type: 'back' }));
  const next = async (device = 'phone') => at(await tell(device, { type: 'next' }));
  /** Waits for what the queue of `device` autoplays to be worked out. */
  const picks = async (device = 'phone') => {
    await vi.waitFor(() => expect(s.stored(`kara-${device}`).autoplay.spoken).not.toBeNull());
    return s.stored(`kara-${device}`).autoplay.spoken!.picks.map((pick) => named(pick.ref));
  };
  const all = (title = X) =>
    db.prepare('SELECT COUNT(*) AS n FROM runs WHERE title_id = ?').get(title) as { n: number };
  return Object.assign(s, {
    userId,
    release,
    on,
    press,
    queue,
    hear,
    following,
    ends,
    played,
    runs,
    all,
    back,
    next,
    picks,
    does: tell,
  });
}
