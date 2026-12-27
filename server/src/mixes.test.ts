/**
 * Mixes through the real server: what plays from one, turn after turn, and where that leaves the runs of its
 * titles. `runsServer.ts` has the shows, with the recorded book, whose place on Audiobookshelf is in its first
 * chapter.
 */
import { randomUUID } from 'node:crypto';
import type { ListDetail, MediaRef, Queue } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { DAY, ep, kara, LENGTH, range, X, Y } from './adapters/http/runsServer.js';
import { bookRef, chapters, episode, lone, ref } from './adapters/http/sessionsServer.js';
import { indexedRow } from './libraryIndex/store.js';
import { keepPlayed } from './store/played.js';
import { openRuns } from './store/runs.js';

type Kara = Awaited<ReturnType<typeof kara>>;
const [showX, showY] = [ref('abs', X), ref('abs', Y)];

/** An entry: X's episodes as `X 5`, Y's as `Y 1`, the book's chapters as `book 0`, and any other as `other`. */
function said(entry: { ref: MediaRef; chapter?: number } | null) {
  if (entry === null) return null;
  const { ref: on, chapter } = entry;
  if (on.id === bookRef.id) return `book ${chapter}`;
  const show = on.id.startsWith(X) ? 'X' : on.id.startsWith(Y) ? 'Y' : null;
  return show === null ? 'other' : `${show} ${on.id.split('-').at(-1)}`;
}

