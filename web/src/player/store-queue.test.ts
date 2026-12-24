import {
  type Command,
  type PlaybackPlan,
  type QueueViewItem,
  type SessionView,
  type UpcomingEntry,
} from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { createApiClient } from '../api/client';
import { FakeClock, FakeEngine, queueOf, sessionOf, settle, song } from './fakes';
import { cleared, currentOf, moved, movedTo, removed, repeated, shuffled } from './line';
import { createCommandLog, type LogStorage } from './log';
import { createPlayerStore } from './store';

const [a, b, c, d] = [song('a'), song('b'), song('c'), song('d')];
const pick: UpcomingEntry = { ...song('p'), autoplay: true };

/** Music playing a, then b, c and d, then autoplay's pick. */
const playingA = (over: Partial<SessionView> = {}) =>
  sessionOf({ music: queueOf('music', a, [b, c, d]), upcoming: [b, c, d, pick], ...over });

/** The entry a queue's `item` is, as `upcoming` lists it. */
const entryOf = (item: QueueViewItem | null) =>
  item === null ? null : { ...[a, b, c, d, pick].find((e) => e.ref.id === item.ref.id)!, ...item };

/** What the server's session becomes by `command`. */
function applied(s: SessionView, command: Command): SessionView {
  switch (command.type) {
    case 'next':
      return s.upcoming.length === 0 ? s : movedTo(s, 0, command.at);
    case 'started':
    case 'jump': {
      const at = s.upcoming.findIndex((entry) => entry.itemId === command.itemId);
      return at === -1 ? s : movedTo(s, at, command.at);
    }
    case 'remove':
      return removed(s, command.itemIds);
    case 'move':
      return moved(s, command.itemId, command.before) ?? s;
    case 'clear':
      return cleared(s, command.queue);
    case 'shuffle':
      return shuffled(s, command.on, command.order ?? []);
    case 'repeat':
      return repeated(s, command.mode, entryOf(s.queues.music.current));
    default:
      return s;
  }
}

/** An answer in the server's own words: what it refuses with, by status. */
const refusal = (status: number) => Response.json({ error: 'said' }, { status });
const COMMANDS = '/api/sessions/this/commands';
const minutes = (n: number) => n * 60_000;

/** The browser's storage, kept across the pages of a test. */
const storageOf = (kept = new Map<string, string>()): LogStorage => ({
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => void kept.set(key, value),
});

