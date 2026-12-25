/**
 * Runs through the real server: a show of numbered episodes, the recorded one with its episodes copied,
 * played on kara's phone and laptop as their players do it. What `GET /api/items/{ref}/following` names
 * is checked at every step against what then plays.
 */
import type { Feed, Following, MediaRef, PlaybackPlan, SessionView } from '@auralis/schema';
import { describe, expect, it, vi } from 'vitest';
import type { ItemSummary } from './adapters/audiobookshelf/schemas.js';
import type { Recording } from './adapters/http/recording.js';
import {
  abs,
  album,
  bookChapters,
  bookRef,
  chapters,
  json,
  lone,
  ref,
  server,
  show as recordedShow,
} from './adapters/http/sessionsServer.js';
import { absTree } from './libraryIndex/rows.js';
import { applyTree, emptyCounts } from './libraryIndex/store.js';
import { ensureTheDigest } from './store/lists.js';
import { keepPlayed } from './store/played.js';
import { openRuns } from './store/runs.js';

const DAY = 24 * 60 * 60_000;
const LENGTH = 1800;
const X = 'show-x';
const Y = 'show-y';
const ep = (n: number, show = X) => ref('abs', `${show}-${n}`);
const shows = (...ids: string[]) => ids.map((id) => ref('abs', id));
const range = (from: number, to: number) =>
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

interface Setup {
  count?: number;
  sort?: 'oldest' | 'newest';
  heard?: number[];
  style?: 'youtube' | 'spotify' | 'auralis';
  recordings?: Recording[];
  household?: boolean;
}

