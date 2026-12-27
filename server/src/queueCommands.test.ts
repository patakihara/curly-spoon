/**
 * Whole things played, put next and put last by one command, and what the session then answers, through
 * the real server (`runsServer.ts`): the recorded album, music lists of streamed songs, playlists of
 * numbered episodes, and the recorded book, on kara's phone and laptop and otto's phone.
 */
import { randomUUID } from 'node:crypto';
import {
  type CommandsAnswer,
  entryIds,
  groupId,
  type ListDetail,
  type MediaRef,
  type Queue,
  QUEUE_SHOWN,
  type QueueType,
} from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import type { Told } from './adapters/http/commands.js';
import type { Recording } from './adapters/http/recording.js';
import { ep, kara as listener, X } from './adapters/http/runsServer.js';
import {
  abs,
  album,
  bookChapters,
  bookRef,
  chapters,
  json,
  ref,
  tracks,
} from './adapters/http/sessionsServer.js';
import { queued } from './queues/engine.js';
import { markPlayed } from './store/lists.js';
import { rememberTracks } from './store/streamedTracks.js';

type Style = 'youtube' | 'spotify' | 'auralis';
type How = 'now' | 'next' | 'end' | 'default';
const STYLES: Style[] = ['youtube', 'spotify', 'auralis'];
const PHONE = 'kara-phone';
const song = (n: number | string) => ref('ytmusic', `song-${n}`);
const songs = (...of: (number | string)[]) => of.map(song);
const eps = (...of: number[]) => of.map((n) => ep(n));
const showX = ref('abs', X);
const ofAlbum = { kind: 'album', ref: album } as const;
const ofShow = { kind: 'show', ref: showX } as const;
const ofList = (list: string, at?: number) => ({
  kind: 'list' as const,
  list,
  ...(at === undefined ? {} : { at }),
});

/** The people, with songs 1 to `count` to stream. */
async function people(style: Style = 'auralis', count = 40, recordings: Recording[] = []) {
  const k = await listener({ style, recordings });
  const batch = k.send;
  const known = Array.from({ length: count }, (_, n) => ({
    id: song(n + 1).id,
    title: `Song ${n + 1}`,
    artists: ['Someone'],
    album: null,
    duration: 200,
    artUrl: null,
  }));
  rememberTracks(k.db, known, 1);
  const make = async (kind: ListDetail['kind'], refs: MediaRef[], who = 'kara-laptop') => {
    const made = await k.ok<ListDetail>(
      k.call(who, 'POST', '/api/lists', { kind, name: `My ${kind}` }),
    );
    if (kind !== 'digest') await k.ok(k.call(who, 'PUT', `/api/lists/${made.id}/items`, { refs }));
    return made.id;
  };
  const set = (id: string, refs: MediaRef[]) =>
    k.ok(k.call('kara-laptop', 'PUT', `/api/lists/${id}/items`, { refs }));
  /** Sends commands as they are, made now unless they say when, and answers all of the answer. */
  const send = (...commands: (Told & { id?: string; at?: number })[]) => {
    k.clock.now += 1000;
    return k.ok<CommandsAnswer>(batch(PHONE, commands));
  };
  /** An `add` of `refs`, or of nothing but what `of` names. */
  const add = (how: How, refs: MediaRef[], more: object = {}) =>
    send({ type: 'add', refs: refs.map((ref) => ({ ref })), how, ...more });
  const short = (item: { ref: MediaRef; chapter?: number | undefined } | null) => {
    if (item === null) return '-';
    if (item.chapter !== undefined) return `ch${item.chapter + 1}`;
    const at = tracks.findIndex(({ id }) => id === item.ref.id);
    return at === -1 ? item.ref.id.replace(/^(song|show-x)-/, '') : `a${at + 1}`;
  };
  /** What a queue plays, then its lists as they are kept, `|` between them. */
  const lists = (type: QueueType = 'music') => {
    const { current, user, context, line } = k.stored(PHONE).queues[type];
    return [[current], user, context?.items ?? [], line]
      .map((l) => l.map(short).join(' '))
      .join(' | ');
  };
  const history = () =>
    k.stored(PHONE).history.map((h) => `${short(h)}${h.skipped ? ' skipped' : ''}`);
  return Object.assign(k, { make, set, send, add, short, lists, history });
}