/** A browser on one device's session, which the server answers for while it can be reached. */
function rig(session: SessionView = playingA(), storage: LogStorage | null = null) {
  const server = {
    session,
    reachable: true,
    /** Every batch of commands taken, in order. */
    batches: [] as Command[][],
    /** Each request that changes something, in order: a command's type, else its path's last part. */
    asked: [] as string[],
    /** Items it cannot plan, by id. */
    unplannable: [] as string[],
    /** What it answers the next reports with, 404 for a play it no longer holds. */
    gone: false,
    reports: [] as Record<string, unknown>[],
    /** What answers a request in its place; null leaves it to the server. */
    instead: null as
      ((path: string, commands: Command[]) => Response | Promise<Response> | null) | null,
    /** Where the next plan starts. */
    startAt: 0,
    /** Whether it gives each entry put in the queue an id of its own, and those it gave. */
    names: false,
    ids: [] as string[],
    /** Where another device has got to since, in milliseconds, newer than any place told here. */
    elsewhere: null as number | null,
  };
  let plays = 0;
  const planFor = (id: string): PlaybackPlan => {
    const entry = [a, b, c, d, pick].find((e) => e.ref.id === id) ?? a;
    return {
      meta: { title: entry.title, sub: null, art: null, variant: 'music' },
      tracks: entry.tracks!,
      chapters: [],
      startAt: server.startAt,
      progressTarget: { playId: `play-${plays++}` },
    };
  };
  const api = createApiClient({
    baseUrl: 'http://auralis.test',
    fetch: async (request) => {
      if (!server.reachable) throw new TypeError('Failed to fetch');
      const path = new URL(request.url).pathname;
      const text = await request.text();
      const body = text === '' ? {} : (JSON.parse(text) as Record<string, unknown>);
      const instead = server.instead?.(path, (body.commands ?? []) as Command[]) ?? null;
      if (instead !== null) return instead;
      if (body.person !== undefined && body.person !== server.session.person) {
        return Response.json({ error: 'other_person' }, { status: 409 });
      }
      if (path === '/api/sessions/this') return Response.json(server.session);
      if (path === '/api/sessions/this/commands') {
        const commands = body.commands as Command[];
        server.batches.push(commands);
        server.asked.push(...commands.map(({ type }) => type));
        server.session = commands.reduce(applied, server.session);
        const results = commands.map((command) => {
          const { id } = command;
          if (command.type === 'position' && server.elsewhere !== null) {
            return { id, outcome: 'applied', reason: 'superseded' };
          }
          if (command.type !== 'add' || !server.names) return { id, outcome: 'applied' };
          const entries = command.refs.map(({ ref }) => ({ itemId: crypto.randomUUID(), ref }));
          server.ids.push(...entries.map(({ itemId }) => itemId));
          return { id, outcome: 'applied', entries };
        });
        if (server.elsewhere !== null) {
          const { music, spoken } = server.session.queues;
          const position = { ms: server.elsewhere, takenAt: Date.now() };
          server.session = {
            ...server.session,
            queues: { music: { ...music, position }, spoken },
          };
        }
        return Response.json({ session: server.session, results });
      }
      if (path === '/api/play') {
        server.asked.push('play');
        const { id } = body.ref as { id: string };
        return server.unplannable.includes(id)
          ? Response.json({ error: 'upstream_failed' }, { status: 502 })
          : Response.json(planFor(id));
      }
      if (path === '/api/progress') {
        if (server.gone) {
          server.gone = false;
          return Response.json({ error: 'not_found' }, { status: 404 });
        }
        server.reports.push(body);
        return Response.json({ taken: true, lastSeq: body.seq });
      }
      return Response.json({ ok: true });
    },
  });
  const engines: FakeEngine[] = [];
  const clock = new FakeClock();
  const pageHide: (() => void)[] = [];
  const online: (() => void)[] = [];
  /** What hears another tab say who is signed in. */
  const told: ((person: string) => void)[] = [];
  let signedOut = 0;
  /** An item a page has read. */
  const { itemId: _itemId, ...row } = song('found');
  const make = () =>
    createPlayerStore({
      api,
      clock,
      controls: {
        show: () => undefined,
        playing: () => undefined,
        position: () => undefined,
        clear: () => undefined,
      },
      log: (person) => createCommandLog(person, storage),
      onPageHide: (send) => void pageHide.push(send),
      onOnline: (back) => void online.push(back),
      onSignedOut: () => void signedOut++,
      people: { tell: () => undefined, onTold: (hear) => void told.push(hear) },
      known: (ref) => (ref.id === row.ref.id ? row : null),
      createPlayer: (plan, options) => {
        const engine = new FakeEngine(plan as PlaybackPlan, options);
        engines.push(engine);
        return engine;
      },
    });
  const store = make();
  /** The engine heard: the newest neither dropped nor closed that plays. */
  const heard = () => engines.findLast((e) => !e.dropped && !e.paused && e.closedWith === null)!;
  return {
    server,
    store,
    engines,
    clock,
    heard,
    row,
    signedOut: () => signedOut,
    tellFromTab: (person: string) => told.forEach((hear) => hear(person)),
    commands: () => server.batches.flat(),
    /** a starts, and its session is read. */
    async start() {
      await store.play(a.ref);
      await settle();
      server.asked = [];
      server.batches = [];
      server.reports = [];
    },
    /** What plays plays to its end. */
    async end() {
      const mine = heard();
      mine.at(mine.plan.tracks.at(-1)!.offset + mine.plan.tracks.at(-1)!.duration);
      mine.paused = true;
      mine.options.onEnded?.();
    },
    async lose() {
      server.reachable = false;
      await clock.advance(10_000);
    },
    async reach() {
      server.reachable = true;
      online.forEach((back) => back());
      await settle();
    },
    hide: () => pageHide.forEach((send) => send()),
  };
}

const playingNow = (state: { plan: { meta: { title: string } } | null }) =>
  state.plan?.meta.title ?? null;
const titlesNext = (s: SessionView | null) => s?.upcoming.map((entry) => entry.title);

