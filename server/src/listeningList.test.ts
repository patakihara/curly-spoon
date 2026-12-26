/**
 * The listening list as what keeps a book's queue going, through the real server as `runsServer.ts` plays
 * it: the recorded books of one series, the recorded four-file book and a copy of it, and numbered shows.
 */
import type { Following, ListDetail, ListSummary, MediaRef } from '@auralis/schema';
import { describe, expect, it, vi } from 'vitest';
import { itemSummarySchema } from './adapters/audiobookshelf/schemas.js';
import type { Recording } from './adapters/http/recording.js';
import { DAY, ep, kara, LENGTH, range, type Setup, X, Y } from './adapters/http/runsServer.js';
import { abs, bookRef, chapters, json, ref } from './adapters/http/sessionsServer.js';
import { absTree } from './libraryIndex/rows.js';
import { applyTree, emptyCounts } from './libraryIndex/store.js';
import { listAhead } from './lists/listening.js';
import { dropHeld, keepHeld } from './store/heldProgress.js';
import { LISTENING_LIST_NAME } from './store/lists.js';
import { Reads } from './queues/bookmarks.js';
import { keepPlayed } from './store/played.js';

const [first, second] = (['series-book-1', 'series-book-2'] as const).map(abs) as [
  Recording,
  Recording,
];
const bookOf = (recording: Recording) => itemSummarySchema.parse(json(recording));
/** A recorded book as its chapters are asked for, which answers its length besides. */
function read(recording: Recording, id = bookOf(recording).id): Recording {
  const book = json(recording) as { media: { chapters: { end: number }[] } };
  const duration = book.media.chapters.at(-1)!.end;
  const body = { json: { ...book, media: { ...book.media, duration } } };
  const { request, response } = recording;
  return {
    ...recording,
    request: { ...request, path: `/api/items/${id}`, query: { expanded: '1' } },
    response: { ...response, body },
  };
}
const COPY = 'book-copy';
const [one, two] = [first, second].map((r) => ref('abs', bookOf(r).id)) as [MediaRef, MediaRef];
const copy = ref('abs', COPY);
const LAST_OF_ONE = 9;
const LAST_OF_TWO = 12;
const start = (n: number) => Math.ceil(chapters[n]!.start * 1000);

type Kara = Awaited<ReturnType<typeof kara>>;

/** kara, with books one and two of a series, and a copy of the short book beside it. */
async function books(setup: Setup = {}) {
  const recordings = [
    read(first),
    read(second),
    read(abs('multi-detail'), COPY),
    ...(setup.recordings ?? []),
  ];
  const k = await kara({ ...setup, recordings });
  const copied = { ...structuredClone(bookOf(abs('multi-detail'))), id: COPY };
  for (const book of [bookOf(first), bookOf(second), copied]) {
    applyTree(k.db, absTree(book), 1, emptyCounts());
  }
  const asks = <T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: object) =>
    k.ok<T>(k.call('kara-laptop', method, url, body));
  const lists = async () =>
    (await asks<{ lists: ListSummary[] }>('GET', '/api/lists')).lists.filter(
      ({ kind }) => kind === 'listening',
    );
  const setItems = (id: string, ...refs: MediaRef[]) =>
    asks<ListDetail>('PUT', `/api/lists/${id}/items`, { refs });
  const make = async (...refs: MediaRef[]) => {
    k.clock.now += 1;
    const body = { kind: 'listening', name: 'Mine' };
    const { id } = await asks<ListDetail>('POST', '/api/lists', body);
    await setItems(id, ...refs);
    return id;
  };
  /** What the list that feeds autoplay holds, by the store: also what a page leaves out. */
  const listed = async () => {
    const [list] = await lists();
    if (list === undefined) return null;
    const rows = k.db.prepare(
      'SELECT upstream_id AS id FROM list_items WHERE list_id = ? ORDER BY ord',
    );
    return (rows.all(list.id) as { id: string }[]).map(({ id }) => id);
  };
  const picks = (device = 'phone') =>
    k.stored(`kara-${device}`).autoplay.spoken?.picks.map((p) => [p.ref.id, p.chapter ?? null]);
  /** Waits until `device` would go on with `first`, by itself, after what is queued. */
  const goesOnWith = (next: [MediaRef, number | null] | null, device = 'phone') =>
    vi.waitFor(() =>
      expect(picks(device)?.[0]).toEqual(next === null ? undefined : [next[0].id, next[1]]),
    );
  /** Goes on to the last chapter of the book playing, and hears it to its end. */
  const finish = async (device = 'phone') => {
    const { current } = k.stored(`kara-${device}`).queues.spoken;
    const last = { [one.id]: LAST_OF_ONE, [two.id]: LAST_OF_TWO }[current!.ref.id] ?? 3;
    while (k.on(device)!.chapter !== last) {
      if (k.stored(`kara-${device}`).queues.spoken.user.length === 0) await k.picks(device);
      await k.next(device);
    }
    const { duration } = k.db
      .prepare('SELECT duration FROM index_items WHERE upstream_id = ?')
      .get(current!.ref.id) as { duration: number };
    const { itemId } = k.on(device)!;
    const ms = Math.floor(duration * 1000) - 500;
    await k.does(device, { type: 'position', itemId, ms, listened: 1, paused: false });
  };
  /** Hears the book that plays to its end, and answers what plays then, once autoplay has it. */
  const ends = async (next: [MediaRef, number | null] | null, device = 'phone') => {
    await finish(device);
    await goesOnWith(next, device);
    await k.next(device);
    const now = k.on(device);
    return now === null ? null : [now.ref, now.chapter ?? null];
  };
  return Object.assign(k, {
    asks,
    lists,
    make,
    setItems,
    listed,
    picked: picks,
    goesOnWith,
    finish,
    bookEnds: ends,
  });
}
type Books = Awaited<ReturnType<typeof books>>;