const a = (from: number, to = 14) =>
  Array.from({ length: to - from + 1 }, (_, n) => `a${from + n}`).join(' ');

describe('[M2.layers/a] one command plays a whole thing, or from what was tapped in it', () => {
  it.each([
    ['youtube', `a7 | ${a(8)} 1 2 |  | `],
    ['spotify', `a7 | 1 2 | ${a(8)} | `],
    ['auralis', `a7 | 1 | ${a(8)} | 2`],
  ] as const)(
    'song 7 on its album’s page, with the rest after it, in %s style',
    async (style, then) => {
      const k = await people(style);
      await k.add('now', [song(9)]);
      await k.add('end', [song(2)]);
      await k.add('next', [song(1)]);

      const { results } = await k.add('now', [tracks[6]!], { of: ofAlbum });

      expect(results).toMatchObject([{ outcome: 'applied', entries: [{ ref: tracks[6] }] }]);
      expect(k.lists()).toBe(then);
      expect(k.history(), 'those before it neither played nor were passed over').toEqual(['9']);
    },
  );

  it.each(STYLES)('song 3 on a list’s page, and the list whole, in %s style', async (style) => {
    const k = await people(style);
    const id = await k.make('music', songs(1, 2, 3, 4, 5));
    const rest = (l: string) => (style === 'youtube' ? `${l} |  | ` : ` | ${l} | `);

    await k.add('now', [song(3)], { of: ofList(id) });
    expect(k.lists()).toBe(`3 | ${rest('4 5')}`);
    await k.send({ type: 'clear', queue: 'music' });
    await k.add('now', [], { of: ofList(id) });
    expect(k.lists()).toBe(`1 | ${rest('2 3 4 5')}`);
  });

  it('naming the thing itself is the thing whole', async () => {
    const k = await people();
    await k.add('now', [album], { of: ofAlbum });
    expect(k.lists()).toBe(`a1 |  | ${a(2)} | `);
    await k.add('now', [bookRef], { of: { kind: 'book', ref: bookRef }, from: 0 });
    expect(k.lists('spoken')).toMatch(/^ch1 \| {2}\| ch2 .* \| $/);
    await k.add('now', [], {
      of: { kind: 'book', ref: bookRef },
      from: Math.ceil(chapters[2]!.start * 1000),
    });
    expect(k.lists('spoken')).toMatch(/^ch3 \|/);
  });

  it.each([
    ['next', '9 | 3 |  | '],
    ['end', '9 |  |  | 3'],
    ['default', '9 | 3 |  | '],
  ] as const)('put in with %s, what was tapped is a single thing', async (how, then) => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3, 4, 5));
    await k.add('now', [song(9)]);
    await k.add(how, [song(3)], { of: ofList(id) });
    expect(k.lists()).toBe(then);
    expect(k.stored(PHONE).queues.music.groups).toEqual([]);
  });

  it('the plain button plays from there while nothing plays, or a podcast does', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3));
    await k.add('now', [ep(4)]);
    await k.add('default', [song(2)], { of: ofList(id) });
    expect(k.lists()).toBe('2 |  | 3 | ');
  });

  it.each([
    ['next', '9 | 8 |  | 1 2 7'],
    ['end', '9 | 8 |  | 7 1 2'],
    ['default', '9 | 8 |  | 7 1 2'],
  ] as const)('a list whole, with %s, is lined up as an album is', async (how, then) => {
    const k = await people();
    const id = await k.make('music', songs(1, 2));
    await k.add('now', [song(9)]);
    await k.add('next', [song(8)]);
    await k.add('end', [song(7)]);
    await k.add(how, [], { of: ofList(id) });
    expect(k.lists()).toBe(then);
  });

  it('an episode on its show’s page keeps the show going; from elsewhere it does not', async () => {
    const k = await people();
    const { session } = await k.add('now', [ep(3)], { of: ofShow });
    expect(session.queues.spoken.going).toMatchObject({ kind: 'show', ref: showX });
    await k.add('now', [bookRef], { from: 0 });
    await k.add('now', [ep(5)], { of: { kind: 'show', ref: ref('abs', 'show-y') } });
    expect(k.lists('spoken'), 'the book it played from stays').toMatch(/^5 \| {2}\| ch2 /);
    await k.add('now', [ep(6)], { of: ofShow });
    expect(k.lists('spoken')).toBe('6 |  |  | ');
  });

  it('Play on a show begins where its page does, by the page’s own sort, and goes on after that', async () => {
    const k = await people();
    await k.add('now', [showX], { of: { ...ofShow, sort: 'newest' } });
    expect(k.lists('spoken')).toBe('20 |  |  | ');
    expect(k.runs()).toEqual([[20, 'older']]);
    await k.add('now', [ep(20)], { of: { ...ofShow, sort: 'oldest' } });
    expect(k.runs()).toEqual([[20, 'older']]);
  });

  it('a page of only unplayed episodes makes a listen that never plays one heard', async () => {
    const heard = await listener({ heard: [4, 5] });
    const plays = async (of: object) => {
      heard.clock.now += 1000;
      const refs = [{ ref: ep(3) }];
      await heard.ok(
        heard.send(PHONE, [{ type: 'add', refs, how: 'now', of: { ...ofShow, ...of } }]),
      );
      return heard.following(ep(3));
    };
    expect((await plays({ unplayed: true })).slice(0, 2)).toEqual([6, 7]);
  });

  it('a page of all of them makes one that does', async () => {
    const k = await listener({ heard: [4, 5] });
    const refs = [{ ref: ep(3) }];
    await k.ok(k.send(PHONE, [{ type: 'add', refs, how: 'now', of: ofShow }]));
    expect((await k.following(ep(3))).slice(0, 2)).toEqual([4, 5]);
  });

  it('a list of episodes leaves out those played, but starts over one tapped', async () => {
    const k = await people();
    for (const n of [2, 4]) markPlayed(k.db, k.userId, ep(n), k.clock.now);
    const id = await k.make('playlist', eps(1, 2, 3, 4, 5));
    await k.add('now', [], { of: ofList(id) });
    expect(k.lists('spoken')).toBe('1 |  | 3 5 | ');
    const { session } = await k.add('now', [ep(4)], { of: ofList(id) });
    expect(k.lists('spoken')).toBe('4 |  | 5 | ');
    expect(session.currents.spoken?.startAt).toBe(0);
  });

  it('a book on a listening list goes on where the person is in it', async () => {
    const read = structuredClone(abs('progress-read'));
    const seconds = Math.ceil(chapters[2]!.start) + 5;
    (json(read) as { currentTime: number }).currentTime = seconds;
    const k = await people('auralis', 1, [read]);
    const id = await k.make('listening', [bookRef, showX]);

    const { session } = await k.add('now', [], { of: ofList(id) });

    expect(session.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 2 });
    expect(session.currents.spoken?.startAt).toBe(seconds);
    const items = k.stored(PHONE).queues.spoken.context!.items;
    expect(items.map(k.short).slice(0, bookChapters - 2)).toEqual([
      ...Array.from({ length: bookChapters - 3 }, (_, n) => `ch${n + 4}`),
      '1',
    ]);
    expect(k.history()).not.toContain('ch1 skipped');
  });

  it('kept shuffled, a song of the list plays first and all the others follow in some order', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3, 4, 5, 6));
    await k.add('now', [], { of: ofList(id) });
    await k.send({ type: 'shuffle', on: true });
    const { session } = await k.add('now', [song(4)], { of: ofList(id) });
    expect(session.shuffle).toBe(true);
    const items = session.queues.music.context!.items.map(k.short);
    expect([k.short(session.queues.music.current), items.toSorted()]).toEqual([
      '4',
      ['1', '2', '3', '5', '6'],
    ]);
  });

  it('an add says to shuffle a thing, or to play it in order, and it is kept so', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3, 4, 5, 6));
    const all = ['1', '2', '3', '4', '5', '6'];
    const plays = ({ session: { queues, shuffle } }: Awaited<ReturnType<typeof k.add>>) => ({
      shuffle,
      order: [queues.music.current, ...queues.music.context!.items].map(k.short),
    });

    const shuffled = plays(await k.add('now', [song(4)], { of: ofList(id), shuffle: true }));
    expect(shuffled.shuffle).toBe(true);
    expect(shuffled.order[0]).toBe('4');
    expect(shuffled.order).not.toEqual(['4', '5', '6']);
    expect(shuffled.order.toSorted()).toEqual(all);
    const again = plays(await k.add('now', [], { of: ofList(id) }));
    expect([again.shuffle, again.order.toSorted()]).toEqual([true, all]);

    const inOrder = { shuffle: false, order: all };
    expect(plays(await k.add('now', [], { of: ofList(id), shuffle: false }))).toEqual(inOrder);
    expect(plays(await k.add('now', [], { of: ofList(id) }))).toEqual(inOrder);
  });

  it('what cannot be played is dropped: a digest, a list of someone else’s, one with nothing left', async () => {
    const k = await people();
    const theirs = await k.make('music', songs(1), 'otto-phone');
    const digest = await k.make('digest', []);
    for (const list of [theirs, digest, await k.make('music', []), 'none']) {
      const { results } = await k.add('now', [], { of: ofList(list) });
      expect(results).toMatchObject([{ outcome: 'dropped', reason: 'not_found' }]);
    }
    expect(k.lists()).toBe('- |  |  | ');
  });

  it('nothing at all, two items of a thing, or a thing with no name is refused', async () => {
    const k = await people();
    const refs = songs(1, 2).map((ref) => ({ ref }));
    for (const more of [
      { refs: [] },
      { refs, of: ofAlbum },
      { refs: [], of: { kind: 'list' } },
      { refs: [], of: { kind: 'album', list: 'x' } },
    ]) {
      const add = { id: randomUUID(), at: k.clock.now, type: 'add', how: 'now', ...more };
      const answer = await k.call(PHONE, 'POST', '/api/sessions/this/commands', {
        sentAt: k.clock.now,
        commands: [add],
      });
      expect(answer.statusCode, JSON.stringify(more)).toBe(400);
    }
  });
});

