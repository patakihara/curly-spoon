/**
 * How long a queue of a thousand songs takes to change and to answer, through the real server: a
 * playlist played, then each thing done to it, with the answer that carries what plays next. This file
 * runs after every other test (`vitest.timing.config.ts`), so no other competes for the machine. Each
 * time is the median of several runs after a warm-up; nothing upstream is asked.
 */
import { randomUUID } from 'node:crypto';
import type { CommandsAnswer, ListDetail } from '@auralis/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Told } from '../adapters/http/commands.js';
import { kara as listener } from '../adapters/http/runsServer.js';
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

beforeAll(async () => {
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
}, 60_000);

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