describe('[M1.queue/e] the player plays on from what the server listed next', () => {
  it('starts the next entry at once at an item’s end, before the server answers anything', async () => {
    const { store, start, end, heard } = rig();
    await start();
    await end();
    expect(playingNow(store.getState())).toBe('b');
    expect(heard().plan.tracks).toEqual(b.tracks);
    expect(heard().calls).toContain('play');
  });

  it('tells the server where the last one ended, that the next one started, then plans it', async () => {
    const { server, start, end, commands } = rig();
    await start();
    await end();
    await settle();
    expect(server.asked).toEqual(['position', 'started', 'play']);
    expect(commands()[0]).toMatchObject({ itemId: a.itemId, ms: 60_000 });
    expect(commands()[1]).toMatchObject({ itemId: b.itemId, ref: b.ref });
    expect(currentOf(server.session)?.itemId).toBe(b.itemId);
  });

  it('goes on in the plan answered without a break, and reports to its play', async () => {
    const { server, start, end, heard, engines, clock } = rig();
    await start();
    await end();
    await settle();
    const mine = heard();
    expect(mine.adopted?.progressTarget.playId).toBe('play-1');
    await clock.advance(10_000);
    expect(heard()).toBe(mine);
    expect(engines).toHaveLength(2);
    expect(server.reports.at(-1)).toMatchObject({ playId: 'play-1', listened: 10 });
  });

  it('loads the next one 20 s before the end, and that is the one it starts', async () => {
    const { start, end, heard, engines } = rig();
    await start();
    heard().at(39);
    expect(engines).toHaveLength(1);
    heard().at(41);
    expect(engines).toHaveLength(2);
    expect(engines[1]!.calls).toContain('preload');
    await end();
    expect(engines).toHaveLength(2);
    expect(heard()).toBe(engines[1]);
  });

  it('lets go of what it loaded once something else plays next, and loads that', async () => {
    const { store, start, heard, engines } = rig();
    await start();
    heard().at(41);
    await store.remove([b.itemId]);
    expect(engines[1]!.dropped).toBe(true);
    expect(engines[2]!.plan.tracks).toEqual(c.tracks);
  });

  it('plays an entry with no tracks listed through the server’s own step', async () => {
    const bare = { ...b, tracks: null };
    const { server, store, start, end } = rig(playingA({ upcoming: [bare, c, d] }));
    await start();
    await end();
    await settle();
    expect(server.asked).toEqual(['next', 'play']);
    expect(playingNow(store.getState())).toBe('b');
  });

  it('plays autoplay’s pick when the queue runs out', async () => {
    const { server, store, start, end } = rig(
      sessionOf({ music: queueOf('music', a), upcoming: [pick] }),
    );
    await start();
    await end();
    await settle();
    expect(playingNow(store.getState())).toBe('p');
    expect(currentOf(server.session)?.itemId).toBe(pick.itemId);
  });

  it('steps over a song it cannot play, saying which, and goes on', async () => {
    const { server, store, start, end, heard } = rig();
    await start();
    await end();
    await settle();
    // Its audio fails before a note of it is heard.
    heard().fail();
    await settle();
    expect(playingNow(store.getState())).toBe('c');
    expect(store.getState().refused).toMatchObject({ skipped: { title: 'b' } });
    expect(currentOf(server.session)?.itemId).toBe(c.itemId);
  });

  it('goes on when its play is gone from the server, in a new one, without a break', async () => {
    const { server, start, heard, engines, clock } = rig();
    await start();
    server.gone = true;
    await clock.advance(10_000);
    expect(engines).toHaveLength(1);
    expect(heard().adopted?.progressTarget.playId).toBe('play-1');
    await clock.advance(10_000);
    expect(server.reports.at(-1)).toMatchObject({ playId: 'play-1' });
  });
});