describe('[M2.layers/a] several songs in one command', () => {
  it.each([
    ['youtube', '4 | 5 6 9 |  | '],
    ['spotify', '4 | 9 | 5 6 2 3 | '],
    ['auralis', '4 |  | 5 6 | 9'],
  ] as const)(
    'are one thing with no name, which a list played after them takes the place of, in %s style',
    async (style, then) => {
      const k = await people(style);
      const list = await k.make('music', songs(4, 5, 6));
      const id = randomUUID();
      const refs = songs(1, 2, 3).map((ref) => ({ ref }));
      const { session } = await k.send({ id, type: 'add', how: 'now', refs });
      const { current, context, groups } = session.queues.music;
      expect(groups).toEqual([{ id: groupId(id), from: null, shuffled: false }]);
      expect(context).toMatchObject({ group: groupId(id), from: null });
      expect(current?.group).toBe(groupId(id));

      await k.add('end', [song(9)]);
      await k.add('now', [], { of: ofList(list) });
      expect(k.lists()).toBe(then);
    },
  );

  it('keep no shuffle but the session’s', async () => {
    const k = await people('youtube');
    await k.add('now', songs(1, 2, 3));
    const { session } = await k.send({ type: 'shuffle', on: true });
    expect(session.shuffle).toBe(true);
    await k.add('now', songs(4, 5), { shuffle: false });
    expect(k.stored(PHONE).shuffle).toBe(true);
    expect(k.db.prepare('SELECT * FROM saved_shuffles').all()).toEqual([]);
  });

  it('may be five hundred', async () => {
    const k = await people('auralis', 500);
    const all = Array.from({ length: 500 }, (_, n) => song(n + 1));
    const { session } = await k.add('now', all);
    expect(session.queues.music.context!.items.length + session.queues.music.more.context).toBe(
      499,
    );
    const refs = [...all, song(1)].map((ref) => ({ ref }));
    const commands = [{ id: randomUUID(), at: k.clock.now, type: 'add', how: 'now', refs }];
    const more = await k.call(PHONE, 'POST', '/api/sessions/this/commands', {
      sentAt: k.clock.now,
      commands,
    });
    expect(more.statusCode).toBe(400);
  });
});