/** Hears `seconds` of the book playing in reports of a minute, each as it happens. */
async function hears(k: Kara, seconds: number, device = 'phone') {
  for (let left = seconds; left > 0; left -= 60) {
    const listened = Math.min(60, left);
    k.clock.now += (listened - 1) * 1000;
    const { itemId } = k.on(device)!;
    await k.does(device, { type: 'position', itemId, ms: 5000, listened, paused: false });
  }
}

const styles = ['youtube', 'spotify', 'auralis'] as const;

describe.each(styles)('[M2.layers/d] what follows a finished book, in %s style', (style) => {
  it('is the top of the listening list, then the next on it, each finished one passed over', async () => {
    const k = await books({ style });
    const id = await k.make(two, copy);
    await k.press(bookRef);
    expect(await k.bookEnds([two, 0])).toEqual([two, 0]);
    expect(await k.bookEnds([copy, 0])).toEqual([copy, 0]);
    // Crossed off, not taken off.
    const { items } = await k.asks<ListDetail>('GET', `/api/lists/${id}`);
    expect(items.map((item) => [item.ref, item.finished])).toEqual([
      [two, true],
      [copy, false],
    ]);
    expect(await k.bookEnds(null)).toBeNull();
  });

  it('plays from where the person is in it', async () => {
    const k = await books({ style });
    await k.make(copy);
    await k.press(copy, 'laptop');
    await k.next('laptop');
    const { itemId } = k.on('laptop')!;
    const ms = start(1) + 9000;
    await k.does('laptop', { type: 'position', itemId, ms, listened: 9, paused: true });
    await k.press(one);
    await k.finish();
    await k.goesOnWith([copy, 1]);
    const ahead = (await k.session('kara-phone')).upcoming;
    expect(ahead.map(({ ref: { id }, chapter }) => [id, chapter])).toEqual([
      [COPY, 1],
      [COPY, 2],
      [COPY, 3],
    ]);
    expect(ahead[0]!.startAt).toBe(ms / 1000);
    expect(ahead[1]!.startAt).toBeCloseTo(chapters[2]!.start, 2);
    await k.next();
    const { currents } = await k.session('kara-phone');
    expect(currents.spoken).toMatchObject({ ref: copy, chapter: 1, startAt: ms / 1000 });
  });

  it('is a show on it as its run: the episode it was left in, from there, then its next', async () => {
    const k = await books({ style });
    await k.make(ref('abs', X), two);
    await k.press(4);
    await k.hear(600);
    await k.press(bookRef);
    // In Auralis style the show would keep going itself.
    k.change('kara-phone', (s) => ({
      ...s,
      queues: { ...s.queues, spoken: { ...s.queues.spoken, going: null } },
    }));
    expect(await k.bookEnds([ep(4), null])).toEqual([ep(4), null]);
    expect((await k.session('kara-phone')).currents.spoken?.startAt).toBe(600);
    expect(k.runs()).toEqual([[4, 'newer']]);
    expect(await k.played(2)).toEqual([5, 6]);
    expect(k.all()).toEqual({ n: 1 });
  });

  it('is, with all on it finished, the next in the series', async () => {
    const k = await books({ style });
    await k.make(one, copy, ref('abs', Y));
    const at = k.clock.now - DAY;
    const finished = [copy.id, ...range(1, 10).map((n) => ep(n, Y).id)].map((id) => ({ id, at }));
    keepPlayed(k.db, k.userId, 'abs', finished);
    await k.press(copy);
    await k.finish();
    await k.press(one);
    expect(await k.bookEnds([two, 0])).toEqual([two, 0]);
  });

  it('is never the book that just ended, though it tops the list unfinished', async () => {
    const k = await books({ style });
    await k.make(one, copy);
    await k.press(one);
    for (let n = 0; n < LAST_OF_ONE; n += 1) await k.next();
    expect(k.on()).toMatchObject({ ref: one, chapter: LAST_OF_ONE });
    await k.goesOnWith([copy, 0]);
  });
});

