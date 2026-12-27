/**
 * Mixes through the real server: what plays from one, turn after turn, and where that leaves the runs of its
 * titles. `runsServer.ts` has the shows, with the recorded book, whose place on Audiobookshelf is in its first
 * chapter.
 */
import type { ListDetail, MediaRef, Queue } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { DAY, ep, kara, range, X, Y } from './adapters/http/runsServer.js';
import { bookRef, chapters, lone, ref } from './adapters/http/sessionsServer.js';
import { keepPlayed } from './store/played.js';
import { openRuns } from './store/runs.js';

type Kara = Awaited<ReturnType<typeof kara>>;
const [showX, showY] = [ref('abs', X), ref('abs', Y)];

/** A mix of `titles` that kara made, to play on her phone. */
async function mixOf(k: Kara, titles: MediaRef[]) {
  const made = k.call('kara-phone', 'POST', '/api/lists', { kind: 'mix', name: 'Both' });
  const { id } = await k.ok<ListDetail>(made);
  await k.ok(k.call('kara-phone', 'PUT', `/api/lists/${id}/items`, { refs: titles }));
  /** What plays: X's episodes as `X 5`, Y's as `Y 1`, and the book's chapters as `book 0`. */
  const now = () => {
    const { ref: on, chapter } = k.on() ?? {};
    if (on === undefined) return null;
    if (on.id === bookRef.id) return `book ${chapter}`;
    return `${on.id.startsWith(X) ? 'X' : 'Y'} ${on.id.split('-').at(-1)}`;
  };
  const play = async (start?: MediaRef) => {
    const body = start === undefined ? {} : { start };
    const url = `/api/lists/${id}/play`;
    const queue = await k.ok<Queue>(k.call('kara-phone', 'POST', url, body));
    await k.picks();
    return queue;
  };
  /** The next `count` turns, each once the one before it ended. */
  const turns = async (count: number) => {
    const said = [];
    for (let n = 0; n < count; n += 1) {
      await k.ends();
      said.push(now());
    }
    return said;
  };
  return { id, now, play, turns };
}

describe('a mix', () => {
  it.each(['youtube', 'spotify', 'auralis'] as const)(
    '[M2.mixes/a] alternates between a book and two shows from the latest run of each, and moves it on, in %s style',
    async (style) => {
      const k = await kara({ style });
      await k.press(4);
      await k.hear(600);
      await k.press(lone);
      const mix = await mixOf(k, [bookRef, showX, showY]);

      const queue = await mix.play();
      expect(queue.going).toEqual({ kind: 'playlist', list: mix.id, title: 'Both' });
      expect(mix.now()).toBe('book 0');
      expect(await k.picks()).toHaveLength(10);

      // X goes on in the middle of the episode it was left in.
      const { upcoming } = await k.session('kara-phone');
      expect(upcoming[0]).toMatchObject({ ref: ep(4), autoplay: true, startAt: 600 });
      expect(await mix.turns(6)).toEqual(['X 4', 'Y 1', 'book 1', 'X 5', 'Y 2', 'book 2']);

      expect(k.runs()).toEqual([[6, 'newer']]);
      expect(k.runs(Y)).toEqual([['y-3', 'newer']]);
      expect(k.runs(bookRef.id)).toEqual([[2, null]]);
    },
  );

  it('[M2.mixes/a] is over a chapter or an episode at Next, and starts the next one at its own start', async () => {
    const k = await kara();
    const mix = await mixOf(k, [bookRef, showX]);
    await mix.play();
    await k.hear(5);
    await k.next();
    await k.hear(600);
    await k.next();
    expect(mix.now()).toBe('book 1');
    expect(openRuns(k.db, k.userId, X)[0]).toMatchObject({ episode: ep(2).id, ms: 0 });
    // As the web plans it, by the book alone, whose place upstream is still in the chapter before.
    const plan = await k.play('kara-phone', bookRef);
    expect(plan.startAt).toBeCloseTo(chapters[1]!.start, 2);
    expect(plan.next).toEqual(ep(2));
    expect(mix.now()).toBe('book 1');
    expect(k.runs(bookRef.id)).toEqual([[1, null]]);
  });

  it('[M2.mixes/b] goes on without a title that runs out, though autoplay is off', async () => {
    const k = await kara({ heard: range(1, 4) });
    const autoplay = { music: true, spoken: false };
    await k.ok(k.call('kara-phone', 'PUT', '/api/settings', { autoplay }));
    const heard = range(1, 9).map((n) => ({ id: ep(n, Y).id, at: k.clock.now - DAY }));
    keepPlayed(k.db, k.userId, 'abs', heard);
    const mix = await mixOf(k, [showY, showX, bookRef]);

    await mix.play();
    expect(mix.now()).toBe('Y 10');
    expect(await mix.turns(8)).toEqual([
      'X 5',
      'book 0',
      'X 6',
      'book 1',
      'X 7',
      'book 2',
      'X 8',
      'book 3',
    ]);
    expect(await mix.turns(2)).toEqual(['X 9', 'X 10']);
  });
});
