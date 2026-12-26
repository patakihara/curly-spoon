/**
 * How long a queue of a thousand songs takes to change and to answer, through the real server: a
 * playlist played, then each thing done to it, with the answer that carries what plays next. And how
 * long shows of many episodes take: a batch of steps through one, and Browse with sixty heard. This file
 * runs after every other test (`vitest.timing.config.ts`), so no other competes for the machine. Each
 * time is the median of several runs after a warm-up; nothing upstream is asked.
 */
import { randomUUID } from 'node:crypto';
import type { CommandsAnswer, ListDetail } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import type { Told } from '../adapters/http/commands.js';
import { ep, kara as listener, X } from '../adapters/http/runsServer.js';
import { album } from '../adapters/http/sessionsServer.js';
import { keepPlayed } from '../store/played.js';
import { rememberTracks } from '../store/streamedTracks.js';
import { upcoming } from './upcoming.js';

const RUNS = 9;
const PHONE = 'kara-phone';
const songs = Array.from({ length: 1000 }, (_, n) => `song-${n + 1}`);

let k: Awaited<ReturnType<typeof listener>>;
let list: string;
const send = async (command: Told) => {
  k.clock.now += 1000;
  return k.ok<CommandsAnswer>(k.send(PHONE, [command]));
};

/** The people again, with a music list of all thousand songs. */
async function thousand() {
  k = await listener({ style: 'auralis' });
  rememberTracks(
    k.db,
    songs.map((id) => ({
      id,
      title: id,
      artists: ['Someone'],
      album: null,
      duration: 200,
      artUrl: null,
    })),
    1,
  );
  const made = await k.ok<ListDetail>(
    k.call(PHONE, 'POST', '/api/lists', { kind: 'music', name: 'A thousand' }),
  );
  list = made.id;
  const refs = songs.map((id) => ({ source: 'ytmusic', id }));
  await k.ok(k.call(PHONE, 'PUT', `/api/lists/${list}/items`, { refs }));
}

const middle = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!;

/** How long `command` takes on the playlist played afresh, in ms. */
async function median(command: (played: CommandsAnswer) => Told): Promise<number> {
  const times: number[] = [];
  for (let run = 0; run <= RUNS; run++) {
    const played = await send({ type: 'add', refs: [], how: 'now', of: { kind: 'list', list } });
    const told = command(played);
    const began = performance.now();
    await send(told);
    if (run > 0) times.push(performance.now() - began);
  }
  return middle(times);
}

describe('[M2.layers/a] a queue of a thousand songs', () => {
  it(
    'answers a play within half a second, and any other change within a quarter',
    { timeout: 60_000 },
    async () => {
      await thousand();
      const times = {
        played: await median(() => ({
          type: 'add',
          refs: [],
          how: 'now',
          of: { kind: 'list', list },
        })),
        next: await median(() => ({ type: 'next' })),
        shuffle: await median(() => ({ type: 'shuffle', on: true })),
        position: await median(({ session }) => ({
          type: 'position',
          itemId: session.queues.music.current!.itemId,
          ms: 9000,
          listened: 9,
          paused: false,
        })),
      };
      const budget = (what: string) => (what === 'played' ? 500 : 250);
      expect(Object.entries(times).filter(([what, ms]) => ms >= budget(what))).toEqual([]);

      // What plays next is found in one copy of the session, however many entries it lists.
      const session = k.stored(PHONE);
      const deps = {
        expand: () => null,
        autoplay: () => null,
        newId: randomUUID,
        random: Math.random,
        now: () => 0,
      };
      const listed: number[] = [];
      for (let run = 0; run <= RUNS; run++) {
        const began = performance.now();
        expect(upcoming(session, deps)).toHaveLength(20);
        if (run > 0) listed.push(performance.now() - began);
      }
      expect(middle(listed)).toBeLessThan(30);
    },
  );
});

/** How long `what` takes once it is warm, in ms. */
async function warm(what: () => Promise<unknown>): Promise<number> {
  const times: number[] = [];
  for (let run = 0; run < 4; run++) {
    const began = performance.now();
    await what();
    if (run > 0) times.push(performance.now() - began);
  }
  return middle(times);
}

describe('[M2.layers/a] a repeating album with a thousand songs lined up', () => {
  it('is planned within a second, however long the line', { timeout: 60_000 }, async () => {
    await thousand();
    await send({ type: 'add', refs: [{ ref: album }], how: 'now' });
    await send({ type: 'add', refs: [], how: 'end', of: { kind: 'list', list } });
    await send({ type: 'repeat', mode: 'queue' });
    expect(k.stored(PHONE).queues.music.line).toHaveLength(1000);
    const took = await warm(() => k.ok(k.call(PHONE, 'POST', '/api/play', { ref: album })));
    expect(took).toBeLessThan(1000);
  });
});

describe('[M2.layers/c] shows of many episodes', () => {
  it(
    'two hundred steps at once through one of 1,500 take under 3 s',
    { timeout: 60_000 },
    async () => {
      const many = await listener({ count: 1500 });
      await many.press(1);
      for (let from = 2; from < 900; from += 400) {
        const refs = Array.from({ length: 400 }, (_, n) => ({ ref: ep(from + n) }));
        await many.does('phone', { type: 'add', refs, how: 'end' });
      }
      const steps = Array.from({ length: 200 }, (): Told => ({ type: 'next' }));
      expect(await warm(() => many.does('phone', ...steps))).toBeLessThan(3000);
    },
  );

  it('Browse with sixty heard, of 200 each, takes under 700 ms', { timeout: 60_000 }, async () => {
    const many = await listener();
    const { userId, deviceId } = many.stored(PHONE);
    const add = many.db.prepare(
      `INSERT INTO index_items (source, upstream_id, kind, parent_id, library_id, title, creators, series,
         genres, published_at, duration, content_hash, version, created_at, updated_at)
       SELECT 'abs', @id, @kind, @parent, library_id, 'x', '[]', '[]', '[]', @at, 1800, 'x', 1, 1, 1
         FROM index_items WHERE upstream_id = '${X}'`,
    );
    const heard = many.db.prepare(
      `INSERT INTO play_history (device_id, seq, queue, source, upstream_id, played_at)
       VALUES (?, ?, 'spoken', 'abs', ?, ?)`,
    );
    many.db.transaction(() => {
      for (let show = 0; show < 60; show++) {
        const id = `s${show}`;
        add.run({ id, kind: 'show', parent: null, at: null });
        const episodes = Array.from({ length: 200 }, (_, n) => ({ id: `${id}e${n}`, at: 0 }));
        for (const [at, e] of episodes.entries()) {
          add.run({ id: e.id, kind: 'episode', parent: id, at });
        }
        keepPlayed(many.db, userId, 'abs', episodes);
        heard.run(deviceId, show, `${id}e150`, show);
      }
    })();
    const feed = () => many.ok(many.call(PHONE, 'GET', '/api/feed'));
    expect(await warm(feed)).toBeLessThan(700);
  });
});