describe('[M2.layers/d] a show on the listening list never begun', () => {
  it('starts from the top of its page, going the way that is sorted', async () => {
    const k = await books({ sort: 'newest' });
    await k.make(ref('abs', X));
    await k.press(bookRef);
    expect(await k.bookEnds([ep(20), null])).toEqual([ep(20), null]);
    expect(k.runs()).toEqual([[20, 'older']]);
    expect(await k.played(2)).toEqual([19, 18]);
  });
});

describe('[M2.layers/d] which list feeds autoplay, and what of it', () => {
  it('is the oldest listening list, whatever others hold', async () => {
    const k = await books();
    await k.make(copy);
    const other = await k.make(two);
    await k.press(one);
    await k.finish();
    await k.goesOnWith([copy, 0]);
    // The other feeds it once the first is gone.
    const [list] = await k.lists();
    await k.asks('DELETE', `/api/lists/${list!.id}`);
    expect((await k.lists()).map(({ id }) => id)).toEqual([other]);
    await k.goesOnWith([two, 0]);
  });

  it('passes over what cannot play, gone from the library or never there, and keeps it on', async () => {
    const k = await books();
    const id = await k.make(two, copy);
    k.db.prepare('DELETE FROM index_items WHERE upstream_id = ?').run(two.id);
    const insert = 'INSERT INTO list_items (list_id, ord, source, upstream_id) VALUES (?, 9, ?, ?)';
    k.db.prepare(insert).run(id, 'abs', 'only-requested');
    await k.press(bookRef);
    await k.finish();
    await k.goesOnWith([copy, 0]);
    expect(await k.listed()).toEqual([two.id, COPY, 'only-requested']);
  });

  it('passes over a book in a library the person may not open, unless Auralis plays it for them', async () => {
    const me = abs('me');
    const { permissions } = json(me) as { permissions: object };
    const closed = {
      ...(json(me) as object),
      permissions: { ...permissions, accessAllLibraries: false },
      librariesAccessible: ['theirs'],
    };
    const recordings = [{ ...me, response: { ...me.response, body: { json: closed } } }];
    for (const household of [false, true]) {
      const k = await books({ recordings, household });
      const id = await k.make();
      const insert =
        'INSERT INTO list_items (list_id, ord, source, upstream_id) VALUES (?, ?, ?, ?)';
      for (const [ord, { id: book }] of [two, copy].entries()) {
        k.db.prepare(insert).run(id, ord, 'abs', book);
      }
      k.db.prepare("UPDATE index_items SET library_id = 'theirs' WHERE upstream_id = ?").run(COPY);
      await k.press(bookRef);
      await k.finish();
      await k.goesOnWith([household ? two : copy, 0]);
    }
  });

  it('passes over what the queue holds already', async () => {
    const k = await books();
    await k.make(copy, two);
    await k.press(bookRef);
    await k.queue(copy, 'end');
    await k.queue(one, 'end');
    await k.goesOnWith([two, 0]);
  });

  it('is no part of what follows a podcast', async () => {
    const k = await books({ heard: range(1, 19) });
    await k.make(copy);
    await k.press(20);
    await k.hear(LENGTH - 1);
    k.clock.now += 3 * 60_000;
    await k.hear(LENGTH - 1);
    await k.goesOnWith(null);
    expect(await k.next()).toBeNull();
  });
});