describe('[M2.layers/a] a play that says nothing of a list, as the released app’s', () => {
  it('leaves what was played from behind it in YouTube Music style, which a command does not', async () => {
    const k = await people('youtube');
    await k.add('now', songs(1, 2));
    await k.add('end', [song(9)]);
    await k.ok(k.call(PHONE, 'POST', '/api/play', { ref: album }));
    expect(k.lists()).toBe(`a1 | ${a(2)} 2 9 |  | `);
    await k.add('now', [], { of: ofAlbum });
    expect(k.lists()).toBe(`a1 | ${a(2)} 9 |  | `);
  });

  it('leaves the episodes behind one it opens too, which a command from its show’s page does not', async () => {
    const play = structuredClone(abs('episode-play'));
    play.request.path = `/api/items/${X}/play/${ep(5).id}`;
    const k = await people('youtube', 1, [play]);
    await k.add('now', eps(1, 2, 3));
    await k.ok(k.call(PHONE, 'POST', '/api/play', { ref: ep(5) }));
    expect(k.lists('spoken')).toBe('5 | 1 2 3 |  | ');
    await k.add('now', [ep(6)], { of: ofShow });
    expect(k.lists('spoken')).toBe('6 |  |  | ');
  });
});

describe('[M2.layers/a] the ids and the once-only of a whole thing', () => {
  it('its entries and its group go under ids a player works out, but for the tapped one’s own', async () => {
    const k = await people();
    const [id, itemId] = [randomUUID(), randomUUID()];
    const { session, results } = await k.send({
      id,
      type: 'add',
      how: 'now',
      refs: [{ ref: tracks[6]!, itemId }],
      of: ofAlbum,
    });
    const ids = entryIds(
      id,
      tracks.map((ref) => ({ ref })),
    );
    const { current, context } = session.queues.music;
    expect(current?.itemId).toBe(itemId);
    expect(context?.items.map((item) => item.itemId)).toEqual(ids.slice(7));
    expect([current?.group, context?.group]).toEqual([groupId(id), groupId(id)]);
    expect(results[0]?.entries).toEqual([{ itemId, ref: tracks[6] }]);
  });

  it('sent twice, in one batch or two, it applies once', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3));
    await k.add('now', [song(9)]);
    const add = {
      id: randomUUID(),
      type: 'add' as const,
      refs: [],
      how: 'end' as const,
      of: ofList(id),
    };
    const first = await k.send(add, add);
    const again = await k.send(add);
    expect([...first.results, ...again.results].map(({ outcome }) => outcome)).toEqual([
      'applied',
      'repeated',
      'repeated',
    ]);
    expect(k.lists()).toBe('9 |  |  | 1 2 3');
    expect(again.session.rev).toBe(first.session.rev);
  });

  it('an id an entry has already is not taken, and the result says which it got', async () => {
    const k = await people();
    const id = randomUUID();
    const taken = entryIds(id, [{ ref: tracks[1]! }])[0]!;
    await k.send({ type: 'add', refs: [{ ref: song(1), itemId: taken }], how: 'now' });
    await k.send({ type: 'add', refs: [{ ref: song(2) }], how: 'next' });
    const { results, session } = await k.send({
      id,
      type: 'add',
      refs: [],
      how: 'end',
      of: ofAlbum,
    });
    const second = session.queues.music.line[1]!;
    expect(second.itemId).not.toBe(taken);
    expect(results[0]?.entries).toEqual([{ itemId: second.itemId, ref: tracks[1] }]);
  });
});