describe('[M1.queue/e] what a person does to the queue', () => {
  it('plays the entry tapped at once, and those before it are skipped', async () => {
    const { server, store, start } = rig();
    await start();
    void store.jump(c.itemId);
    expect(playingNow(store.getState())).toBe('c');
    await settle();
    expect(currentOf(server.session)?.itemId).toBe(c.itemId);
    expect(server.session.queues.music.played).toMatchObject([
      { title: 'a' },
      { title: 'b', skipped: true },
    ]);
  });

  it('plays an entry it was not told how to play through the server’s jump', async () => {
    const { server, store, start } = rig(playingA({ upcoming: [b, { ...c, tracks: null }, d] }));
    await start();
    await store.jump(c.itemId);
    await settle();
    expect(server.asked).toEqual(['jump', 'play']);
    expect(playingNow(store.getState())).toBe('c');
  });

  it('plays on when the entry tapped is what plays, paused', async () => {
    const { store, start } = rig();
    await start();
    await store.pause();
    await store.jump(a.itemId);
    expect(store.getState()).toMatchObject({ playing: true });
    expect(playingNow(store.getState())).toBe('a');
  });

  it('shows each change at once, and tells the server', async () => {
    const { server, store, start, commands } = rig();
    await start();
    void store.move(d.itemId, b.itemId);
    await settle();
    expect(titlesNext(store.getState().session)).toEqual(['d', 'b', 'c', 'p']);
    await store.remove([b.itemId]);
    expect(titlesNext(store.getState().session)).toEqual(['d', 'c', 'p']);
    await store.clear();
    expect(titlesNext(store.getState().session)).toEqual(['p']);
    expect(commands().map(({ type }) => type)).toEqual(['move', 'remove', 'clear']);
    expect(titlesNext(server.session)).toEqual(['p']);
    expect(playingNow(store.getState())).toBe('a');
  });

  it('says nothing to the server of a change that changes nothing', async () => {
    const { store, start, commands } = rig();
    await start();
    await store.remove([song('gone').itemId]);
    await store.move(b.itemId, b.itemId);
    expect(commands()).toEqual([]);
  });

  it('shuffles in an order it makes itself, and the server takes that one', async () => {
    const { server, store, start, commands } = rig();
    await start();
    await store.toggleShuffle();
    const [shuffle] = commands();
    expect(shuffle).toMatchObject({ type: 'shuffle', on: true });
    const { order } = shuffle as { order: string[] };
    expect([...order].sort()).toEqual([b, c, d].map(({ itemId }) => itemId).sort());
    expect(
      store
        .getState()
        .session!.upcoming.slice(0, 3)
        .map((e) => e.itemId),
    ).toEqual(order);
    expect(server.session.shuffle).toBe(true);
    await store.toggleShuffle();
    expect(commands()[1]).toMatchObject({ type: 'shuffle', on: false });
    expect(store.getState().session!.shuffle).toBe(false);
  });

  it('repeats the queue, then one song, then neither', async () => {
    const { store, start } = rig();
    await start();
    const modes: string[] = [];
    for (let i = 0; i < 3; i++) {
      await store.cycleRepeat();
      modes.push(store.getState().session!.repeat);
    }
    expect(modes).toEqual(['queue', 'one', 'off']);
  });

  it('plays one song over and over by itself while it repeats, and Next still moves on', async () => {
    const { server, store, start, end, heard, engines } = rig(playingA({ repeat: 'one' }));
    await start();
    const mine = heard();
    await end();
    await settle();
    expect(mine.calls.slice(-2)).toEqual(['seek 0', 'play']);
    expect(engines).toHaveLength(1);
    expect(server.asked).toEqual([]);
    await store.step('next');
    expect(playingNow(store.getState())).toBe('b');
  });
});