describe('[M2.layers/d] a podcast that keeps going, in Auralis style', () => {
  it('is in the way of the list, until it has nothing left', async () => {
    const k = await books({ style: 'auralis', count: 5 });
    await k.make(copy);
    await k.press(4);
    await k.press(bookRef);
    await k.finish();
    await k.goesOnWith([ep(5), null]);
    keepPlayed(k.db, k.userId, 'abs', [{ id: ep(5).id, at: k.clock.now + 1000 }]);
    keepPlayed(
      k.db,
      k.userId,
      'abs',
      range(1, 4).map((n) => ({ id: ep(n).id, at: k.clock.now })),
    );
    k.clock.now += 3 * 60_000;
    await k.finish();
    await k.goesOnWith([copy, 0]);
  });

  it('is in no one’s way in the older styles', async () => {
    const k = await books({ style: 'spotify' });
    await k.make(copy);
    await k.press(4);
    await k.press(bookRef);
    await k.finish();
    await k.goesOnWith([copy, 0]);
  });
});

describe('[M2.layers/d] a book heard for ten minutes', () => {
  it('joins the top of the list, not a second before', async () => {
    const k = await books();
    await k.make(copy, two);
    await k.press(one);
    await hears(k, 599);
    expect(await k.listed()).toEqual([COPY, two.id]);
    await hears(k, 1);
    expect(await k.listed()).toEqual([one.id, COPY, two.id]);
  });

  it('has a list made for it when there is none', async () => {
    const k = await books();
    await k.press(one);
    await hears(k, 540);
    expect(await k.lists()).toEqual([]);
    await hears(k, 120);
    expect((await k.lists()).map(({ name, count }) => [name, count])).toEqual([
      [LISTENING_LIST_NAME, 1],
    ]);
    expect(LISTENING_LIST_NAME).toBe('Listening list');
    // It is theirs like any other: they may rename it, and it goes on feeding autoplay.
    expect(await k.listed()).toEqual([one.id]);
  });

  it('moves to the top when it is on it already, and is there once', async () => {
    const k = await books();
    await k.make(copy, one, two);
    await k.press(one);
    await hears(k, 600);
    expect(await k.listed()).toEqual([one.id, COPY, two.id]);
  });

  it('joins once in a run: put lower, or taken off, it stays so', async () => {
    const k = await books();
    const id = await k.make(copy);
    await k.press(one);
    await hears(k, 600);
    await k.setItems(id, copy, one);
    await hears(k, 600);
    expect(await k.listed()).toEqual([COPY, one.id]);
    await k.setItems(id, copy);
    await hears(k, 1200);
    expect(await k.listed()).toEqual([COPY]);
  });

  it('joins again in another run', async () => {
    const k = await books();
    const id = await k.make(copy);
    await k.press(one);
    await hears(k, 600);
    await k.setItems(id, copy);
    await k.does('phone', { type: 'add', refs: [{ ref: one }], how: 'now', from: 4_000_000 });
    expect(k.all(one.id)).toEqual({ n: 2 });
    await hears(k, 600);
    expect(await k.listed()).toEqual([one.id, COPY]);
  });

  it('stays off when it was taken off before that, in this run', async () => {
    const k = await books();
    const id = await k.make(one, copy);
    await k.press(one);
    await hears(k, 300);
    await k.setItems(id, copy);
    await hears(k, 600);
    expect(await k.listed()).toEqual([COPY]);
  });

  it('is so by all the person’s devices together', async () => {
    const k = await books();
    await k.press(one);
    await hears(k, 300);
    await k.press(one, 'laptop');
    await hears(k, 240, 'laptop');
    expect(await k.lists()).toEqual([]);
    await hears(k, 60, 'laptop');
    expect(await k.listed()).toEqual([one.id]);
    expect(k.all(one.id)).toEqual({ n: 1 });
  });

  it('is a book, never a podcast', async () => {
    const k = await books();
    await k.press(4);
    await k.hear(1200);
    await k.hear(1200);
    expect(await k.lists()).toEqual([]);
  });

  it('is so by what was listened to, not by a seek', async () => {
    const k = await books();
    await k.press(one);
    k.clock.now += 20_000;
    const { itemId } = k.on()!;
    await k.does('phone', { type: 'position', itemId, ms: 1_700_000, listened: 20, paused: false });
    expect(await k.lists()).toEqual([]);
  });

  it('joins with autoplay off, when nothing is picked', async () => {
    const k = await books();
    await k.make(copy);
    await k.ok(k.call('kara-phone', 'PUT', '/api/settings', { autoplay: { spoken: false } }));
    await k.press(one);
    await hears(k, 600);
    expect(await k.listed()).toEqual([one.id, COPY]);
    await k.finish();
    expect(await k.next()).toBeNull();
  });

  it('joins no full list, whose entries are the person’s', async () => {
    const k = await books();
    const id = await k.make();
    const insert =
      "INSERT INTO list_items (list_id, ord, source, upstream_id) VALUES (?, ?, 'abs', ?)";
    for (const n of range(1, 1000)) k.db.prepare(insert).run(id, n, `book-${n}`);
    await k.press(one);
    await hears(k, 660);
    expect(await k.listed()).toHaveLength(1000);
    expect(await k.listed()).not.toContain(one.id);
  });
});