/** A mix of `titles` that kara made, to play on her phone. */
async function mixOf(k: Kara, titles: MediaRef[]) {
  const made = k.call('kara-phone', 'POST', '/api/lists', { kind: 'mix', name: 'Both' });
  const { id } = await k.ok<ListDetail>(made);
  await k.ok(k.call('kara-phone', 'PUT', `/api/lists/${id}/items`, { refs: titles }));
  const now = () => said(k.on());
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
  /** Changes its titles. */
  const set = (refs: MediaRef[]) =>
    k.ok(k.call('kara-phone', 'PUT', `/api/lists/${id}/items`, { refs }));
  /** The coming turns, as `now` names them. */
  const ahead = async (count: number) => {
    await k.picks();
    const { upcoming } = await k.session('kara-phone');
    return upcoming.slice(0, count).map((entry) => said(entry));
  };
  return { id, now, play, turns, set, ahead };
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

  it('[M2.mixes/a] ends a turn at Next and at a jump, whose passed over titles come round with what they had, and none at Back', async () => {
    const k = await kara();
    const mix = await mixOf(k, [showX, showY, bookRef]);
    await mix.play();
    await k.hear(600);
    await k.next();
    expect(mix.now()).toBe('Y 1');
    await k.back();
    expect(mix.now()).toBe('X 1');
    await k.next();
    expect(mix.now()).toBe('Y 1');

    expect(await mix.ahead(4)).toEqual(['book 0', 'X 2', 'Y 2', 'book 1']);
    const { upcoming } = await k.session('kara-phone');
    await k.does('phone', { type: 'jump', itemId: upcoming[2]!.itemId });
    expect(mix.now()).toBe('Y 2');
    expect(await mix.turns(4)).toEqual(['book 0', 'X 2', 'Y 3', 'book 1']);
  });

  it('[M2.mixes/a] has the same turns and runs from a player back from offline, past all it was given, as live', async () => {
    const order = [
      ...['X 1', 'Y 1', 'book 1', 'X 2', 'Y 2', 'book 2', 'X 3', 'Y 3', 'book 3'],
      ...['X 4', 'Y 4', 'X 5', 'Y 5', 'X 6'],
    ];
    const entryOf = (name: string) => {
      const [title, n] = [name.split(' ')[0], Number(name.split(' ')[1])];
      return title === 'book'
        ? { ref: bookRef, chapter: n }
        : { ref: ep(n, title === 'X' ? X : Y) };
    };
    const heard = async (late: boolean) => {
      const k = await kara();
      const mix = await mixOf(k, [bookRef, showX, showY]);
      await mix.play();
      const commands = order.flatMap((name, n) => {
        const at = k.clock.now + (n + 1) * 1000_000;
        const itemId = `00000000-0000-4000-8000-0000000000${10 + n}`;
        const { ref: on, chapter } = entryOf(name);
        const ms = chapter === undefined ? 600_000 : chapters[chapter]!.start * 1000 + 2000;
        const position = { ms: Math.round(ms), listened: 2, paused: false };
        return [
          { type: 'started' as const, itemId, ...entryOf(name), at },
          ...(on === bookRef || n % 2 === 0
            ? [{ type: 'position' as const, itemId, ...position, at: at + 600_000 }]
            : []),
        ];
      });
      if (late) {
        k.clock.now = commands.at(-1)!.at + 1000_000;
        await k.tell('kara-phone', ...commands, { type: 'next' });
      } else {
        for (const command of commands) {
          k.clock.now = command.at;
          await k.tell('kara-phone', command);
          await k.picks();
        }
        k.clock.now += 1000_000;
        await k.tell('kara-phone', { type: 'next' });
      }
      const runs = [X, Y, bookRef.id].map((title) =>
        openRuns(k.db, k.userId, title).map((run) => [run.episode, run.chapter, run.ms]),
      );
      const played = k.stored('kara-phone').history.map((play) => [said(play), play.skipped]);
      return { now: mix.now(), ahead: await mix.ahead(4), runs, played };
    };
    const live = await heard(false);
    expect(live).toMatchObject({ now: 'Y 6', ahead: ['X 7', 'Y 7', 'X 8', 'Y 8'] });
    expect(live.played).toEqual(['book 0', ...order].map((name) => [name, undefined]));
    expect(await heard(true)).toEqual(live);
  });

  it('[M2.mixes/a] plays a chapter a player went on to alone, and then the next title', async () => {
    const k = await kara();
    const mix = await mixOf(k, [bookRef, showX, showY]);
    await mix.play();
    const started = (chapter: number) =>
      k.does('phone', { type: 'started', itemId: randomUUID(), ref: bookRef, chapter });
    await started(2);
    expect(mix.now()).toBe('book 2');
    expect(await mix.ahead(4)).toEqual(['X 1', 'Y 1', 'book 3', 'X 2']);
    // Finished elsewhere meanwhile, the book has no turn for the chapter the player held.
    await k.ends();
    keepPlayed(k.db, k.userId, 'abs', [{ id: bookRef.id, at: k.clock.now + 1000 }]);
    k.clock.now += 5 * 60_000;
    await k.queue(ep(9));
    await k.does('phone', {
      type: 'remove',
      itemIds: [k.stored('kara-phone').queues.spoken.user[0]!.itemId],
    });
    expect(await mix.ahead(2)).toEqual(['Y 1', 'X 2']);
    await started(1);
    expect(mix.now()).toBe('book 1');
    expect(await mix.ahead(2)).toEqual(['Y 1', 'X 2']);
  });

  it('[M2.mixes/a] comes back first to the title something else interrupted, where it was', async () => {
    const k = await kara({ style: 'auralis' });
    const mix = await mixOf(k, [showX, showY, bookRef]);
    // Each started out of turn.
    await mix.play(showY);
    await k.hear(600);
    await k.press(episode);
    expect(await mix.ahead(3)).toEqual(['Y 1', 'X 1', 'book 0']);
    expect((await k.session('kara-phone')).upcoming[0]).toMatchObject({ startAt: 600 });
    expect(await mix.turns(2)).toEqual(['Y 1', 'X 1']);

    await mix.play(bookRef);
    await k.next();
    await mix.play(bookRef);
    expect(mix.now()).toBe('book 1');
    const { itemId } = k.on()!;
    const position = { ms: 40_000, listened: 19, paused: false };
    await k.does('phone', { type: 'position', itemId, ...position });
    await k.press(episode);
    expect(await mix.ahead(1)).toEqual(['book 1']);
    expect((await k.session('kara-phone')).upcoming[0]).toMatchObject({ startAt: 40 });
    await k.ends();
    expect(mix.now()).toBe('book 1');
    expect((await k.play('kara-phone', bookRef)).startAt).toBe(40);
  });

  it('[M2.mixes/a] takes its turns as its titles are changed while it plays, and what plays plays on', async () => {
    const k = await kara();
    const mix = await mixOf(k, [showX, showY]);
    await mix.play();
    await mix.turns(3);
    expect(mix.now()).toBe('Y 2');
    await mix.set([showX, showY, bookRef]);
    expect(await mix.ahead(3)).toEqual(['book 0', 'X 3', 'Y 3']);
    await mix.set([showX, bookRef]);
    expect(await mix.ahead(3)).toEqual(['book 0', 'X 3', 'book 1']);
    expect(await mix.turns(1)).toEqual(['book 0']);
    await mix.set([bookRef, showY, showX]);
    await mix.set([showY, showX, bookRef]);
    expect(mix.now()).toBe('book 0');
    expect(await mix.ahead(4)).toEqual(['Y 3', 'X 3', 'book 1', 'Y 4']);
  });

  it('[M2.mixes/a] is put aside by a digest and comes back with its next turn, though autoplay is off, until it is deleted', async () => {
    const k = await kara();
    const autoplay = { music: true, spoken: false };
    await k.ok(k.call('kara-phone', 'PUT', '/api/settings', { autoplay }));
    const news = indexedRow(k.db, 'abs', episode.id)!;
    k.db
      .prepare('UPDATE index_items SET published_at = ? WHERE upstream_id = ?')
      .run(k.clock.now - DAY, news.id);
    const shows = [ref('abs', news.parentId!)];
    const digest = await k.ok<ListDetail>(
      k.call('kara-phone', 'POST', '/api/lists', { kind: 'digest', name: 'News', shows }),
    );
    const playDigest = () => k.ok(k.call('kara-phone', 'POST', `/api/lists/${digest.id}/play`, {}));
    const mix = await mixOf(k, [showX, showY]);
    await mix.play();
    await k.hear(LENGTH - 1);
    await playDigest();
    expect(mix.now()).toBe('other');
    await k.press(ep(1, Y));
    expect(mix.now()).toBe('Y 1');
    expect(await mix.ahead(2)).toEqual(['X 2', 'Y 2']);

    await playDigest();
    await k.ok(k.call('kara-phone', 'DELETE', `/api/lists/${mix.id}`));
    expect(k.stored('kara-phone').saved.map(({ queue }) => queue.going)).toEqual([null]);
    await k.press(ep(1, Y));
    expect(mix.now()).toBe('Y 1');
    expect((await k.session('kara-phone')).upcoming).toEqual([]);

    const other = await mixOf(k, [showX, showY]);
    await other.play();
    await k.ok(k.call('kara-phone', 'DELETE', `/api/lists/${other.id}`));
    expect(mix.now()).toBe('X 2');
    const { queues, upcoming } = await k.session('kara-phone');
    expect([queues.spoken.going, upcoming]).toEqual([null, []]);
  });

  /** What keeps the queue going once each was played, or added, while a mix did. */
  it.each([
    ['youtube', { episode: null, page: null, book: null, playlist: null }],
    ['spotify', { episode: null, page: null, book: null, playlist: null }],
    ['auralis', { episode: 'mix', page: 'show', book: 'mix', playlist: 'mix' }],
  ] as const)(
    '[M2.mixes/a] ends as another thing takes its place, in %s style',
    async (style, ends) => {
      const k = await kara({ style });
      const mix = await mixOf(k, [bookRef, showX]);
      const other = await mixOf(k, [showY]);
      const made = k.call('kara-phone', 'POST', '/api/lists', { kind: 'playlist', name: 'Some' });
      const { id: playlist } = await k.ok<ListDetail>(made);
      const refs = [ep(1, Y), ep(2, Y)];
      await k.ok(k.call('kara-phone', 'PUT', `/api/lists/${playlist}/items`, { refs }));
      const now = { type: 'add', how: 'now' } as const;
      const plays: Record<string, Parameters<typeof k.does>[1]> = {
        episode: { ...now, refs: [{ ref: episode }] },
        page: { ...now, refs: [{ ref: ep(5, Y) }], of: { kind: 'show', ref: showY } },
        book: { ...now, refs: [{ ref: bookRef }] },
        playlist: { ...now, refs: [], of: { kind: 'list', list: playlist } },
        other: { ...now, refs: [], of: { kind: 'list', list: other.id } },
        next: { ...now, how: 'next', refs: [{ ref: episode }] },
        last: { ...now, how: 'end', refs: [{ ref: bookRef }] },
        music: { ...now, refs: [{ ref: lone }] },
      };
      const goes: Record<string, string | null> = {};
      for (const [what, command] of Object.entries(plays)) {
        await mix.play();
        await k.does('phone', command);
        const { going } = k.stored('kara-phone').queues.spoken;
        goes[what] =
          going === null
            ? null
            : going.kind === 'show'
              ? 'show'
              : going.list === mix.id
                ? 'mix'
                : 'other';
        if (what === 'book') expect(await mix.ahead(3)).toEqual(['book 1', 'book 2', 'book 3']);
        await k.does('phone', { type: 'clear', queue: 'spoken' });
      }
      expect(goes).toEqual({ ...ends, other: 'other', next: 'mix', last: 'mix', music: 'mix' });
    },
  );
});