describe('[M1.queue/e] out of the server’s reach', () => {
  it('plays on to the next song loaded, and tells the server all of it once it is back', async () => {
    const { server, store, start, end, lose, reach, heard, commands, engines } = rig();
    await start();
    await lose();
    heard().at(45);
    await end();
    await settle();
    expect(playingNow(store.getState())).toBe('b');
    expect(server.batches).toEqual([]);
    const mine = heard();
    await reach();
    expect(commands().map(({ type }) => type)).toEqual(['position', 'started']);
    expect(server.asked).toEqual(['position', 'started', 'play']);
    expect(currentOf(server.session)?.itemId).toBe(b.itemId);
    expect(server.session.queues.music.played).toMatchObject([{ title: 'a' }]);
    // Nothing broke off what was playing.
    expect(heard()).toBe(mine);
    expect(engines.at(-1)).toBe(mine);
    expect(mine.calls.filter((call) => call === 'play')).toHaveLength(1);
  });

  it('keeps Next, Back, jump, remove, move, shuffle and repeat on the list it holds', async () => {
    const { store, start, lose, reach, server } = rig();
    await start();
    await lose();
    await store.step('next');
    expect(playingNow(store.getState())).toBe('b');
    await store.step('back');
    expect(playingNow(store.getState())).toBe('a');
    expect(titlesNext(store.getState().session)).toEqual(['b', 'c', 'd', 'p']);
    await store.move(d.itemId, c.itemId);
    await store.remove([c.itemId]);
    expect(titlesNext(store.getState().session)).toEqual(['b', 'd', 'p']);
    await store.toggleShuffle();
    expect(store.getState().session!.shuffle).toBe(true);
    await store.cycleRepeat();
    expect(store.getState().session!.repeat).toBe('queue');
    await store.jump(d.itemId);
    expect(playingNow(store.getState())).toBe('d');
    expect(server.asked).toEqual([]);
    await reach();
    expect(server.asked.filter((type) => type !== 'position')).toEqual([
      'started',
      'back',
      'started',
      'move',
      'remove',
      'shuffle',
      'repeat',
      'started',
      'play',
    ]);
    expect(currentOf(server.session)?.itemId).toBe(d.itemId);
  });

  it('sends at most 200 commands a batch, each with its own id and time, and no rev', async () => {
    const { server, store, start, lose, reach, clock, commands } = rig();
    await start();
    await lose();
    for (let i = 0; i < 205; i++) void store.cycleRepeat();
    await settle();
    await clock.advance(0);
    await reach();
    expect(server.batches.map((batch) => batch.length)).toEqual([200, 5]);
    expect(new Set(commands().map(({ id }) => id)).size).toBe(205);
    expect(commands().every(({ at }) => at > 0)).toBe(true);
    // 205 steps on from off: the queue, one, off, and so on.
    expect(server.session.repeat).toBe('queue');
  });

  it('pauses and says why when the next song was never loaded', async () => {
    const { store, start, lose, end, heard } = rig();
    await start();
    await lose();
    await end();
    heard().fail();
    await settle();
    expect(store.getState()).toMatchObject({
      playing: false,
      refused: { ref: b.ref, unreachable: true },
    });
    expect(playingNow(store.getState())).toBe('b');
  });

  it('does not wait for the browser to give up on audio it cannot reach', async () => {
    const { store, start, lose, end, clock } = rig();
    await start();
    await lose();
    await end();
    await clock.advance(5_000);
    expect(store.getState()).toMatchObject({ playing: false, refused: { unreachable: true } });
  });

  it('plays that song when asked once the server is back, and says nothing more', async () => {
    const { server, store, start, lose, reach, end, heard } = rig();
    await start();
    await lose();
    await end();
    heard().fail();
    await settle();
    await reach();
    expect(store.getState()).toMatchObject({ playing: false, refused: null });
    await store.resume();
    expect(playingNow(store.getState())).toBe('b');
    expect(heard().calls).toContain('play');
    expect(currentOf(server.session)?.itemId).toBe(b.itemId);
  });

  it('tells where it was with the time listened once, when a report was lost', async () => {
    const { server, store, start, lose, reach, commands } = rig();
    await start();
    await lose();
    await store.step('next');
    await reach();
    const [left] = commands();
    expect(left).toMatchObject({ type: 'position', itemId: a.itemId, listened: 10 });
    const told = server.reports.reduce((sum, body) => sum + (body.listened as number), 0);
    expect(told).toBe(0);
  });

  it('asks again every 10 s by itself until the server answers', async () => {
    const { server, store, start, lose, clock } = rig();
    await start();
    await lose();
    await store.remove([b.itemId]);
    server.reachable = true;
    await clock.advance(10_000);
    expect(server.asked).toContain('remove');
  });

  it('keeps what plays when another item is asked for, saying the server is out of reach', async () => {
    const { store, start, lose, heard } = rig();
    await start();
    await lose();
    const mine = heard();
    await store.play(d.ref);
    expect(heard()).toBe(mine);
    expect(store.getState()).toMatchObject({ playing: true, refused: { unreachable: true } });
  });

  it('leaves what it could not say in the browser, and the next page says it before it plans', async () => {
    const storage = storageOf();
    const first = rig(playingA(), storage);
    await first.start();
    await first.lose();
    await first.store.step('next');
    first.hide();
    const after = rig(first.server.session, storage);
    await after.store.play(c.ref);
    expect(after.server.asked.slice(0, 2)).toEqual(['position', 'started']);
    expect(after.server.asked.indexOf('play')).toBeGreaterThan(
      after.server.asked.lastIndexOf('started'),
    );
  });

  it('gives up commands the server refuses, so what plays after them still reaches it', async () => {
    const { server, store, start, commands } = rig();
    await start();
    server.instead = () => refusal(400);
    await store.remove([b.itemId]);
    server.instead = null;
    await store.remove([c.itemId]);
    expect(commands()).toMatchObject([{ type: 'remove', itemIds: [c.itemId] }]);
  });
});