describe('[M2.layers/d] what counts as listened', () => {
  const told = (k: Books, listened: number, at?: number, device = 'phone') =>
    k.does(device, {
      type: 'position',
      itemId: k.on(device)!.itemId,
      ms: 5000,
      listened,
      paused: false,
      ...(at === undefined ? {} : { at }),
    });

  it('is no more than there was time for since the device last told of it', async () => {
    const k = await books();
    await k.press(one);
    await told(k, 100_000);
    k.clock.now += 60_000;
    await told(k, 100_000);
    expect(await k.lists()).toEqual([]);
  });

  it('is so for a book it plays on in after a day too, by when it was played', async () => {
    const k = await books();
    await k.press(one);
    await hears(k, 60);
    await k.press(4);
    k.clock.now += DAY;
    await k.press(one);
    await told(k, 100_000);
    expect(await k.lists()).toEqual([]);
  });

  it('is so for a play the server planned, reported to it', async () => {
    const k = await books();
    const plan = await k.play('kara-phone', bookRef);
    k.clock.now += 15_000;
    const { playId } = plan.progressTarget;
    const report = { playId, seq: 0, position: 30, listened: 100_000, paused: false };
    await k.ok(k.call('kara-phone', 'POST', '/api/progress', report));
    expect(await k.lists()).toEqual([]);
    for (const seq of range(1, 40)) {
      k.clock.now += 15_000;
      const more = { playId, seq, position: 30 + seq, listened: 15, paused: false };
      await k.ok(k.call('kara-phone', 'POST', '/api/progress', more));
    }
    expect(await k.listed()).toEqual([bookRef.id]);
  });

  it('counts what a device that was away listened to, however late it tells of it', async () => {
    const heard = { type: 'position', ms: 5000, paused: false } as const;
    const itemId = '00000000-0000-4000-8000-00000000000a';
    const started = { type: 'started', itemId, ref: one, chapter: 0 } as const;
    /** kara's phone goes away; a day later her laptop plays a minute of the book. */
    const away = async () => {
      const k = await books();
      await k.press(bookRef);
      const then = k.clock.now + 1000;
      k.clock.now += DAY;
      await k.press(one, 'laptop');
      await hears(k, 60, 'laptop');
      return { k, then };
    };

    // As one long listen, told with its start; and in parts, each on its own.
    const whole = await away();
    const long = { ...heard, itemId, listened: 560 };
    await whole.k.does(
      'phone',
      { ...started, at: whole.then },
      { ...long, at: whole.then + 560_000 },
    );
    expect(await whole.k.listed()).toEqual([one.id]);

    const { k, then } = await away();
    await k.does('phone', { ...started, at: then });
    const part = { ...heard, itemId, listened: 280 };
    await k.does('phone', { ...part, at: then + 280_000 });
    expect(await k.lists()).toEqual([]);
    await k.does('phone', { ...part, at: then + 560_000 });
    expect(await k.listed()).toEqual([one.id]);
  });

  it('counts it too when another device began the book since, and the parts come one by one', async () => {
    const k = await books();
    const then = k.clock.now;
    k.clock.now += DAY;
    await k.press(one, 'laptop');
    await hears(k, 60, 'laptop');
    await k.does('phone', { type: 'add', refs: [{ ref: one }], how: 'now', at: then });
    const { itemId } = k.on()!;
    const part = { type: 'position', itemId, ms: 5000, listened: 280, paused: false } as const;
    await k.does('phone', { ...part, at: then + 280_000 });
    expect(await k.lists()).toEqual([]);
    await k.does('phone', { ...part, at: then + 560_000 });
    expect(await k.listed()).toEqual([one.id]);
    expect(k.all(one.id)).toEqual({ n: 1 });
  });

  it('is no more than there was time for in a late report either, in a run long begun', async () => {
    const k = await books();
    await k.press(one, 'laptop');
    k.clock.now += DAY;
    const then = k.clock.now;
    k.clock.now += DAY;
    await hears(k, 60, 'laptop');
    // Played and told of while away: the phone alone says when that began, and when it told last.
    const itemId = '00000000-0000-4000-8000-00000000000a';
    const told = { type: 'position', itemId, ms: 5000, listened: 100_000, paused: false } as const;
    await k.does(
      'phone',
      { type: 'started', itemId, ref: one, chapter: 0, at: then },
      { ...told, at: then + 60_000 },
    );
    expect(await k.lists()).toEqual([]);
    await k.does('phone', { ...told, at: then + 120_000 });
    await k.does('phone', { ...told, at: then + 180_000 });
    expect(await k.lists()).toEqual([]);
    // Pressed there it is where the laptop left it, later than any of this.
    const add = { type: 'add' as const, refs: [{ ref: one }], how: 'now' as const };
    await k.does('phone', { ...add, at: then + 240_000 });
    const again = { ...told, itemId: k.on()!.itemId };
    await k.does('phone', { ...add, at: then + 300_000 }, { ...again, at: then + 301_000 });
    expect(await k.lists()).toEqual([]);
  });
});

