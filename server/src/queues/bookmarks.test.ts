import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { index, one, show1, show2, three, two } from '../adapters/http/listsServer.js';
import { episodesInOrder } from '../libraryIndex/store.js';
import { type Db, openDatabase } from '../store/connection.js';
import { chooseSort } from '../store/episodeSorts.js';
import { createList } from '../store/lists.js';
import { dropPlayed, type Finished, finishedTimes, keepPlayed } from '../store/played.js';
import {
  endRuns,
  endedOn,
  keepRun,
  openRunOn,
  openRuns,
  restartOn,
  type StoredRun,
} from '../store/runs.js';
import { upsertUser } from '../store/users.js';
import { type Beyond, episodesAhead, Reads } from './bookmarks.js';

let db: Db;
let kara: string;
let nora: string;
beforeEach(() => {
  db = openDatabase(':memory:');
  index(db);
  [kara, nora] = ['kara', 'nora'].map(
    (username) => upsertUser(db, { username, role: 'member' }).id,
  ) as [string, string];
});
afterEach(() => db.close());

const NOW = 1000;
const abs = (id: string) => ({ source: 'abs', id }) as const;
const next = (user: string, after: string, beyond: Beyond = {}, finished: Finished[] = []) =>
  episodesAhead(new Reads(db, user, finished), null, abs(after), 1, NOW, beyond)?.steps[0]
    ?.episode ?? null;

describe('[M2.sorting] the episode after one in its show', () => {
  it('is the next newer one, serial or episodic', () => {
    expect([one, two].map((e) => next(kara, e.id))).toEqual([two.id, three.id]);
    const order = episodesInOrder(db, show2.id, 'oldest');
    expect(order.length).toBeGreaterThan(2);
    expect(next(kara, order[0]!.id)).toBe(order[1]!.id);
  });

  it('after the newest, is the first from the top of the page as each person sorts it', () => {
    const order = episodesInOrder(db, show2.id, 'newest');
    chooseSort(db, kara, show2.id, 'oldest');
    expect(next(kara, order[0]!.id)).toBe(order.at(-1)!.id);
    expect(next(nora, order[0]!.id)).toBe(order[1]!.id);
  });

  it('passes over those left out, and there one finished on the upstream alone', () => {
    const order = episodesInOrder(db, show2.id, 'newest');
    const without = ({ id }: { id: string }) => id === two.id;
    expect(next(kara, one.id, { without })).toBe(three.id);
    const finished = [{ id: order[1]!.id, at: 5 }];
    expect(next(kara, order[0]!.id, {}, finished)).toBe(order[2]!.id);
    expect(next(kara, one.id, { without: () => true })).toBeNull();
  });

  it('is nothing after a row with no show, or one the index lacks', () => {
    expect(next(kara, show1.id)).toBeNull();
    expect(next(kara, 'gone')).toBeNull();
  });
});

describe('[M2.layers/c] the runs a person has', () => {
  const run = (change: Partial<StoredRun> = {}) => ({
    id: null,
    kind: 'show' as const,
    title: show1.id,
    episode: one.id,
    published: null,
    began: one.id,
    chapter: null,
    ms: 5,
    direction: 'newer' as const,
    unplayedOnly: false,
    listened: 2.5,
    listed: false,
    startedAt: 1,
    heardAt: 10,
    endedAt: null,
    ...change,
  });

  it('are kept each on its own, the one heard last first, until they end', () => {
    const first = keepRun(db, kara, run());
    const second = keepRun(db, kara, run({ episode: two.id }));
    const other = keepRun(db, nora, run({ heardAt: 50 }));
    expect(openRuns(db, kara, show1.id).map(({ id }) => id)).toEqual([second, first]);
    keepRun(db, kara, { ...openRuns(db, kara, show1.id)[1]!, heardAt: 11, ms: 9 });
    expect(openRuns(db, kara, show1.id)[0]).toEqual({ ...run({ heardAt: 11, ms: 9 }), id: first });
    endRuns(db, kara, [first, other], 20);
    expect(openRuns(db, kara, show1.id).map(({ id }) => id)).toEqual([second]);
    expect(openRuns(db, nora, show1.id)).toHaveLength(1);
    expect(endedOn(db, kara, one.id, 20)?.id).toBe(first);
    expect(endedOn(db, kara, one.id, 21)).toBeNull();
    expect(endedOn(db, nora, one.id, 0)).toBeNull();
    restartOn(db, kara, two.id);
    expect(openRuns(db, kara, show1.id)[0]!.ms).toBe(0);
    expect(openRuns(db, nora, show1.id)[0]!.ms).toBe(5);
  });

  it('are never a digest’s own, though an episode marked unplayed starts over there too', () => {
    const digest = createList(db, kara, { kind: 'digest', name: 'New' });
    const own = keepRun(db, kara, run({ endedAt: 20 }));
    const [its, over] = [run({ heardAt: 30 }), run({ endedAt: 40 })].map((r) =>
      keepRun(db, kara, r),
    );
    const mark = db.prepare('UPDATE runs SET list_id = ? WHERE id = ?');
    for (const id of [its, over]) mark.run(digest.id, id);
    expect(openRuns(db, kara, show1.id)).toEqual([]);
    expect(openRunOn(db, kara, one.id)).toBeNull();
    expect(endedOn(db, kara, one.id, 0)?.id).toBe(own);
    restartOn(db, kara, one.id);
    expect(db.prepare('SELECT position_ms AS ms FROM runs WHERE id = ?').get(its)).toEqual({
      ms: 0,
    });
  });
});

describe('[M2.layers/c] when something was last finished', () => {
  it('is the latest time told, kept until it is marked unplayed', () => {
    keepPlayed(db, kara, 'abs', [{ id: one.id, at: 0 }]);
    keepPlayed(db, kara, 'abs', [
      { id: one.id, at: 7 },
      { id: two.id, at: 5 },
    ]);
    keepPlayed(db, kara, 'abs', [{ id: one.id, at: 6 }]);
    expect(Object.fromEntries(finishedTimes(db, kara))).toEqual({ [one.id]: 7, [two.id]: 5 });
    expect(finishedTimes(db, nora).size).toBe(0);
    dropPlayed(db, kara, abs(one.id));
    expect(finishedTimes(db, kara).has(one.id)).toBe(false);
  });
});