describe('[M1.queue/e] a server that fails', () => {
  it.each([
    ['breaks', () => refusal(500)],
    ['is down behind its gateway', () => new Response('<h1>Bad gateway</h1>', { status: 502 })],
    ['asks for less', () => refusal(429)],
    ['is not the one that answers', () => Response.json({ hello: 'portal' }, { status: 200 })],
  ])('loses nothing while it %s, and tells it all once it recovers', async (_how, answer) => {
    const { server, store, start, clock, commands } = rig();
    await start();
    server.instead = answer;
    await store.remove([b.itemId]);
    await store.step('next');
    expect(playingNow(store.getState())).toBe('c');
    await clock.advance(minutes(60));
    expect(commands()).toEqual([]);
    server.instead = null;
    await clock.advance(minutes(1));
    expect(commands().map(({ type }) => type)).toEqual(
      expect.arrayContaining(['remove', 'started']),
    );
    expect(currentOf(server.session)?.itemId).toBe(c.itemId);
  });

  it('is asked after 10 s, 20 s, 40 s, then every minute', async () => {
    const { server, store, start, clock } = rig();
    await start();
    const from = clock.time;
    const asked: number[] = [];
    server.instead = (path) => {
      if (path === COMMANDS) asked.push((clock.time - from) / 1000);
      return refusal(503);
    };
    await store.pause();
    await store.remove([b.itemId]);
    await clock.advance(minutes(4));
    expect(asked).toEqual([0, 10, 30, 70, 130, 190]);
  });

  it('refusing one command of many is told every other, in order', async () => {
    const { server, store, start, lose, reach, commands } = rig();
    await start();
    await lose();
    await store.remove([b.itemId]);
    await store.cycleRepeat();
    await store.remove([c.itemId]);
    server.instead = (path, sent) =>
      path === COMMANDS && sent.some((command) => command.type === 'repeat') ? refusal(400) : null;
    await reach();
    expect(commands().filter(({ type }) => type !== 'position')).toMatchObject([
      { type: 'remove', itemIds: [b.itemId] },
      { type: 'remove', itemIds: [c.itemId] },
    ]);
  });

  it('breaking on one command alone is told the rest only after ten minutes of trying it', async () => {
    const { server, store, start, clock, commands } = rig();
    await start();
    await store.pause();
    server.instead = (path, sent) =>
      path === COMMANDS && sent.some((command) => command.type === 'repeat') ? refusal(500) : null;
    await store.cycleRepeat();
    await store.remove([c.itemId]);
    await clock.advance(minutes(9));
    expect(commands()).toEqual([]);
    await clock.advance(minutes(4));
    expect(commands()).toMatchObject([{ type: 'remove', itemIds: [c.itemId] }]);
  });

  it('breaking on everything never costs a command, however long it does', async () => {
    const { server, store, start, clock, commands } = rig();
    await start();
    await store.pause();
    server.instead = () => refusal(500);
    await store.cycleRepeat();
    await clock.advance(minutes(180));
    server.instead = null;
    await clock.advance(minutes(1));
    expect(commands()).toMatchObject([{ type: 'repeat' }]);
  });

  it('answering that the session has changed drops nothing', async () => {
    const { server, store, start, clock, commands } = rig();
    await start();
    server.instead = (path) => (path === COMMANDS ? refusal(409) : null);
    await store.remove([b.itemId]);
    await clock.advance(minutes(30));
    server.instead = null;
    await clock.advance(minutes(1));
    expect(commands()).toMatchObject([{ type: 'remove', itemIds: [b.itemId] }]);
  });

  it('keeps what plays when another item is asked for', async () => {
    const { server, store, start, heard } = rig();
    await start();
    const mine = heard();
    server.instead = () => refusal(500);
    await store.play(d.ref);
    expect(playingNow(store.getState())).toBe('a');
    expect(heard().plan.tracks).toEqual(mine.plan.tracks);
    expect(store.getState().playing).toBe(true);
  });
});

