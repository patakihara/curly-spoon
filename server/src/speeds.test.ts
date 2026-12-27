/**
 * How fast a person plays each book and show, kept through the real routes on the recorded index and
 * upstreams of adapters/http/sessionsServer.ts.
 */
import { randomUUID } from 'node:crypto';
import type { CommandsAnswer, MediaRef, PlaybackPlan, SessionView } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import {
  bookRef,
  episode,
  nextEpisode,
  NOW,
  otherShow,
  ref,
  server,
  show,
  tracks,
} from './adapters/http/sessionsServer.js';

type Server = Awaited<ReturnType<typeof server>>;

const showRef = ref('abs', show.id);
const choose = (of: MediaRef, rate: number) => ({ type: 'speed' as const, of, rate });
const rates = ({ currents, upcoming }: SessionView) =>
  [currents.spoken, ...upcoming].map((entry) => entry?.speed?.rate);

/** What becomes of a speed sent as chosen at `at`. */
const sent = async (s: Server, who: string, of: MediaRef, rate: number, at = NOW) => {
  const { results } = await s.ok<CommandsAnswer>(
    s.call(who, 'POST', '/api/sessions/this/commands', {
      sentAt: s.clock.now,
      commands: [{ id: randomUUID(), at, ...choose(of, rate) }],
    }),
  );
  return results[0];
};
const planned = async (s: Server, who: string, of: MediaRef): Promise<PlaybackPlan['speed']> =>
  (await s.play(who, of)).speed;

describe('[M2.speed/a] the speed a person chose for a title', () => {
  it('[M2.speed/a] plays a book at it on their other device, and no other title or person', async () => {
    const s = await server();
    expect(await planned(s, 'kara-phone', bookRef)).toEqual({ of: bookRef, rate: 1 });

    await s.tell('kara-phone', choose(bookRef, 1.5));

    expect(await planned(s, 'kara-laptop', bookRef)).toEqual({ of: bookRef, rate: 1.5 });
    expect(await planned(s, 'kara-laptop', episode)).toEqual({ of: showRef, rate: 1 });
    expect(await planned(s, 'otto-phone', bookRef)).toEqual({ of: bookRef, rate: 1 });
  });

  it('[M2.speed/a] plays every episode of a show at it, those already queued included', async () => {
    const s = await server();
    await s.play('kara-phone', episode);

    const session = await s.tell('kara-phone', choose(showRef, 1.75));

    expect(session.upcoming.length).toBeGreaterThan(0);
    expect(new Set(rates(session))).toEqual(new Set([1.75]));
    await s.ok(s.put('kara-laptop', nextEpisode, 'now'));
    const { currents } = await s.session('kara-laptop');
    expect(currents.spoken).toMatchObject({
      ref: nextEpisode,
      speed: { of: showRef, rate: 1.75 },
    });
  });

  it('[M2.speed/a] plays every chapter of a book at it, and leaves the queue as it was', async () => {
    const s = await server();
    await s.play('kara-phone', bookRef);
    const before = await s.session('kara-phone');

    const after = await s.tell('kara-phone', choose(bookRef, 2));

    expect(new Set(rates(after))).toEqual(new Set([2]));
    expect(after.rev).toBe(before.rev);
    expect(after.queues).toEqual(before.queues);
  });

  it('[M2.speed/a] gives music none, and takes none for a song, an episode or a title it lacks', async () => {
    const s = await server();
    expect(await planned(s, 'kara-phone', tracks[0]!)).toBeUndefined();
    for (const of of [tracks[0]!, episode, ref('abs', 'gone')]) {
      expect(await sent(s, 'kara-phone', of, 1.5)).toMatchObject({
        outcome: 'dropped',
        reason: 'not_found',
      });
    }
  });
});

describe('[M2.speed/b] choices made on two devices', () => {
  it('[M2.speed/b] keeps the newest, though one made before it arrives later', async () => {
    const s = await server();
    const other = ref('abs', otherShow.id);
    await sent(s, 'kara-laptop', other, 1.25, NOW - 1_000);
    await sent(s, 'kara-phone', other, 2, NOW - 5_000);
    const rate = () =>
      s.db
        .prepare<[string], { rate: number }>('SELECT rate FROM speeds WHERE title_id = ?')
        .get(other.id)?.rate;
    expect(rate()).toBe(1.25);

    await sent(s, 'kara-phone', other, 0.8, NOW);
    expect(rate()).toBe(0.8);
  });
});