describe('[M2.layers/d] where a person is in a book on the list', () => {
  /** What the list plays, with the copy on it and an account that has them `ms` into it at `takenAt`. */
  const plays = (k: Books, ms: number, takenAt: number, finished = false) =>
    listAhead(new Reads(k.db, k.userId), k.stored('kara-laptop'), one, 5, k.clock.now, {
      plays: () => true,
      stands: () => ({ ms, takenAt, finished }),
    });

  it('is by the newest of what the account says and what Auralis holds', async () => {
    const k = await books();
    await k.make(copy);
    const place = { position: 7, duration: 100 };
    keepHeld(k.db, k.userId, copy, place, 1000);
    expect(plays(k, 5000, 999)).toMatchObject({ book: { id: COPY }, ms: 7000 });
    expect(plays(k, 5000, 1001)).toMatchObject({ book: { id: COPY }, ms: 5000 });
    expect(plays(k, 5000, 1001, true)).toBeNull();
    expect(plays(k, 5000, 999, true)).toMatchObject({ ms: 7000 });
  });

  it('is at its end once it was heard there, though the account does not say so yet', async () => {
    const k = await books();
    await k.make(copy);
    await k.press(copy);
    await k.finish();
    dropHeld(k.db, k.userId, copy);
    expect(plays(k, 5000, k.clock.now - 1)).toBeNull();
    expect(plays(k, 5000, k.clock.now + 1)).toMatchObject({ ms: 5000 });
  });
});

