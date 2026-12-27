/**
 * Playlists edited while queues play from them, through the real server (`sessionsServer.ts`): music
 * lists of streamed songs and playlists of numbered episodes, on kara's phone and laptop and otto's phone.
 */
import type { ListDetail, MediaRef } from '@auralis/schema';
import { describe, expect, it, vi } from 'vitest';
import { ep, kara as listener } from './adapters/http/runsServer.js';
import { bookRef, ref } from './adapters/http/sessionsServer.js';
import { queued } from './queues/engine.js';
import { itemsOf, markPlayed } from './store/lists.js';
import { rememberTracks } from './store/streamedTracks.js';

type Style = 'youtube' | 'spotify' | 'auralis';
const STYLES: Style[] = ['youtube', 'spotify', 'auralis'];
const song = (n: number | string) => ref('ytmusic', `song-${n}`);
const songs = (...of: (number | string)[]) => of.map(song);
const eps = (...of: number[]) => of.map((n) => ep(n));

/** The people, with songs 1 to 40 to stream. */
async function people(style: Style = 'youtube') {
  const k = await listener({ style });
  const known = Array.from({ length: 40 }, (_, n) => ({
    id: song(n + 1).id,
    title: `Song ${n + 1}`,
    artists: ['Someone'],
    album: null,
    duration: 200,
    artUrl: null,
  }));
  rememberTracks(k.db, known, 1);
  const asks = <T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: object) =>
    k.ok<T>(k.call('kara-laptop', method, url, body));
  const set = (id: string, refs: MediaRef[]) =>
    asks<ListDetail>('PUT', `/api/lists/${id}/items`, { refs });
  const make = async (kind: 'music' | 'playlist', refs: MediaRef[], who = 'kara-laptop') => {
    const body = { kind, name: 'Mine' };
    const { id } = await k.ok<ListDetail>(k.call(who, 'POST', '/api/lists', body));
    await k.ok(k.call(who, 'PUT', `/api/lists/${id}/items`, { refs }));
    return id;
  };
  const plays = (id: string, who = 'kara-phone', start?: MediaRef) =>
    k.ok(k.call(who, 'POST', `/api/lists/${id}/play`, start === undefined ? {} : { start }));
  const at = (item: { ref: MediaRef } | null) => item?.ref.id.replace(/^(song|show-x)-/, '');
  /** What a device plays, then what follows it. */
  const line = (who = 'kara-phone', type: 'music' | 'spoken' = 'music') => {
    const queue = k.stored(who).queues[type];
    return [queue.current, ...queued(queue)].map(at).join(' ');
  };
  const idOf = (what: MediaRef, who = 'kara-phone') => {
    const { music, spoken } = k.stored(who).queues;
    return [...queued(music), ...queued(spoken)].find((item) => item.ref.id === what.id)!.itemId;
  };
  return Object.assign(k, { asks, set, make, start: plays, line, idOf });
}