describe('[M2.layers/a] a list edited while the phone was offline', () => {
  /** The phone played `from` of a list, then the song after it, while the list came to hold `then`. */
  const offline = async (tapped: number, next: number, then: number[], more = true) => {
    const k = await people();
    const list = await k.make('music', songs(1, 2, 3, 4, 5));
    const id = randomUUID();
    const at = k.clock.now;
    const nextId = entryIds(id, [{ ref: song(next) }])[0]!;
    await k.set(list, songs(...then));
    k.clock.now += 60_000;
    const { results } = await k.send(
      {
        id,
        at,
        type: 'add',
        refs: [{ ref: song(tapped) }],
        how: 'now',
        of: ofList(list, more ? tapped - 1 : undefined),
      },
      { at: at + 30_000, type: 'started', itemId: nextId, ref: song(next) },
    );
    return { k, results, nextId };
  };

  it('plays it as it is now, each entry still under the id the phone gave it', async () => {
    const { k, results, nextId } = await offline(2, 3, [5, 2, 6, 3, 4]);
    expect(results.map(({ outcome }) => outcome)).toEqual(['applied', 'applied']);
    expect(k.lists()).toBe('3 |  | 4 | ');
    expect(k.stored(PHONE).queues.music.current?.itemId).toBe(nextId);
    expect(k.history()).toEqual(['2', '6 skipped']);
  });

  it('one taken off it since still plays, and what is there now from its place on', async () => {
    const { k, results } = await offline(2, 3, [1, 3, 4, 6]);
    expect(results[0]).toEqual({ ...results[0], outcome: 'applied', entries: [expect.anything()] });
    expect(results[0]?.reason).toBeUndefined();
    expect(k.lists()).toBe('3 |  | 4 6 | ');
    expect(k.history()).toEqual(['2']);
  });

  it('with no place said, it plays on its own', async () => {
    const { k, results } = await offline(2, 9, [1, 3, 4], false);
    expect(results[0]).toMatchObject({ outcome: 'applied', reason: 'gone' });
    expect(k.lists()).toBe('9 |  |  | ');
    expect(k.history()).toEqual(['2']);
  });

  it('the list deleted meanwhile, the song still plays', async () => {
    const k = await people();
    const list = await k.make('music', songs(1, 2, 3));
    await k.ok(k.call('kara-laptop', 'DELETE', `/api/lists/${list}`));
    const { results } = await k.add('now', [song(2)], { of: ofList(list, 1) });
    expect(results).toMatchObject([{ outcome: 'applied', reason: 'gone' }]);
    expect(k.lists()).toBe('2 |  |  | ');
  });
});