describe('[M2.layers/d] what a device goes on with is worked out anew', () => {
  it('on both devices as the list is edited, playing on as they were', async () => {
    const k = await books();
    const id = await k.make(copy);
    await k.press(one);
    await k.finish();
    await k.press(bookRef, 'laptop');
    await k.finish('laptop');
    for (const device of ['phone', 'laptop']) await k.goesOnWith([copy, 0], device);
    const was = ['phone', 'laptop'].map((device) => k.stored(`kara-${device}`));
    const same = () => {
      for (const { deviceId, rev, queues, active } of was) {
        const device = deviceId === was[0]!.deviceId ? 'phone' : 'laptop';
        expect(k.stored(`kara-${device}`)).toMatchObject({ rev, queues, active });
      }
    };
    await k.setItems(id, two, copy);
    for (const device of ['phone', 'laptop']) await k.goesOnWith([two, 0], device);
    await k.setItems(id);
    await k.goesOnWith([two, 0]);
    await k.goesOnWith(null, 'laptop');
    await k.asks('POST', `/api/lists/${id}/items`, { ref: copy });
    for (const device of ['phone', 'laptop']) await k.goesOnWith([copy, 0], device);
    same();
  });

  it('once a book is finished on another device, and once one joins', async () => {
    const k = await books();
    await k.make(copy, two);
    await k.press(bookRef);
    await k.finish();
    await k.goesOnWith([copy, 0]);
    await k.press(copy, 'laptop');
    await k.finish('laptop');
    await k.goesOnWith([two, 0]);
    await k.press(one, 'laptop');
    await hears(k, 600, 'laptop');
    await k.goesOnWith([one, 0]);
    expect(k.on()).toMatchObject({ ref: bookRef });
  });
});

describe('[M2.layers/d] what a page and a player are told follows a book', () => {
  const following = async (k: Books, { id }: MediaRef) =>
    (
      await k.ok<Following>(k.call('kara-phone', 'GET', `/api/items/abs:${id}/following`))
    ).items.map((card) => card.ref);

  it('is the list’s first unfinished, a show’s episodes, else the series', async () => {
    const k = await books({ style: 'auralis' });
    expect(await following(k, one)).toEqual([two]);
    const id = await k.make(one, copy);
    expect(await following(k, one)).toEqual([copy]);
    expect(await following(k, copy)).toEqual([one]);
    await k.setItems(id, ref('abs', X), copy);
    expect((await following(k, one)).slice(0, 2)).toEqual([ep(1), ep(2)]);
    await k.press(ep(3, Y));
    await k.press(ref('abs', Y));
    expect((await following(k, one))[0]).toEqual(ep(4, Y));
    await k.press(one);
    await k.ok(k.call('kara-phone', 'PUT', '/api/settings', { autoplay: { spoken: false } }));
    expect(await following(k, one)).toEqual([]);
  });

  it('is named to the released app as what it plays next: a book, or an episode', async () => {
    const k = await books();
    const id = await k.make(one);
    expect((await k.play('kara-phone', bookRef)).next).toEqual(one);
    await k.setItems(id, ref('abs', X));
    await k.goesOnWith([ep(1), null]);
    expect((await k.play('kara-phone', bookRef)).next).toEqual(ep(1));
  });

  it('plays on a player that went on to it while offline, from the chapter it told of', async () => {
    const k = await books();
    await k.make(copy);
    await k.press(one);
    await k.finish();
    await k.goesOnWith([copy, 0]);
    // The laptop's own book ended in the same batch as it began, with nothing worked out yet.
    const itemId = '00000000-0000-4000-8000-00000000000b';
    const from = 21_440_000;
    await k.does(
      'laptop',
      { type: 'add', refs: [{ ref: one }], how: 'now', from },
      { type: 'started', itemId, ref: copy, chapter: 2 },
    );
    const laptop = k.stored('kara-laptop');
    expect(k.on('laptop')).toMatchObject({ ref: copy, chapter: 2, itemId });
    expect(laptop.history.filter(({ skipped }) => skipped)).toEqual([]);
    await vi.waitFor(() => expect(k.picked('laptop')?.[0]).toEqual([COPY, 3]));
  });
});