describe('[M2.layers/e] editing a playlist changes the queues playing from it', () => {
  it.each(STYLES)(
    'adds, removes and reorders on every device of the person, in %s style',
    async (style) => {
      const k = await people(style);
      const id = await k.make('music', songs(1, 2, 3, 4));
      await k.start(id);
      await k.start(id, 'kara-laptop', song(3));

      await k.asks('POST', `/api/lists/${id}/items`, { ref: song(5) });
      expect([k.line(), k.line('kara-laptop')]).toEqual(['1 2 3 4 5', '3 4 5']);
      await k.set(id, songs(4, 1, 3, 6, 5));
      expect([k.line(), k.line('kara-laptop')]).toEqual(['1 4 3 6 5', '3 6 4 5']);
    },
  );

  it('a playlist of episodes too, but for one played already', async () => {
    const k = await people('auralis');
    markPlayed(k.db, k.userId, ep(9), k.clock.now);
    const id = await k.make('playlist', eps(1, 2, 3));
    await k.start(id);
    await k.does('phone', {
      type: 'position',
      itemId: k.on()!.itemId,
      ms: 60_000,
      listened: 60,
      paused: false,
    });
    await k.set(id, eps(3, 8, 9, 2));
    expect(k.line('kara-phone', 'spoken')).toBe('1 3 8 2');
    expect(k.stored('kara-phone').queues.spoken.position?.ms).toBe(60_000);
  });

  it('keeps a moved entry where it was put, and one taken out by hand out', async () => {
    const k = await people('auralis');
    const id = await k.make('music', songs(1, 2, 3, 4, 5));
    await k.start(id);
    await k.does('phone', { type: 'move', itemId: k.idOf(song(5)), before: k.idOf(song(2)) });
    await k.does('phone', { type: 'remove', itemIds: [k.idOf(song(3))] });
    await k.set(id, songs(1, 3, 4, 2, 5, 6));
    expect(k.line()).toBe('1 5 4 2 6');
  });

  it('another person playing the same songs is left alone, and so is a device playing something else', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3));
    const theirs = await k.make('music', songs(1, 2, 3), 'otto-phone');
    await k.start(theirs, 'otto-phone');
    await k.start(id);
    await k.does('laptop', { type: 'add', refs: [{ ref: song(2) }], how: 'now' });
    const was = ['otto-phone', 'kara-laptop'].map(k.stored);
    await k.set(id, songs(3));
    expect(k.line()).toBe('1 3');
    expect(['otto-phone', 'kara-laptop'].map(k.stored)).toMatchObject(
      was.map(({ rev, queues }) => ({ rev, queues })),
    );
  });

  it('writes no session, and moves no revision, when nothing in its queue changes', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3, 4));
    await k.start(id, 'kara-phone', song(3));
    const { rev, updatedAt } = k.stored('kara-phone');
    k.clock.now += 5000;
    await k.set(id, songs(2, 3, 4));
    await k.set(id, songs(2, 3, 4));
    await k.asks('POST', `/api/lists/${id}/items`, { ref: song(4) });
    expect(k.stored('kara-phone')).toMatchObject({ rev, updatedAt });
    await k.set(id, songs(2, 3));
    expect(k.stored('kara-phone').rev).toBe(rev + 1);
  });

  it('autoplay follows what is last now', async () => {
    const k = await people('auralis');
    const id = await k.make('playlist', eps(1, 2, 5));
    await k.start(id);
    const follows = (n: number) =>
      vi.waitFor(() => {
        const { spoken } = k.stored('kara-phone').autoplay;
        expect([spoken?.after.ref, spoken?.picks[0]?.ref]).toEqual([ep(n), ep(n + 1)]);
      });
    await follows(5);
    await k.set(id, eps(1, 5, 2));
    await follows(2);
    await k.asks('POST', `/api/lists/${id}/items`, { ref: ep(11) });
    await follows(11);
  });

  it('changes neither when either cannot be written', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3));
    await k.start(id, 'kara-laptop');
    await k.start(id);
    const phone = k.stored('kara-phone').deviceId;
    k.db.exec(`CREATE TRIGGER full BEFORE INSERT ON queue_items WHEN new.device_id = '${phone}'
      BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    const set = await k.call('kara-laptop', 'PUT', `/api/lists/${id}/items`, { refs: songs(1) });
    expect(set.statusCode).toBe(500);
    expect((await k.call('kara-laptop', 'DELETE', `/api/lists/${id}`)).statusCode).toBe(500);
    expect(itemsOf(k.db, id)).toEqual(songs(1, 2, 3));
    expect([k.line(), k.line('kara-laptop')]).toEqual(['1 2 3', '1 2 3']);
  });

  it.each(STYLES)('deleted, its entries stay queued on their own, in %s style', async (style) => {
    const k = await people(style);
    const id = await k.make('music', songs(1, 2, 3, 4));
    await k.start(id);
    await k.does('phone', { type: 'shuffle', on: true });
    const before = k.line();
    await k.asks('DELETE', `/api/lists/${id}`);
    expect(k.line()).toBe(before);
    const { music } = k.stored('kara-phone').queues;
    expect([music.groups, music.context]).toEqual([[], null]);
    const view = await k.session('kara-phone');
    expect(view.shuffle).toBe(false);
  });

  it('a listening list played as a queue does not change with it', async () => {
    const k = await people();
    const { id } = await k.asks<ListDetail>('POST', '/api/lists', {
      kind: 'listening',
      name: 'Mine',
    });
    await k.set(id, [bookRef]);
    await k.start(id);
    const { rev, queues } = k.stored('kara-phone');
    expect(queued(queues.spoken).length).toBeGreaterThan(1);
    await k.set(id, [ref('abs', 'show-x')]);
    expect(k.stored('kara-phone')).toMatchObject({ rev, queues });
  });
});

describe('[M2.layers/e] a playlist edited while a player is offline', () => {
  it('plays on what the player had, then as the playlist is', async () => {
    const k = await people('auralis');
    const id = await k.make('music', songs(1, 2, 3, 4, 5));
    await k.start(id);
    const [two, three, five] = [2, 3, 5].map((n) => k.idOf(song(n)));
    await k.set(id, songs(1, 4, 6, 5));
    const [took, moved, ...rest] = (
      await k.ok<{ results: { outcome: string; reason?: string }[] }>(
        k.send('kara-phone', [
          { type: 'remove', itemIds: [three!] },
          { type: 'move', itemId: five!, before: three! },
          { type: 'started', itemId: two!, ref: song(2) },
          { type: 'position', itemId: two!, ms: 100_000, listened: 100, paused: false },
        ]),
      )
    ).results;
    expect([took, moved]).toMatchObject([
      { outcome: 'dropped', reason: 'gone' },
      { outcome: 'dropped', reason: 'gone' },
    ]);
    expect(rest).toMatchObject([{ outcome: 'applied' }, { outcome: 'applied' }]);
    expect(k.line()).toBe('2 4 6 5');
    expect(k.stored('kara-phone').queues.music).toMatchObject({
      current: { itemId: two },
      position: { ms: 100_000 },
    });
    await k.does('phone', { type: 'next' });
    expect(k.line()).toBe('4 6 5');
  });

  it('a removed song it plays while the queue repeats comes round no more', async () => {
    const k = await people();
    const id = await k.make('music', songs(1, 2, 3));
    await k.start(id);
    await k.does('phone', { type: 'repeat', mode: 'queue' });
    const two = k.idOf(song(2));
    await k.set(id, songs(1, 3));
    await k.does('phone', { type: 'started', itemId: two, ref: song(2) });
    expect(k.line()).toBe('2 3 1');
    await k.does('phone', { type: 'next' }, { type: 'next' }, { type: 'next' });
    expect(k.line()).toBe('3 1');
  });
});

describe('[M2.layers/e] nothing goes from a queue to the playlist', () => {
  it.each(STYLES)('whatever is told to the queue, in %s style', async (style) => {
    const k = await people(style);
    const [music, episodes] = [
      await k.make('music', songs(1, 2, 3, 4, 5, 6)),
      await k.make('playlist', eps(1, 2, 3, 4)),
    ];
    const rows = () =>
      [music, episodes].map((id) =>
        k.db.prepare('SELECT * FROM list_items WHERE list_id = ? ORDER BY ord').all(id),
      );
    const lists = () => k.db.prepare('SELECT * FROM lists ORDER BY id').all();
    const was = [rows(), lists()];
    await k.start(episodes);
    await k.start(music);
    const tells = async (...commands: Parameters<typeof k.tell>[1][]) => {
      for (const command of commands) await k.does('phone', command);
      expect([rows(), lists()]).toEqual(was);
    };
    await tells(
      { type: 'add', refs: [{ ref: song(7) }], how: 'next' },
      { type: 'add', refs: [{ ref: song(8) }, { ref: song(9) }], how: 'end' },
      { type: 'move', itemId: k.idOf(song(6)), before: k.idOf(song(2)) },
      { type: 'remove', itemIds: [k.idOf(song(3))] },
      { type: 'shuffle', on: true },
      { type: 'shuffle', on: false },
      { type: 'repeat', mode: 'queue' },
      { type: 'next' },
      { type: 'back' },
      { type: 'started', itemId: k.idOf(song(4)), ref: song(4) },
    );
    await tells(
      { type: 'jump', itemId: k.idOf(song(5)) },
      { type: 'repeat', mode: 'off' },
      { type: 'switch', queue: 'spoken' },
      { type: 'remove', itemIds: [k.idOf(ep(2))] },
      { type: 'clear', queue: 'spoken' },
      { type: 'clear', queue: 'music' },
      { type: 'add', refs: [{ ref: song(2) }], how: 'now' },
      {
        type: 'position',
        itemId: k.stored('kara-phone').queues.spoken.current!.itemId,
        ms: 9000,
        listened: 9,
        paused: true,
      },
    );
    await k.asks('PUT', '/api/settings', {
      queueStyle: style === 'auralis' ? 'youtube' : 'auralis',
    });
    expect([rows(), lists()]).toEqual(was);
  });
});