describe('[M1.queue/e] a server that hangs', () => {
  it('keeps pause, resume, seek and skip waiting for nothing', async () => {
    const { server, store, start, engines } = rig();
    await start();
    const [mine] = engines;
    server.instead = () => new Promise<Response>(() => undefined);
    void store.remove([b.itemId]);
    void store.pause();
    expect(mine!.paused).toBe(true);
    expect(store.getState().playing).toBe(false);
    void store.resume();
    expect(mine!.paused).toBe(false);
    expect(store.getState().playing).toBe(true);
    void store.seek(20);
    await settle();
    expect(mine!.position).toBe(20);
    void store.skip(15);
    await settle();
    expect(store.getState().position).toBe(35);
    void store.pause();
    expect(mine!.paused).toBe(true);
  });

  it('does not keep the sleep timer from pausing', async () => {
    const { server, store, start, clock, engines } = rig();
    await start();
    store.cycleSleep();
    server.instead = () => new Promise<Response>(() => undefined);
    await clock.advance(minutes(15));
    expect(engines[0]!.paused).toBe(true);
    expect(store.getState()).toMatchObject({ playing: false, sleep: 'Off' });
  });
});

describe('[M1.queue/e] a play the server let go of during a pause', () => {
  /** a paused at 30 s, its play gone from the server, which would start it at `startAt`. */
  const letGo = async (startAt: number) => {
    const made = rig();
    await made.start();
    made.heard().at(30);
    await made.store.pause();
    made.server.gone = true;
    made.server.startAt = startAt;
    return made;
  };

  it('plays on at once and without a break where nothing else played it since', async () => {
    const { store, engines, clock, server } = await letGo(30);
    void store.resume();
    expect(engines[0]!.paused).toBe(false);
    await settle();
    expect(engines).toHaveLength(1);
    await clock.advance(10_000);
    expect(server.reports.at(-1)).toMatchObject({ playId: 'play-1', position: 30 });
  });

  it('goes on from where another device left it', async () => {
    const { store, engines, heard } = await letGo(48);
    await store.resume();
    await settle();
    expect(engines[0]!.dropped).toBe(true);
    expect(heard().position).toBe(48);
    expect(store.getState()).toMatchObject({ position: 48, playing: true });
  });
});

describe('[M1.queue/e] whose the player’s doings are', () => {
  const mags = () => ({ ...playingA(), person: 'mags' });

  it('waits with what one person did until they are signed in here again', async () => {
    const kept = storageOf();
    const first = rig(playingA(), kept);
    await first.start();
    await first.lose();
    await first.store.remove([b.itemId]);

    const hers = rig(mags(), kept);
    await hers.start();
    await hers.store.remove([c.itemId]);
    await hers.clock.advance(minutes(5));
    expect(hers.commands()).toMatchObject([{ type: 'remove', itemIds: [c.itemId] }]);

    const again = rig(first.server.session, kept);
    await again.store.restore();
    await settle();
    expect(again.commands()).toContainEqual(
      expect.objectContaining({ type: 'remove', itemIds: [b.itemId] }),
    );
  });

  it('keeps it when the sign-in lapses', async () => {
    const kept = storageOf();
    const first = rig(playingA(), kept);
    await first.start();
    first.server.instead = () => refusal(401);
    await first.store.remove([b.itemId]);
    expect(first.signedOut()).toBe(1);
    expect(first.store.getState()).toMatchObject({ plan: null, session: null });

    const again = rig(playingA(), kept);
    await again.store.restore();
    await settle();
    expect(again.commands()).toContainEqual(expect.objectContaining({ itemIds: [b.itemId] }));
  });

  it('never sends one person’s doing under the sign-in another tab made', async () => {
    const { server, store, start, commands } = rig();
    await start();
    server.session = mags();
    await store.remove([b.itemId]);
    await settle();
    expect(commands()).toEqual([]);
    expect(store.getState().session?.person).toBe('mags');
  });

  it('stops showing and playing one person’s session once another tab says who is signed in', async () => {
    const { server, store, start, engines, tellFromTab } = rig();
    await start();
    server.session = mags();
    server.reachable = false;
    tellFromTab('mags');
    expect(engines[0]!.paused).toBe(true);
    expect(store.getState()).toMatchObject({ playing: false, plan: null, session: null });
  });

  it('holds no one’s session while the server has not said whose it is, then loads it', async () => {
    const { server, store, reach } = rig(playingA(), storageOf());
    server.reachable = false;
    await store.restore();
    expect(store.getState()).toMatchObject({ restored: true, session: null, plan: null });
    await reach();
    expect(playingNow(store.getState())).toBe('a');
    expect(store.getState().playing).toBe(false);
  });
});