/** kara with show X, its page sorted `sort` and `heard` finished a day ago, and show Y of ten. */
async function kara(setup: Setup = {}) {
  const {
    count = 20,
    sort = 'oldest',
    heard = [],
    style = 'youtube',
    recordings = [],
    household = false,
  } = setup;
  const s = await server({ recordings, household });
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

describe.each(['youtube', 'spotify', 'auralis'] as const)(
  '[M2.layers/c] what follows an episode in %s style, by the owner’s own answers',
  (style) => {
    it('goes towards newer episodes while one is unplayed, however the page is sorted', async () => {
      const k = await kara({ style, sort: 'newest' });
      expect(await k.press(7)).toBe(7);
      expect(await k.played(3)).toEqual([8, 9, 10]);
      expect(k.runs()).toEqual([[10, 'newer']]);
    });

    it('plays 18, then 19 after the newest, 20, with an older run that ended at 17', async () => {
      const k = await kara({ style, sort: 'newest', heard: range(1, 16) });
      await k.press(17);
      await k.hear(LENGTH - 1);
      expect(await k.press(20)).toBe(20);
      expect(k.runs()).toEqual([
        [20, 'newer'],
        [17, 'newer'],
      ]);
      expect(await k.played(3)).toEqual([18, 19, null]);
      expect(k.all()).toEqual({ n: 2 });
    });

    it.each([
      ['newest', [19, 18]],
      ['oldest', [1, 2]],
    ] as const)('of a new show sorted %s first, plays %j after 20', async (sort, then) => {
      const k = await kara({ style, sort });
      expect(await k.press(20)).toBe(20);
      expect(await k.played(2)).toEqual(then);
    });

    it('goes on backwards to 14 on Play on the show, though 21 came out', async () => {
      const k = await kara({ style, sort: 'newest' });
      await k.press(20);
      expect(await k.played(5)).toEqual([19, 18, 17, 16, 15]);
      await k.hear(LENGTH - 1);
      k.release(21);
      expect(await k.press(ref('abs', X))).toBe(14);
      expect(await k.ends()).toBe(13);
      expect(k.runs()).toEqual([[13, 'older']]);
    });

    it('plays 13 after 12 though heard, with 1 to 40 of 300 finished; and 46 after 45', async () => {
      const k = await kara({ style, count: 300, heard: range(1, 39) });
      await k.press(40);
      await k.hear(LENGTH - 1);
      expect(await k.press(12)).toBe(12);
      expect(await k.played(2)).toEqual([13, 14]);
      expect(await k.press(45)).toBe(45);
      expect(await k.ends()).toBe(46);
      expect(k.runs()).toEqual([
        [46, 'newer'],
        [14, 'newer'],
        [40, 'newer'],
      ]);
    });
  },
);

describe('[M2.layers/c] the queue model’s podcast cases', () => {
  it('goes on with the show after an episode put next in an album', async () => {
    const k = await kara({ style: 'auralis' });
    await k.does('phone', { type: 'add', refs: [{ ref: album }], how: 'now' });
    await k.queue(ep(7));
    expect(k.runs()).toEqual([]);
    expect(await k.next()).toBe(7);
    expect(k.runs()).toEqual([]);
    expect(await k.played(2)).toEqual([8, 9]);
    expect(k.runs()).toEqual([[9, 'newer']]);
    expect(k.stored('kara-phone').queues.spoken.going).toEqual({ kind: 'show', ref: shows(X)[0] });
  });

  it('goes on with a book past an episode put next in it', async () => {
    const k = await kara({ style: 'auralis' });
    await k.press(bookRef);
    await k.queue(ep(7));
    expect(await k.next()).toBe(7);
    await k.ends();
    expect(k.on()).toMatchObject({ ref: bookRef, chapter: 1 });
    expect(k.runs()).toEqual([]);
    expect(k.runs(bookRef.id)).toEqual([[1, null]]);
  });

  it('goes on with the podcast past a book put next in it', async () => {
    const k = await kara({ style: 'auralis' });
    await k.press(4);
    await k.queue(bookRef);
    for (let n = 0; n < bookChapters; n += 1) await k.next();
    expect(k.on()).toMatchObject({ ref: bookRef, chapter: bookChapters - 1 });
    expect(await k.next()).toBe(5);
    expect(k.runs()).toEqual([[5, 'newer']]);
  });

  it('plays only the unplayed, for a run started so', async () => {
    const k = await kara({ count: 300, heard: [...range(1, 11), ...range(13, 40)] });
    await k.press(12);
    k.db.prepare('UPDATE runs SET unplayed_only = 1').run();
    await k.hear(LENGTH - 1);
    k.clock.now += 3 * 60_000;
    await k.hear(LENGTH - 1);
    await vi.waitFor(async () => expect((await k.picks())[0]).toBe(41));
    expect(await k.played(2)).toEqual([41, 42]);
  });
});

describe('[M2.layers/c] what starts, moves and ends a run', () => {
  it('goes on with the same one on Play on its episode or the next, and starts another elsewhere', async () => {
    const k = await kara();
    await k.press(4);
    await k.hear(600);
    await k.press(lone);
    await k.press(4);
    expect(k.all()).toEqual({ n: 1 });
    expect(openRuns(k.db, k.userId, X)[0]).toMatchObject({ ms: 600_000, listened: 600 });
    await k.press(5);
    expect(k.runs()).toEqual([[5, 'newer']]);
    await k.press(4);
    expect(k.runs()).toEqual([
      [4, 'newer'],
      [5, 'newer'],
    ]);
  });

  it('on the show, resumes the unfinished episode of the latest, else goes on; new, it starts from the top', async () => {
    const k = await kara({ sort: 'newest' });
    expect(await k.press(ref('abs', X))).toBe(20);
    expect(k.runs()).toEqual([[20, 'older']]);
    await k.hear(600);
    await k.press(lone);
    expect(await k.press(ref('abs', X))).toBe(20);
    expect(k.stored('kara-phone').queues.spoken.position?.ms).toBe(600_000);
    await k.hear(LENGTH - 1);
    expect(await k.press(ref('abs', X))).toBe(19);
    expect(k.all()).toEqual({ n: 1 });
  });

  it('moves with Next, Back, Forward and a jump, and makes none', async () => {
    const k = await kara();
    await k.press(4);
    await k.picks();
    expect(await k.next()).toBe(5);
    expect(await k.next()).toBe(6);
    expect(k.runs()).toEqual([[6, 'newer']]);
    expect(await k.back()).toBe(5);
    expect(k.runs()).toEqual([[5, 'newer']]);
    expect(await k.next()).toBe(6);
    expect(k.runs()).toEqual([[6, 'newer']]);
    await k.picks();
    const third = k.stored('kara-phone').autoplay.spoken!.picks[2]!;
    await k.does('phone', { type: 'jump', itemId: third.itemId });
    expect(k.runs()).toEqual([[9, 'newer']]);
    expect(k.all()).toEqual({ n: 1 });
  });

  it('is taken up again by Back to where it ended, the one that took over staying where it was', async () => {
    const k = await kara({ sort: 'newest', heard: range(1, 16) });
    await k.press(17);
    await k.hear(LENGTH - 1);
    await k.press(20);
    expect(await k.ends()).toBe(18);
    expect(k.runs()).toEqual([[18, 'newer']]);
    expect(await k.back()).toBe(20);
    expect(k.runs()).toEqual([
      [20, 'newer'],
      [18, 'newer'],
    ]);
    expect(await k.next()).toBe(18);
    expect(await k.ends()).toBe(19);
    expect(k.all()).toEqual({ n: 2 });
  });

  it('moves on to an episode queued that comes next in it, and is left by any other', async () => {
    const k = await kara();
    await k.press(4);
    await k.queue(ep(5));
    expect(await k.next()).toBe(5);
    expect(k.runs()).toEqual([[5, 'newer']]);
    await k.queue(ep(3, Y));
    expect(await k.next()).toBe('y-3');
    expect(k.runs()).toEqual([[5, 'newer']]);
    expect(k.runs(Y)).toEqual([]);
    expect(await k.ends()).toBe('y-4');
    expect(k.runs(Y)).toEqual([['y-4', 'newer']]);
  });

  it('is made by no digest and no playlist', async () => {
    const k = await kara();
    const made = async (body: object) =>
      k.ok<{ id: string }>(k.call('kara-phone', 'POST', '/api/lists', body));
    const playlist = await made({ kind: 'playlist', name: 'Some' });
    for (const n of [3, 9]) {
      const url = `/api/lists/${playlist.id}/items`;
      await k.ok(k.call('kara-phone', 'POST', url, { ref: ep(n) }));
    }
    await k.ok(k.call('kara-phone', 'POST', `/api/lists/${playlist.id}/play`, {}));
    expect(k.on()?.ref).toEqual(ep(3));
    expect(await k.next()).toBe(9);
    await k.does('phone', {
      type: 'add',
      refs: [{ ref: ep(4) }, { ref: ep(6) }],
      how: 'now',
    });
    expect(k.on()?.ref).toEqual(ep(4));
    expect(k.all()).toEqual({ n: 0 });
  });

  it('is not moved by a digest that plays what comes next in it', async () => {
    const k = await kara({ sort: 'newest', heard: range(1, 17) });
    await k.press(18);
    // Out just now, as a digest takes only new ones.
    const out = 'UPDATE index_items SET published_at = ? WHERE upstream_id = ?';
    for (const n of [19, 20]) k.db.prepare(out).run(k.clock.now - 21 + n, ep(n).id);
    const url = '/api/lists';
    const digest = { kind: 'digest', name: 'New', shows: shows(X) };
    const { id } = await k.ok<{ id: string }>(k.call('kara-phone', 'POST', url, digest));
    await k.ok(k.call('kara-phone', 'POST', `${url}/${id}/play`, {}));
    expect(k.on()).toMatchObject({ ref: ep(19), list: id });
    await k.hear(LENGTH - 1);
    expect(await k.next()).toBe(20);
    expect(k.on()).toMatchObject({ list: id });
    expect(k.runs()).toEqual([[18, 'newer']]);
  });

  it('goes on over what is marked played, or finished, since it began', async () => {
    const mark = abs('episode-mark-finished');
    const path = `/api/me/progress/${X}/${ep(6).id}`;
    const k = await kara({ recordings: [{ ...mark, request: { ...mark.request, path } }] });
    await k.press(5);
    expect((await k.picks())[0]).toBe(6);
    k.clock.now += 1000;
    await k.ok(k.call('kara-laptop', 'PUT', `/api/played/abs:${ep(6).id}`));
    await vi.waitFor(async () => expect((await k.picks())[0]).toBe(7));
    expect(await k.ends()).toBe(7);
    expect(k.runs()).toEqual([[7, 'newer']]);
  });

  it('plays again what is marked unplayed, from its start', async () => {
    const mark = abs('episode-mark-finished');
    const path = `/api/me/progress/${X}/${ep(5).id}`;
    const k = await kara({ recordings: [{ ...mark, request: { ...mark.request, path } }] });
    await k.press(5);
    await k.hear(LENGTH - 1);
    await k.ok(k.call('kara-laptop', 'DELETE', `/api/played/abs:${ep(5).id}`));
    await k.press(lone);
    expect(await k.press(ref('abs', X), 'laptop')).toBe(5);
    expect(k.runs()).toEqual([[5, 'newer']]);
  });

  it('counts an episode put next from then on: one marked played meanwhile is passed over', async () => {
    const mark = abs('episode-mark-finished');
    const path = `/api/me/progress/${X}/${ep(8).id}`;
    const k = await kara({ recordings: [{ ...mark, request: { ...mark.request, path } }] });
    await k.press(bookRef);
    await k.does('phone', { type: 'clear', queue: 'spoken' });
    await k.queue(ep(7));
    k.clock.now += 1000;
    await k.ok(k.call('kara-phone', 'PUT', `/api/played/abs:${ep(8).id}`));
    expect(await k.next()).toBe(7);
    expect(await k.ends()).toBe(9);
  });

  it('moves with a player that moved on by itself, wherever that came to', async () => {
    const k = await kara();
    await k.press(4);
    await k.picks();
    const [, second] = k.stored('kara-phone').autoplay.spoken!.picks;
    await k.does('phone', { type: 'started', itemId: second!.itemId, ref: second!.ref });
    expect(k.runs()).toEqual([[6, 'newer']]);
    // One the picks no longer hold, as after a while offline.
    const itemId = '00000000-0000-4000-8000-000000000001';
    await k.does('phone', { type: 'started', itemId, ref: ep(19) });
    expect(k.runs()).toEqual([[19, 'newer']]);
    expect(k.all()).toEqual({ n: 1 });
  });

  it('follows nothing what plays while a digest does, or autoplay is off', async () => {
    const k = await kara();
    await k.press(4);
    expect((await k.following(ep(4)))[0]).toBe(5);
    const { id: spokenDigest } = ensureTheDigest(k.db, k.userId);
    k.change('kara-phone', (value) => ({ ...value, spokenDigest }));
    expect(await k.following(ep(4))).toEqual([]);
    k.change('kara-phone', (value) => ({ ...value, spokenDigest: null }));
    expect((await k.following(ep(4)))[0]).toBe(5);
    await k.ok(k.call('kara-phone', 'PUT', '/api/settings', { autoplay: { spoken: false } }));
    expect(await k.following(ep(4))).toEqual([]);
  });

  it('keeps its way when the page is sorted anew', async () => {
    const k = await kara({ sort: 'newest' });
    await k.press(20);
    expect(await k.ends()).toBe(19);
    await k.ok(k.call('kara-phone', 'PUT', `/api/items/abs:${X}/sort`, { sort: 'oldest' }));
    expect(await k.played(2)).toEqual([18, 17]);
    expect(k.runs()).toEqual([[17, 'older']]);
  });
});

describe('[M2.layers/c] a run that takes over again', () => {
  const place = (k: Awaited<ReturnType<typeof kara>>) =>
    k.stored('kara-phone').queues.spoken.position?.ms;

  it('goes on where it was left: halfway through 17, then 18 and 19', async () => {
    const k = await kara({ sort: 'newest', heard: range(1, 16) });
    await k.press(17);
    await k.hear(600);
    await k.press(20);
    await k.hear(LENGTH - 1);
    k.clock.now += 3 * 60_000;
    await k.hear(LENGTH - 1);
    expect((await k.following(ep(20))).slice(0, 3)).toEqual([17, 18, 19]);
    await vi.waitFor(async () => expect(await k.picks()).toEqual([17, 18, 19]));
    const [first, second] = (await k.session('kara-phone')).upcoming;
    expect([first?.ref, first?.startAt, second?.startAt]).toEqual([ep(17), 600, 0]);
    const { shelves } = await k.ok<Feed>(k.call('kara-phone', 'GET', '/api/feed'));
    const upNext = shelves.find(({ id }) => id === 'up-next')!.items;
    expect(upNext.map(({ ref }) => ref)).toContainEqual(ep(17));

    expect(await k.next()).toBe(17);
    expect(place(k)).toBe(600_000);
    expect(k.runs()).toEqual([[17, 'newer']]);
    expect(openRuns(k.db, k.userId, X)[0]).toMatchObject({ ms: 600_000, listened: 600 });
    expect(await k.played(3)).toEqual([18, 19, null]);
    expect(k.all()).toEqual({ n: 2 });
  });

  it('goes on from its own place, though the one after it played that episode further', async () => {
    const k = await kara({ sort: 'newest', heard: range(1, 15) });
    await k.press(17);
    await k.hear(600);
    await k.press(16);
    expect(await k.ends()).toBe(17);
    expect(k.runs()[0]).toEqual([17, 'newer']);
    await k.hear(900);
    expect(await k.next()).toBe(18);
    expect(k.runs()).toEqual([
      [18, 'newer'],
      [17, 'newer'],
    ]);
    expect(await k.played(3)).toEqual([19, 20, 17]);
    expect(place(k)).toBe(600_000);
    expect(k.runs()).toEqual([[17, 'newer']]);
  });

  it('passes over its episode once that is finished, or marked played, since', async () => {
    const mark = abs('episode-mark-finished');
    const path = `/api/me/progress/${X}/${ep(17).id}`;
    const recordings = [{ ...mark, request: { ...mark.request, path } }];
    const k = await kara({ sort: 'newest', heard: range(1, 16), recordings });
    await k.press(17);
    await k.hear(600);
    await k.press(20);
    k.clock.now += 1000;
    await k.ok(k.call('kara-laptop', 'PUT', `/api/played/abs:${ep(17).id}`));
    expect(await k.played(2)).toEqual([18, 19]);
  });
});

describe('[M2.layers/c] a run is the person’s, on whichever device', () => {
  it('goes on on the laptop where the phone left it, and there again', async () => {
    const k = await kara();
    await k.press(4);
    expect(await k.ends()).toBe(5);
    await k.hear(600);
    expect(await k.press(ref('abs', X), 'laptop')).toBe(5);
    expect(k.stored('kara-laptop').queues.spoken.position?.ms).toBe(600_000);
    expect(await k.played(2, 'laptop')).toEqual([6, 7]);
    expect(await k.press(ref('abs', X))).toBe(7);
    expect(k.runs()).toEqual([[7, 'newer']]);
    expect(k.all()).toEqual({ n: 1 });
  });

  it('is not overtaken by what a device that was away played before it', async () => {
    const k = await kara();
    const then = k.clock.now;
    k.clock.now += DAY;
    await k.press(12, 'laptop');
    await k.does('phone', { type: 'add', refs: [{ ref: ep(3) }], how: 'now', at: then });
    expect(k.runs()).toEqual([
      [12, 'newer'],
      [3, 'newer'],
    ]);
    await k.press(lone, 'laptop');
    expect(await k.press(ref('abs', X), 'laptop')).toBe(12);
  });

  it('keeps its place over a late report of where another device was before', async () => {
    const k = await kara();
    await k.press(4);
    await k.hear(600);
    const then = k.clock.now;
    const { itemId } = k.on()!;
    await k.press(4, 'laptop');
    await k.hear(900, 'laptop');
    const late = { ms: 700_000, listened: 100, paused: true, at: then + 1 };
    await k.does('phone', { type: 'position', itemId, ...late });
    expect(openRuns(k.db, k.userId, X)).toMatchObject([{ ms: 900_000, listened: 1600 }]);
  });

  it('is there too for someone with no Audiobookshelf account, who plays through the household’s', async () => {
    const k = await kara({ household: true });
    k.db.prepare("DELETE FROM upstream_links WHERE service = 'abs'").run();
    await k.press(4);
    expect((await k.picks()).slice(0, 2)).toEqual([5, 6]);
    expect(await k.ends()).toBe(5);
    expect(k.runs()).toEqual([[5, 'newer']]);
  });

  it('is come back to after an old episode paused on a device that was away', async () => {
    const k = await kara();
    await k.press(4);
    await k.hear(600);
    await k.press(4, 'laptop');
    expect(await k.played(2, 'laptop')).toEqual([5, 6]);
    await k.hear(600, 'laptop');
    // The phone, paused on 4 all along, plays its last minutes.
    k.clock.now += 3 * 60_000;
    expect(await k.ends()).toBe(6);
    expect(k.all()).toEqual({ n: 1 });
  });
});

describe('[M2.layers/c] what keeps going, in Auralis style', () => {
  const going = (k: Awaited<ReturnType<typeof kara>>) =>
    k.stored('kara-phone').queues.spoken.going?.ref.id ?? null;

  it('is the show Play was pressed on, over what was going; what was playing from gives way', async () => {
    const k = await kara({ style: 'auralis' });
    await k.press(bookRef);
    await k.press(ref('abs', X));
    expect(going(k)).toBe(X);
    expect(k.stored('kara-phone').queues.spoken).toMatchObject({
      context: null,
      user: [],
      line: [],
    });
    await k.press(ref('abs', Y));
    expect(going(k)).toBe(Y);
    expect(await k.ends()).toBe('y-2');
  });

  it('stays for an episode played from elsewhere, which leaves the queue as it was', async () => {
    const k = await kara({ style: 'auralis' });
    await k.press(4);
    expect(going(k)).toBe(X);
    await k.press(ep(3, Y));
    expect(going(k)).toBe(X);
    expect(k.runs(Y)).toEqual([['y-3', 'newer']]);
    expect(await k.ends()).toBe(5);
    await k.press(bookRef);
    expect(going(k)).toBe(X);
    expect(k.stored('kara-phone').queues.spoken.context?.from).toEqual({
      kind: 'book',
      ref: bookRef,
    });
    await k.press(ep(3, Y));
    expect(k.stored('kara-phone').queues.spoken.context?.items).toHaveLength(bookChapters - 1);
  });

  it('goes over to another show once it has nothing left', async () => {
    const k = await kara({ style: 'auralis', count: 2 });
    await k.press(1);
    expect(await k.ends()).toBe(2);
    await k.queue(ep(3, Y));
    expect(await k.next()).toBe('y-3');
    await k.hear(LENGTH - 1);
    k.clock.now += 3 * 60_000;
    expect(await k.ends()).toBe('y-4');
    expect(going(k)).toBe(Y);
  });

  it('is nothing in the older styles, and goes with a change to one once an episode plays', async () => {
    const k = await kara({ style: 'auralis' });
    await k.press(4);
    await k.ok(k.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' }));
    await k.press(ep(3, Y));
    expect(going(k)).toBeNull();
    expect(await k.ends()).toBe('y-4');
    expect(going(k)).toBeNull();
  });
});

describe('[M2.layers/c] a book’s run', () => {
  const start = (n: number) => Math.ceil(chapters[n]!.start * 1000);
  const from = (k: Awaited<ReturnType<typeof kara>>, n: number) =>
    k.does('phone', { type: 'add', refs: [{ ref: bookRef }], how: 'now', from: start(n) });
  const kept = (k: Awaited<ReturnType<typeof kara>>) =>
    openRuns(k.db, k.userId, bookRef.id).map(({ chapter, ms }) => [chapter, ms]);

  it('goes on at Play, through its chapters, and starts anew from a chapter elsewhere, the older keeping its place', async () => {
    const k = await kara();
    await k.press(bookRef);
    await k.next();
    expect(kept(k)).toEqual([[1, 0]]);
    const { itemId } = k.on()!;
    const ms = start(1) + 1000;
    await k.does('phone', { type: 'position', itemId, ms, listened: 1, paused: true });
    expect(kept(k)).toEqual([[1, ms]]);
    await k.press(lone);
    await k.press(bookRef);
    expect(k.on()).toMatchObject({ chapter: 1 });
    expect(kept(k)).toEqual([[1, ms]]);
    await from(k, 3);
    expect(kept(k)).toEqual([
      [3, start(3)],
      [1, ms],
    ]);
    await from(k, 3);
    expect(k.all(bookRef.id)).toEqual({ n: 2 });
    await k.press(lone);
    await k.press(bookRef);
    expect(k.on()).toMatchObject({ chapter: 3 });
    expect(k.all(bookRef.id)).toEqual({ n: 2 });
  });

  it('starts again once finished', async () => {
    const k = await kara();
    await k.press(bookRef);
    const last = bookChapters - 1;
    await k.does('phone', { type: 'jump', itemId: k.on() === null ? '' : lastOf(k) });
    expect(k.on()).toMatchObject({ chapter: last });
    const ms = Math.round(chapters[last]!.end * 1000) - 500;
    const { itemId } = k.on()!;
    await k.does('phone', { type: 'position', itemId, ms, listened: 1, paused: true });
    expect(k.all(bookRef.id)).toEqual({ n: 1 });
    await k.press(lone);
    await k.press(bookRef);
    expect(k.on()).toMatchObject({ chapter: 0 });
    expect(kept(k)).toEqual([[0, 0]]);
    expect(k.all(bookRef.id)).toEqual({ n: 2 });
  });
  const lastOf = (k: Awaited<ReturnType<typeof kara>>) =>
    k.stored('kara-phone').queues.spoken.user.at(-1)!.itemId;
});

describe('[M2.layers/c] the released app', () => {
  /** The recorded play of an episode, as it is answered for episode `n` of show X. */
  const playable = (n: number): Recording => {
    const recorded = abs('episode-play');
    const body = { ...(json(recorded) as object), libraryItemId: X, episodeId: ep(n).id };
    return {
      ...recorded,
      request: { ...recorded.request, path: `/api/items/${X}/play/${ep(n).id}` },
      response: { ...recorded.response, body: { json: { ...body, currentTime: 0 } } },
    };
  };
  const sync = abs('progress-sync');
  const synced = {
    ...sync,
    request: {
      ...sync.request,
      path: abs('episode-close').request.path.replace(/close$/, 'sync'),
    },
  };

  it('makes one run of a week of its calls on one show, and one on a book, whatever it opens again', async () => {
    const opened = abs('progress-play');
    // The book's recorded play, as Audiobookshelf answers it once it was told of its first 20 seconds.
    const body = { json: { ...(json(opened) as object), currentTime: 20 } };
    const again = { ...opened, response: { ...opened.response, body } };
    const k = await kara({ recordings: [synced, again, ...range(3, 12).map(playable)] });
    /** Plans `item`, reports it in parts, and answers what the app plays next. */
    const listen = async (item: MediaRef, ...reports: number[]) => {
      const plan = await k.play('kara-phone', item);
      let seq = 0;
      let before = plan.startAt;
      for (const position of reports) {
        k.clock.now += 60_000;
        const { playId } = plan.progressTarget;
        const listened = Math.max(0, position - before);
        const report = { playId, seq: (seq += 1), position, listened, paused: false };
        await k.ok<PlaybackPlan>(k.call('kara-phone', 'POST', '/api/progress', report));
        before = position;
      }
      k.clock.now += DAY;
      return plan.next;
    };

    for (const [day, n] of range(3, 9).entries()) {
      // Opened, left, and opened again where it was.
      await listen(ep(n), 60, 300);
      const next = await listen(ep(n), 700, LENGTH - 5);
      // A book opened between leaves its chapters queued.
      if (day === 0) expect(next).toEqual(ep(n + 1));
      if (day % 3 === 0) await listen(bookRef, 25, 20);
    }
    expect(k.runs()).toEqual([[9, 'newer']]);
    expect(k.all()).toEqual({ n: 1 });
    expect(k.all(bookRef.id)).toEqual({ n: 1 });
    expect(openRuns(k.db, k.userId, X)[0]!.listened).toBeGreaterThan(7 * 1000);
  });

  it('plays on from where an earlier run was left, as that one takes over', async () => {
    const k = await kara({ sort: 'newest', heard: range(1, 16), recordings: [playable(17)] });
    await k.press(17);
    await k.hear(600);
    await k.press(20);
    await k.hear(LENGTH - 1);
    await k.picks();
    expect((await k.play('kara-phone', ep(17))).startAt).toBe(600);
    expect(k.runs()).toEqual([[17, 'newer']]);
    expect(k.all()).toEqual({ n: 2 });
  });

  it('starts a book again in a run of its own once it was finished', async () => {
    const k = await kara();
    await k.press(bookRef);
    k.clock.now += 1000;
    keepPlayed(k.db, k.userId, 'abs', [{ id: bookRef.id, at: k.clock.now }]);
    await k.press(lone);
    k.clock.now += 1000;
    await k.play('kara-phone', bookRef);
    expect(k.runs(bookRef.id)).toHaveLength(1);
    expect(k.all(bookRef.id)).toEqual({ n: 2 });
  });

  it('plays from the page: the show keeps going, and what was playing from gives way', async () => {
    const k = await kara({ style: 'auralis', recordings: [playable(3), playable(4)] });
    await k.press(bookRef);
    const plan = await k.play('kara-phone', ep(3));
    expect(plan.next).toEqual(ep(4));
    const { going, context } = k.stored('kara-phone').queues.spoken;
    expect(going?.ref.id).toBe(X);
    expect(context).toBeNull();
  });
});