describe('[M2.layers/a] an `add` as players sent it before', () => {
  it('applies as it did: a block, its ids, and those before its start passed over', async () => {
    const k = await people('youtube');
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const old = {
      type: 'add' as const,
      refs: songs(1, 2, 3).map((ref, n) => ({ ref, itemId: ids[n]! })),
      how: 'now' as const,
      start: 1,
    };
    const { results } = await k.send(old, {
      type: 'add',
      refs: [{ ref: album }],
      how: 'end',
    });
    expect(k.lists()).toBe(`2 | 3 ${a(1)} |  | `);
    expect(k.history()).toEqual(['1 skipped']);
    expect(results[0]?.entries).toEqual(songs(1, 2, 3).map((ref, n) => ({ itemId: ids[n], ref })));
    expect(results[1]?.entries).toHaveLength(14);
  });
});

describe('[M2.layers/a] what the session answers', () => {
  it('each list of a queue, what its entries came with and how, and the style', async () => {
    const k = await people();
    const list = await k.make('music', songs(1, 2, 3));
    await k.add('now', [], { of: ofList(list) });
    await k.add('next', [song(8)]);
    await k.add('next', [album]);
    const { session } = await k.add('end', [song(7)]);

    const { music } = session.queues;
    const [mine, theirs] = ['playlist', 'album'].map((kind) =>
      music.groups.find(({ from }) => from?.kind === kind),
    );
    expect(session.style).toBe('auralis');
    expect(mine).toEqual({
      id: music.context!.group,
      from: { kind: 'playlist', list, title: 'My music' },
      shuffled: false,
    });
    expect(music.context!.from).toEqual(mine!.from);
    expect(theirs?.from).toEqual({ kind: 'album', ref: album, title: expect.any(String) });
    expect(music.current).toMatchObject({ group: mine!.id, title: 'Song 1' });
    expect(music.context!.items.map(({ group, asked }) => [group, asked])).toEqual(
      Array.from({ length: 2 }, () => [mine!.id, undefined]),
    );
    expect(music.user).toMatchObject([{ asked: 'next', ref: song(8), title: 'Song 8' }]);
    expect(music.user[0]).not.toHaveProperty('group');
    expect(music.line).toHaveLength(15);
    expect(music.line[0]).toMatchObject({
      asked: 'next',
      group: theirs!.id,
      title: expect.any(String),
    });
    expect(music.line.at(-1)).toMatchObject({ asked: 'last', ref: song(7) });
    expect(music.more).toEqual({ user: 0, context: 0, line: 0 });
    expect(session.upcoming.slice(0, 3).map(({ group }) => group)).toEqual([
      undefined,
      mine!.id,
      mine!.id,
    ]);
  });

  it('what Back brings back under the command’s own id, so an offline player can name it', async () => {
    const k = await people();
    await k.add('now', [song(1)]);
    await k.add('end', [song(2)]);
    await k.send({ type: 'next' });
    const id = randomUUID();
    const { session } = await k.send({ type: 'back', id });
    expect(session.queues.music.current).toMatchObject({ itemId: id, ref: song(1) });
  });

  it('nothing the engine keeps for itself', async () => {
    const k = await people();
    const list = await k.make('music', songs(1, 2, 3, 4, 5));
    await k.add('now', [], { of: ofList(list) });
    const [two, three, four, five] = k.stored(PHONE).queues.music.context!.items;
    await k.send(
      { type: 'shuffle', on: true },
      { type: 'move', itemId: five!.itemId, before: two!.itemId },
      { type: 'remove', itemIds: [three!.itemId] },
      { type: 'next' },
    );
    await k.add('next', [ep(3)]);
    const { session } = await k.send({ type: 'back' });
    expect(four).toBeDefined();
    const marks = new Set<string>();
    JSON.stringify(session, (key, value: unknown) => {
      if (typeof key === 'string') marks.add(key);
      return value;
    });
    const kept = ['moved', 'out', 'place', 'walk', 'replayOf', 'after', 'addedAt', 'heard'];
    expect(kept.filter((key) => marks.has(key))).toEqual([]);
    expect([...session.queues.music.user, ...session.queues.music.context!.items]).toContainEqual(
      expect.objectContaining({ back: true }),
    );
  });

  it('the show that keeps going, and the queue called over once this one runs out', async () => {
    const k = await people();
    await k.add('now', [ep(3)], { of: ofShow });
    const { title } = (await k.add('now', [song(1)])).session.queues.spoken.going!;
    expect(title).toEqual(expect.any(String));
    expect((await k.session(PHONE)).switchAtEnd).toBeNull();
    const { session } = await k.add('end', [ep(9)]);
    expect(session.switchAtEnd).toBe('spoken');
    expect(session.queues.spoken.line).toMatchObject([{ called: true, asked: 'last' }]);
    const after = (await k.send({ type: 'next' })).session;
    expect([after.active, after.switchAtEnd]).toEqual(['spoken', null]);
  });

  it('what a queue was paused on, found though something waits ahead of it', async () => {
    const k = await people();
    await k.add('now', [ep(3)]);
    await k.hear(120);
    const { itemId } = k.on()!;
    await k.add('now', [song(1)]);
    expect((await k.session(PHONE)).currents.spoken).toMatchObject({ itemId, startAt: 120 });
    const { session } = await k.add('next', [ep(9)]);
    expect(session.queues.spoken.current).toBeNull();
    expect(session.queues.spoken.position).toBeNull();
    expect(session.queues.spoken.user.map(({ paused }) => paused)).toEqual([undefined, true]);
    expect(session.currents.spoken).toMatchObject({ itemId, paused: true, startAt: 120 });
    expect(session.currents.spoken?.tracks).not.toBeNull();
    expect(session.switchAfterCurrent).toBe('spoken');
  });

  it('the same queue from the list’s own play route', async () => {
    const k = await people();
    const list = await k.make('music', songs(1, 2, 3));
    const queue = await k.ok<Queue>(
      k.call(PHONE, 'POST', `/api/lists/${list}/play`, { start: song(2) }),
    );
    expect(k.lists()).toBe('2 |  | 3 | ');
    expect(queue).toMatchObject({
      current: { ref: song(2) },
      context: { from: { kind: 'playlist', list, title: 'My music' }, items: [{ ref: song(3) }] },
      line: [],
    });
  });
});