describe('[M1.queue/e] a queue that repeats out of the server’s reach', () => {
  it('says which round each entry is, and stops where the server would once repeat is off', async () => {
    const { server, store, start, lose, reach, commands } = rig(
      sessionOf({ music: queueOf('music', a, [b]), upcoming: [b] }),
    );
    await start();
    await store.cycleRepeat();
    server.batches = [];
    await lose();
    for (const title of ['b', 'a', 'b']) {
      await store.step('next');
      expect(playingNow(store.getState())).toBe(title);
    }
    await store.cycleRepeat();
    await store.cycleRepeat();
    expect(titlesNext(store.getState().session)).toEqual([]);
    await reach();
    expect(commands().flatMap((c) => (c.type === 'started' ? [[c.itemId, c.again]] : []))).toEqual([
      [b.itemId, undefined],
      [a.itemId, 1],
      [b.itemId, 1],
    ]);
  });
});

describe('[M1.queue/e] the time a person listened', () => {
  it('counts none while the audio waits to load', async () => {
    const { server, start, heard, clock } = rig();
    await start();
    heard().stuck = true;
    await clock.advance(20_000);
    expect(server.reports.map(({ listened }) => listened)).toEqual([0, 0]);
    heard().stuck = false;
    await clock.advance(10_000);
    expect(server.reports.at(-1)).toMatchObject({ listened: 10 });
  });
});

describe('[M1.queue/e] what the server answers for each command', () => {
  it('calls what was put next by the id the server gave it', async () => {
    const { server, store, start, row } = rig();
    await start();
    server.names = true;
    // It is taken out again while the server still answers the first.
    server.instead = (path) => {
      if (path !== COMMANDS) return null;
      server.instead = null;
      void store.remove([store.getState().session!.upcoming[0]!.itemId]);
      return null;
    };
    await store.queueNext(row.ref);
    await settle();
    expect(server.ids).toHaveLength(1);
    expect(server.batches.at(-1)).toMatchObject([{ type: 'remove', itemIds: server.ids }]);
  });

  it('goes where another device got to when this one’s word came too late', async () => {
    const { server, store, start, lose, reach } = rig();
    await start();
    await lose();
    await store.step('next');
    await store.pause();
    await store.seek(12);
    server.elsewhere = 41_000;
    await reach();
    expect(store.getState()).toMatchObject({ position: 41, playing: false });
  });

  it('hears where it was paused once the server is back', async () => {
    const { server, store, start, lose, reach } = rig();
    await start();
    await lose();
    await store.pause();
    await store.seek(12);
    await reach();
    expect(server.reports.at(-1)).toMatchObject({ position: 12, listened: 10, paused: true });
  });
});

describe('[M1.queue/e] an item put next out of the server’s reach', () => {
  it('has its row at once when a page had read it', async () => {
    const { store, start, lose, reach, commands, row } = rig();
    await start();
    await lose();
    await store.queueNext(row.ref);
    expect(titlesNext(store.getState().session)).toEqual(['found', 'b', 'c', 'd', 'p']);
    const [shown] = store.getState().session!.upcoming;
    await reach();
    expect(commands()).toContainEqual(
      expect.objectContaining({ type: 'add', refs: [{ ref: row.ref, itemId: shown!.itemId }] }),
    );
  });

  it('is only told to the server when no page had', async () => {
    const { store, start, lose, reach, commands } = rig();
    await start();
    await lose();
    await store.queueNext(song('unread').ref);
    expect(titlesNext(store.getState().session)).toEqual(['b', 'c', 'd', 'p']);
    await reach();
    expect(commands()).toContainEqual(expect.objectContaining({ type: 'add' }));
  });
});