describe('[M2.layers/a] a queue of a thousand songs', () => {
  const thousand = async (style: Style) => {
    const k = await people(style, 1000);
    const list = await k.make('music', songs(...Array.from({ length: 1000 }, (_, n) => n + 1)));
    const answer = await k.add('now', [], { of: ofList(list) });
    return { k, list, answer };
  };
  const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

  it.each(STYLES)(
    'its first hundred are shown and the rest counted, under 150 KB, in %s style',
    async (style) => {
      const { k, answer } = await thousand(style);
      const { music } = answer.session.queues;
      const shown = style === 'youtube' ? music.user : music.context!.items;
      expect(shown).toHaveLength(QUEUE_SHOWN);
      expect(shown.at(-1)).toMatchObject({ title: 'Song 101' });
      expect(Object.values(music.more).toSorted((x, y) => y - x)).toEqual([899, 0, 0]);
      expect(answer.session.upcoming).toHaveLength(20);
      expect(bytes(answer)).toBeLessThan(150_000);

      // Every list full, and what goes in named by its command's answer.
      const id = await k.make('music', songs(...Array.from({ length: 1000 }, (_, n) => n + 1)));
      const more = await k.add('end', [], { of: ofList(id) });
      expect(queued(k.stored(PHONE).queues.music)).toHaveLength(1999);
      expect(bytes(more)).toBeLessThan(150_000);
      const { queues } = more.session;
      expect(queues.music.more.user + queues.music.more.context + queues.music.more.line).toBe(
        1999 - (style === 'youtube' ? 1 : style === 'spotify' ? 2 : 2) * QUEUE_SHOWN,
      );
    },
  );

  it('a position that moves nothing writes no entry of it anew', async () => {
    const { k, answer } = await thousand('auralis');
    k.db.exec(`
      CREATE TEMP TABLE written (item TEXT);
      CREATE TEMP TRIGGER put AFTER INSERT ON main.queue_items BEGIN INSERT INTO written VALUES (new.item_id); END;
      CREATE TEMP TRIGGER gone AFTER DELETE ON main.queue_items BEGIN INSERT INTO written VALUES (old.item_id); END;
    `);
    const { itemId } = answer.session.queues.music.current!;
    const { session } = await k.send({
      type: 'position',
      itemId,
      ms: 9000,
      listened: 9,
      paused: false,
    });
    expect(session.queues.music.position?.ms).toBe(9000);
    expect(session.rev).toBe(answer.session.rev);
    expect(k.db.prepare('SELECT COUNT(*) AS n FROM written').get()).toEqual({ n: 0 });
  });

  it('shuffled offline by a player that knew the first hundred, those play in its order, the rest in some', async () => {
    const { k, answer } = await thousand('auralis');
    const known = answer.session.queues.music.context!.items.map(({ itemId }) => itemId);
    const order = known.toReversed();
    await k.send({ type: 'shuffle', on: true, order });
    const items = k.stored(PHONE).queues.music.context!.items;
    expect(items.slice(0, QUEUE_SHOWN).map(({ itemId }) => itemId)).toEqual(order);
    const rest = items.slice(QUEUE_SHOWN).map((item) => Number(k.short(item)));
    expect(rest.toSorted((x, y) => x - y)).toEqual(Array.from({ length: 899 }, (_, n) => n + 102));
    expect(rest).not.toEqual(rest.toSorted((x, y) => x - y));
  });
});
