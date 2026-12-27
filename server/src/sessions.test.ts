/**
 * Listening sessions and their queues through the real routes, on the recorded index and upstreams of
 * adapters/http/sessionsServer.ts.
 */
import type {
  CommandsAnswer,
  Following,
  ItemDetail,
  ListeningSession,
  MediaRef,
} from '@auralis/schema';
import { describe, expect, it, vi } from 'vitest';
import type { Told } from './adapters/http/commands.js';
import { type Recording } from './adapters/http/recording.js';
import { AUTOPLAY_MISSED, Sessions } from './queues/sessions.js';
import { emptyCounts, removeItem } from './libraryIndex/store.js';
import { savePosition } from './store/listening.js';
import {
  json,
  abs,
  albumTracks,
  otherTracks,
  book,
  show,
  otherShow,
  progressRead,
  ref,
  album,
  tracks,
  lone,
  bookRef,
  episode,
  nextEpisode,
  mixPick,
  mixed,
  chapters,
  bookChapters,
  NOW,
  server,
  refs,
  jf,
} from './adapters/http/sessionsServer.js';

describe('[M1.sessions/a] one listening session per device, through the API', () => {
  it('[M1.sessions/a] keeps two devices of one user in separate sessions and queues, across a restart', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'next'));

    const phone = await s.queue('kara-phone', 'music');
    expect(phone.current?.ref).toEqual(tracks[0]);
    expect(refs(phone.user)).toEqual([lone, ...tracks.slice(1)]);
    const laptop = await s.queue('kara-laptop', 'music');
    expect(laptop.current).toBeNull();
    expect(laptop.user).toEqual([]);

    await s.ok(s.put('kara-laptop', bookRef, 'now'));
    expect((await s.queue('kara-phone', 'spoken')).current).toBeNull();

    const listed = await s.ok<{ sessions: ListeningSession[] }>(
      s.call('kara-phone', 'GET', '/api/sessions'),
    );
    expect(
      listed.sessions.map((x) => ({
        device: x.deviceName,
        thisDevice: x.thisDevice,
        active: x.active,
        music: x.currents.music?.ref ?? null,
        spoken: x.currents.spoken?.ref ?? null,
      })),
    ).toEqual([
      { device: 'phone', thisDevice: true, active: 'music', music: tracks[0], spoken: null },
      { device: 'laptop', thisDevice: false, active: 'spoken', music: null, spoken: bookRef },
    ]);

    await s.restart();
    expect(await s.queue('kara-phone', 'music')).toEqual(phone);
    expect((await s.queue('kara-laptop', 'spoken')).current?.ref).toEqual(bookRef);
    expect((await s.queue('kara-laptop', 'music')).user).toEqual([]);
  });

  it('never reaches another person’s device: their list, queues and steps are their own', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const before = s.stored('kara-phone');

    const theirs = await s.ok<{ sessions: ListeningSession[] }>(
      s.call('otto-phone', 'GET', '/api/sessions'),
    );
    expect(theirs.sessions.map((x) => x.deviceName)).toEqual([]);
    expect((await s.queue('otto-phone', 'music')).current).toBeNull();
    await s.stepped('otto-phone', 'next');
    await s.tell('otto-phone', { type: 'switch', queue: 'spoken' });
    await s.ok(s.call('otto-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' }));

    const after = s.stored('kara-phone');
    expect({ ...after, autoplay: null, autoplayAt: null, radio: null }).toEqual({
      ...before,
      autoplay: null,
      autoplayAt: null,
      radio: null,
    });
    const ottos = await s.ok<{ sessions: ListeningSession[] }>(
      s.call('otto-phone', 'GET', '/api/sessions'),
    );
    expect(ottos.sessions.map((x) => [x.deviceName, x.thisDevice])).toEqual([['phone', true]]);
    expect(await s.ok(s.call('kara-phone', 'GET', '/api/settings'))).toMatchObject({
      queueStyle: 'youtube',
    });
  });
});

describe('[M2.layers] a queue in Auralis style, what is lined up a list of its own', () => {
  it('is whole and in order, across a restart and a change of the autoplay switches', async () => {
    const s = await server();
    await s.ok(s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'auralis' }));
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'end'));
    await s.ok(s.put('kara-phone', mixed, 'next'));
    await s.ok(
      s.call('kara-phone', 'PUT', '/api/settings', { autoplay: { music: false, spoken: true } }),
    );
    expect(s.stored('kara-phone').queues.music.line.map((entry) => entry.ref)).toEqual([lone]);
    await s.restart();

    const { queues, upcoming } = await s.session('kara-phone');
    expect(refs(queues.music.user)).toEqual([mixed]);
    expect(queues.music.context?.from).toMatchObject({ kind: 'album', ref: album });
    expect(refs(queues.music.context!.items)).toEqual(tracks.slice(1));
    expect(refs(queues.music.line)).toEqual([lone]);
    expect(upcoming.map((entry) => entry.ref)).toEqual([mixed, ...tracks.slice(1), lone]);
  });

  it('keeps the device’s place in an entry that waits, in whichever list', async () => {
    const s = await server();
    await s.ok(s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'auralis' }));
    await s.ok(s.put('kara-phone', album, 'now'));
    const { queues } = await s.tell('kara-phone', {
      type: 'add',
      refs: [{ ref: lone }],
      how: 'end',
    });
    const [second, last] = [queues.music.context!.items[0]!, queues.music.line[0]!];
    for (const { itemId } of [second, last]) {
      await s.tell('kara-phone', { type: 'position', itemId, ms: 7000, listened: 0, paused: true });
    }

    const { context, line } = s.stored('kara-phone').queues.music;
    expect(context?.items[0]?.position?.ms).toBe(7000);
    expect(line[0]?.position?.ms).toBe(7000);
  });
});

describe('[M2.settings] the queue style, one per person in PUT /api/settings', () => {
  it('[M2.settings] has every device of the person follow a change: an album played now plays from it on each', async () => {
    const s = await server();
    await s.ok(s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' }));

    for (const who of ['kara-phone', 'kara-laptop']) {
      await s.ok(s.put(who, album, 'now'));
      const q = await s.queue(who, 'music');
      expect(q.current?.ref, who).toEqual(tracks[0]);
      expect(q.user, who).toEqual([]);
      expect(q.context?.from, who).toMatchObject({ kind: 'album', ref: album });
      expect(s.stored(who).queueStyle, who).toBe('spotify');
    }
    expect(s.stored('otto-phone').queueStyle).toBe('youtube');
  });

  it('[M2.settings] folds what is left of each device’s album after its queue on a move back to YouTube Music style, at a new revision', async () => {
    const refreshes = vi.spyOn(Sessions.prototype, 'refreshAutoplay');
    const s = await server();
    await s.ok(s.call('kara-laptop', 'PUT', '/api/settings', { queueStyle: 'spotify' }));
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'end'));
    await s.ok(s.put('kara-laptop', album, 'now'));
    const before = {
      phone: await s.queue('kara-phone', 'music'),
      laptop: await s.queue('kara-laptop', 'music'),
    };
    expect(before.phone.user.map((e) => e.ref)).toEqual([lone]);
    // Every autoplay run so far is over, and none is on record: a run on record now is the move's.
    await Promise.all(refreshes.mock.results.map((r) => r.value as Promise<void>));
    refreshes.mockClear();
    s.db.prepare('UPDATE listening_sessions SET autoplay_at = NULL').run();

    await s.ok(s.call('kara-laptop', 'PUT', '/api/settings', { queueStyle: 'youtube' }));
    await Promise.all(refreshes.mock.results.map((r) => r.value as Promise<void>));
    refreshes.mockRestore();

    const phone = await s.queue('kara-phone', 'music');
    expect(phone.context).toMatchObject({ from: { kind: 'album', ref: album }, items: [] });
    expect(phone.user.map((e) => e.ref)).toEqual([lone, ...tracks.slice(1)]);
    expect(phone.rev).toBe(before.phone.rev + 1);
    const laptop = await s.queue('kara-laptop', 'music');
    expect(laptop.context?.items).toEqual([]);
    expect(laptop.user.map((e) => e.ref)).toEqual(tracks.slice(1));
    expect(laptop.rev).toBe(before.laptop.rev + 1);
    // Worked out again at the new revision, after the folded album's last song.
    for (const who of ['kara-phone', 'kara-laptop']) {
      expect(s.stored(who).autoplayAt, who).toBe(NOW);
      expect(s.stored(who).autoplay.music, who).toMatchObject({
        after: { ref: tracks.at(-1)! },
        picks: expect.arrayContaining([expect.objectContaining({ ref: mixed })]) as unknown,
      });
    }

    const stale = await s.send('kara-phone', [{ type: 'clear', queue: 'music' }], {
      rev: before.phone.rev,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(await s.queue('kara-phone', 'music')).toEqual(phone);
  });

  it('[M2.settings] keeps the stored style and every session as they were when a device fails to follow a change', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-laptop', album, 'now'));
    const before = {
      phone: await s.queue('kara-phone', 'music'),
      laptop: await s.queue('kara-laptop', 'music'),
    };
    const change = Sessions.prototype.change;
    let calls = 0;
    const failing = vi.spyOn(Sessions.prototype, 'change').mockImplementation(function (
      this: Sessions,
      ...args: Parameters<Sessions['change']>
    ) {
      calls += 1;
      if (calls === 2) throw new Error('the second device fails to follow');
      return change.apply(this, args);
    });

    const failed = await s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' });
    failing.mockRestore();

    expect(failed.statusCode).toBe(500);
    expect(calls).toBe(2);
    expect(await s.ok(s.call('kara-phone', 'GET', '/api/settings'))).toMatchObject({
      queueStyle: 'youtube',
    });
    for (const who of ['kara-phone', 'kara-laptop'] as const) {
      expect(s.stored(who).queueStyle, who).toBe('youtube');
      expect(await s.queue(who, 'music'), who).toEqual(
        before[who === 'kara-phone' ? 'phone' : 'laptop'],
      );
    }
  });

  it('[M2.settings] leaves every session alone when a change keeps the queue style', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const before = await s.queue('kara-phone', 'music');

    await s.ok(
      s.call('kara-laptop', 'PUT', '/api/settings', { queueStyle: 'youtube', theme: 'dark' }),
    );

    expect((await s.queue('kara-phone', 'music')).rev).toBe(before.rev);
  });
});

describe('[M2.layers/b] a change of queue style', () => {
  const style = (s: Awaited<ReturnType<typeof server>>, who: string, queueStyle: string) =>
    s.ok(s.call(who, 'PUT', '/api/settings', { queueStyle }));

  it('cuts every queue of the person anew, one put aside too, and reaches nobody else’s', async () => {
    const s = await server();
    for (const who of ['kara-phone', 'kara-laptop', 'otto-phone']) {
      await s.ok(s.put(who, album, 'now'));
      await s.ok(s.put(who, lone, 'next'));
      await s.ok(s.put(who, mixed, 'end'));
    }
    const was = new Map(
      ['kara-phone', 'kara-laptop', 'otto-phone'].map((who) => [who, s.stored(who)]),
    );

    await style(s, 'kara-phone', 'auralis');

    for (const who of ['kara-phone', 'kara-laptop']) {
      const { queues, rev } = s.stored(who);
      const { current, user, context, line } = queues.music;
      expect(refs(user), who).toEqual([lone]);
      expect(refs(context!.items), who).toEqual(tracks.slice(1));
      expect(refs(line), who).toEqual([mixed]);
      expect(current, who).toEqual(was.get(who)!.queues.music.current);
      expect(rev, who).toBe(was.get(who)!.rev + 1);
    }
    expect(s.stored('otto-phone').rev).toBe(was.get('otto-phone')!.rev);
    expect(s.stored('otto-phone').queues).toEqual(was.get('otto-phone')!.queues);
  });

  it('is no change of style when only autoplay is switched: every list stays as it was', async () => {
    const s = await server();
    await style(s, 'kara-phone', 'auralis');
    await s.ok(s.put('kara-phone', lone, 'now'));
    await s.ok(s.put('kara-phone', album, 'end'));
    await s.ok(s.put('kara-phone', mixed, 'next'));
    await s.ok(s.put('kara-phone', mixed, 'end'));
    const { queues } = s.stored('kara-phone');
    expect(queues.music.line).toHaveLength(tracks.length + 1);

    await s.ok(
      s.call('kara-phone', 'PUT', '/api/settings', { autoplay: { music: false, spoken: false } }),
    );

    expect(s.stored('kara-phone').queues).toEqual(queues);
  });

  it('keeps what was put last from the other queue waiting, through a restart as well', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', lone, 'now'));
    await s.ok(s.put('kara-phone', bookRef, 'end'));
    await style(s, 'kara-phone', 'auralis');
    await s.restart();

    const { upcoming } = await s.session('kara-phone');
    expect(upcoming[0]).toMatchObject({ ref: bookRef, queue: 'spoken' });
    const { active, currents } = await s.tell('kara-phone', { type: 'next' });
    expect(active).toBe('spoken');
    expect(currents.spoken?.ref).toEqual(bookRef);
  });
});

describe('changing a queue through the API', () => {
  it('answers 409 to a change made from an older revision, and keeps the newer queue', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const seen = await s.queue('kara-phone', 'music');
    await s.ok(s.put('kara-phone', lone, 'end', { rev: seen.rev }));
    const newer = await s.queue('kara-phone', 'music');

    for (const command of [
      { type: 'clear', queue: 'music' },
      { type: 'add', refs: [{ ref: lone }], how: 'next' },
      { type: 'next' },
      { type: 'switch', queue: 'spoken' },
    ] satisfies Told[]) {
      const late = await s.send('kara-phone', [{ type: 'repeat', mode: 'one' }, command], {
        rev: seen.rev,
      });
      expect(late.statusCode, command.type).toBe(409);
      expect(late.json()).toEqual({ error: 'stale_revision' });
    }
    expect(await s.queue('kara-phone', 'music')).toEqual(newer);
  });

  it('reorders and removes your queue’s entries by id, dropping an id it does not hold', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const q = await s.queue('kara-phone', 'music');
    const [second, third, ...rest] = q.user;

    const changed = await s.tell(
      'kara-phone',
      { type: 'move', itemId: third!.itemId, before: second!.itemId },
      { type: 'remove', itemIds: rest.slice(2).map((i) => i.itemId) },
    );
    expect(changed.queues.music.user).toEqual([third, second, ...rest.slice(0, 2)]);
    expect(changed.queues.music.current).toEqual(q.current);
    expect(changed.rev).toBe(q.rev + 1);

    const unknown = await s.ok<CommandsAnswer>(
      s.send('kara-phone', [{ type: 'remove', itemIds: [q.current!.itemId] }]),
    );
    expect(unknown.results).toMatchObject([{ outcome: 'dropped', reason: 'gone' }]);
    expect(unknown.session.queues.music.user).toEqual(changed.queues.music.user);
    expect(unknown.session.rev).toBe(changed.rev);
  });

  it('puts an item only into its own queue, and drops one the index does not hold', async () => {
    const s = await server();
    const both = await s.ok<CommandsAnswer>(
      s.send('kara-phone', [
        { type: 'add', refs: [{ ref: album }, { ref: episode }], how: 'now' },
        { type: 'add', refs: [{ ref: ref('abs', 'not-indexed') }], how: 'now' },
      ]),
    );
    expect(both.results).toMatchObject([
      { outcome: 'dropped', reason: 'mixed_kinds' },
      { outcome: 'dropped', reason: 'not_found' },
    ]);
    expect(both.session.queues.music.current).toBeNull();
    expect(both.session.rev).toBe(0);
  });

  it('enters a book as its chapters, read from Audiobookshelf as the person', async () => {
    const s = await server();
    const { spoken: q } = (
      await s.tell('kara-phone', { type: 'add', refs: [{ ref: bookRef }], how: 'now' })
    ).queues;
    expect(q.current).toMatchObject({ ref: bookRef, chapter: 0 });
    expect(q.user.map((i) => i.chapter)).toEqual(
      Array.from({ length: bookChapters - 1 }, (_, n) => n + 1),
    );
    expect(s.sent).toContain(`GET /api/items/${book.id}`);
  });
});

describe('stepping through the API', () => {
  it('autoplays radio when the queue runs out', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', tracks[13]!, 'now'));
    await s.autoplayed('kara-phone');

    const next = await s.stepped('kara-phone', 'next');
    expect(next.queues.music.current?.ref).toEqual(mixPick);
    const back = await s.stepped('kara-phone', 'back');
    expect(back.queues.music.current?.ref).toEqual(tracks[13]);
  });

  it('switches the controls to the other queue, pausing this one', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', bookRef, 'end'));
    const switched = await s.tell('kara-phone', { type: 'switch', queue: 'spoken' });
    expect(switched.active).toBe('spoken');
    expect(switched.queues.music.current?.ref).toEqual(tracks[0]);
    expect(switched.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 0 });
  });
});

describe('POST /api/play keeps the session', () => {
  it('makes the item current, and names the queue’s next item past what the plan plays', async () => {
    const s = await server();
    const planned = await s.play('kara-phone', album);
    expect(planned.next).toEqual(mixed);
    const q = await s.queue('kara-phone', 'music');
    expect(q.current?.ref).toEqual(tracks[0]);
    expect(refs(q.user)).toEqual(tracks.slice(1));

    await s.ok(s.put('kara-phone', lone, 'end'));
    const again = await s.play('kara-phone', album);
    expect(again.next).toEqual(lone);
    expect((await s.queue('kara-phone', 'music')).current?.ref).toEqual(tracks[0]);
  });

  it('steps on to an item the queue has next, recording the one before as played', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', lone, 'now'));
    await s.ok(s.put('kara-phone', tracks[0]!, 'next'));
    await s.play('kara-phone', tracks[0]!);

    const after = s.stored('kara-phone');
    expect(after.queues.music.current?.ref).toEqual(tracks[0]);
    expect(after.queues.music.user).toEqual([]);
    expect(after.history.map((h) => h.ref)).toEqual([lone]);
  });

  it('names autoplay’s kept pick as next when the queue has nothing after the item', async () => {
    const mix = jf('jf-instant-mix');
    // The recorded mix, answered for the album's first track.
    const path = `/Items/${tracks[0]!.id}/InstantMix`;
    const s = await server({ recordings: [{ ...mix, request: { ...mix.request, path } }] });
    await s.ok(s.put('kara-phone', tracks[0]!, 'now'));
    await s.autoplayed('kara-phone');

    expect((await s.play('kara-phone', tracks[0]!)).next).toEqual(tracks[13]);
  });

  it('starts where this device left off when that is newer than the upstream’s progress', async () => {
    const s = await server();
    const first = await s.play('kara-phone', bookRef);
    const current = s.stored('kara-phone').queues.spoken.current!;
    expect(current).toMatchObject({ ref: bookRef, chapter: 0 });
    const kara = s.stored('kara-phone');

    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', current.itemId, {
      ms: 90_000,
      takenAt: progressRead.lastUpdate + 1,
    });
    expect((await s.play('kara-phone', bookRef)).startAt).toBe(90);
    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', current.itemId, {
      ms: 90_000,
      takenAt: progressRead.lastUpdate - 1,
    });
    expect((await s.play('kara-phone', bookRef)).startAt).toBe(progressRead.currentTime);
    expect(first.startAt).toBe(0);
  });

  it('keeps a progress report’s position on the session; a read takes the newer of it and upstream', async () => {
    const s = await server();
    const { playId } = (await s.play('kara-phone', bookRef)).progressTarget;
    const taken = await s.ok<{ taken: boolean }>(
      s.call('kara-phone', 'POST', '/api/progress', {
        playId,
        seq: 0,
        position: 15,
        listened: 15,
        paused: false,
      }),
    );
    expect(taken.taken).toBe(true);
    expect((await s.queue('kara-phone', 'spoken')).position).toEqual({ ms: 15_000, takenAt: NOW });

    const kara = s.stored('kara-phone');
    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', kara.queues.spoken.current!.itemId, {
      ms: 5_000,
      takenAt: progressRead.lastUpdate - 1,
    });
    expect((await s.queue('kara-phone', 'spoken')).position).toEqual({
      ms: progressRead.currentTime * 1000,
      takenAt: progressRead.lastUpdate,
    });
  });

  it('leaves the session alone for an item the index does not hold, naming nothing next', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const before = s.stored('kara-phone');

    const unindexed = ref('abs', abs('item-play').request.path.split('/')[3]!);
    const planned = await s.play('kara-phone', unindexed);
    expect(planned.next).toBeUndefined();
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues]).toEqual([before.rev, before.queues]);
  });
});

describe('a plan of many tracks or chapters, through its progress reports', () => {
  it('[M1.sessions/b] moves the spoken queue to the chapter a book’s progress falls in, recording each chapter passed once; Next plays the chapter after it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    expect(plan.chapters.length).toBe(bookChapters);
    const third = plan.chapters[2]!;

    await s.progress('kara-phone', plan.progressTarget.playId, 0, third.start + 4);
    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 2 });
    expect(kept.queues.spoken.position).toEqual({
      ms: Math.round((third.start + 4) * 1000),
      takenAt: NOW,
    });
    expect(kept.history.map((h) => [h.ref, h.chapter])).toEqual([
      [bookRef, 0],
      [bookRef, 1],
    ]);

    await s.progress('kara-phone', plan.progressTarget.playId, 1, third.start + 9);
    expect(s.stored('kara-phone').history).toHaveLength(2);

    const next = await s.stepped('kara-phone', 'next');
    expect(next.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 3 });
  });

  it('[M1.sessions/c] plays an item put next mid-album right after the track the album is on, then the album goes on from the next track', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);
    expect(s.stored('kara-phone').queues.music.current?.ref).toEqual(tracks[2]);

    await s.ok(s.put('kara-phone', lone, 'next'));
    expect((await s.stepped('kara-phone', 'next')).queues.music.current?.ref).toEqual(lone);
    expect((await s.stepped('kara-phone', 'next')).queues.music.current?.ref).toEqual(tracks[3]);
    expect(s.stored('kara-phone').history.map((h) => h.ref)).toEqual([
      tracks[0],
      tracks[1],
      tracks[2],
      lone,
    ]);
  });

  it('[M1.sessions/d] goes Back from the track an album’s progress reached to the track before it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);

    expect((await s.stepped('kara-phone', 'back')).queues.music.current?.ref).toEqual(tracks[1]);
  });

  it('starts the album again at the track it reached, where the device left off in it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);

    const again = await s.play('kara-phone', album);
    expect(again.startAt).toBeCloseTo(plan.tracks[2]!.offset + 5, 3);
    expect(s.stored('kara-phone').queues.music.current?.ref).toEqual(tracks[2]);
  });
});

describe('[M1.sessions/d] a seek back within a plan, and reports from a play no longer current', () => {
  it('[M1.sessions/d] moves a book back to the chapter a seek lands in, keeping the position and leaving history alone; Next plays the chapter after it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[3]!.start + 6);
    const history = s.stored('kara-phone').history;
    expect(history.map((h) => h.chapter)).toEqual([0, 1, 2]);

    await s.progress('kara-phone', playId, 1, 30);
    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 1 });
    expect(kept.queues.spoken.position).toEqual({ ms: 30_000, takenAt: NOW });
    expect(kept.history).toEqual(history);
    const queued = await s.queue('kara-phone', 'spoken');
    expect(queued.current).toMatchObject({ ref: bookRef, chapter: 1 });
    expect(queued.position).toEqual({ ms: 30_000, takenAt: NOW });

    expect((await s.play('kara-phone', bookRef)).startAt).toBe(30);
    expect((await s.stepped('kara-phone', 'next')).queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 2,
    });
  });

  it('[M1.sessions/d] moves an album back to the track a seek lands in, keeping the position in it; Next plays the track after it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[9]!.offset + 5);
    const history = s.stored('kara-phone').history;
    expect(history.map((h) => h.ref)).toEqual(tracks.slice(0, 9));

    await s.progress('kara-phone', playId, 1, 30);
    const kept = s.stored('kara-phone');
    expect(kept.queues.music.current?.ref).toEqual(tracks[0]);
    expect(kept.queues.music.position).toEqual({ ms: 30_000, takenAt: NOW });
    expect(kept.history).toEqual(history);

    expect((await s.play('kara-phone', album)).startAt).toBeCloseTo(30, 3);
    expect((await s.stepped('kara-phone', 'next')).queues.music.current?.ref).toEqual(tracks[1]);
  });

  it('puts a track heard again after a seek back at the end of a repeating queue once', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    s.change('kara-phone', (value) => ({ ...value, repeat: 'queue' }));
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[2]!.offset + 5);
    await s.progress('kara-phone', playId, 1, 30);
    await s.progress('kara-phone', playId, 2, plan.tracks[3]!.offset + 5);

    const { music } = s.stored('kara-phone').queues;
    expect(music.current?.ref).toEqual(tracks[3]);
    expect(music.user.map((i) => i.ref)).toEqual([...tracks.slice(4), ...tracks.slice(0, 3)]);
  });

  it('[M1.sessions/d] follows a book resumed at the upstream’s newer position: later reports are kept and Next plays the following chapter', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.chapters[3]!.start + 6);
    const kara = s.stored('kara-phone');
    // Another device listened since: the upstream's progress is newer than this device's.
    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', kara.queues.spoken.current!.itemId, {
      ms: Math.round((plan.chapters[3]!.start + 6) * 1000),
      takenAt: progressRead.lastUpdate - 1,
    });

    const resumed = await s.play('kara-phone', bookRef);
    expect(resumed.startAt).toBe(progressRead.currentTime);
    const at = progressRead.currentTime + 2;
    const chapter = resumed.chapters.findLastIndex((c) => c.start <= at);
    await s.progress('kara-phone', resumed.progressTarget.playId, 0, at);
    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter });
    expect(kept.queues.spoken.position).toEqual({ ms: at * 1000, takenAt: NOW });

    expect((await s.stepped('kara-phone', 'next')).queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: chapter + 1,
    });
  });

  it('[M1.sessions/d] ignores a late report from a play a Next moved the session off', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, 30);
    await s.stepped('kara-phone', 'next');
    const before = s.stored('kara-phone');
    expect(before.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 2 });

    expect((await s.progress('kara-phone', playId, 1, 31)).taken).toBe(true);
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues, after.history]).toEqual([
      before.rev,
      before.queues,
      before.history,
    ]);
  });

  it('[M1.sessions/d] ignores a late report from a play a Back moved the session off; the play planned after it is followed', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, 90);
    expect((await s.stepped('kara-phone', 'back')).queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 1,
    });
    const before = s.stored('kara-phone');

    await s.progress('kara-phone', plan.progressTarget.playId, 1, 91);
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues, after.history]).toEqual([
      before.rev,
      before.queues,
      before.history,
    ]);

    const again = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', again.progressTarget.playId, 0, plan.chapters[2]!.start + 1);
    expect(s.stored('kara-phone').queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 2,
    });
  });

  it('[M1.sessions/d] ignores a late report from a play a Play now replaced', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, 30);
    await s.tell('kara-phone', { type: 'add', refs: [{ ref: bookRef }], how: 'now', from: 0 });
    const before = s.stored('kara-phone');
    expect(before.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 0 });

    await s.progress('kara-phone', playId, 1, 90);
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues, after.history]).toEqual([
      before.rev,
      before.queues,
      before.history,
    ]);
  });
});

describe('[M1.sessions/d] within one play, and where a step lands', () => {
  it('[M1.sessions/d] records a chapter at most once within one play, however a seek goes back and forward again; Back returns to the chapter before', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[3]!.start + 6);
    await s.progress('kara-phone', playId, 1, 30);
    await s.progress('kara-phone', playId, 2, plan.chapters[3]!.start + 6);

    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 3 });
    expect(kept.history.map((h) => h.chapter)).toEqual([0, 1, 2]);
    expect((await s.stepped('kara-phone', 'back')).queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 2,
    });
  });

  it('[M1.sessions/d] records a track at most once within one play, however a seek goes back and forward again; Back returns to the track before', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[9]!.offset + 5);
    await s.progress('kara-phone', playId, 1, 30);
    await s.progress('kara-phone', playId, 2, plan.tracks[9]!.offset + 5);

    const kept = s.stored('kara-phone');
    expect(kept.queues.music.current?.ref).toEqual(tracks[9]);
    expect(kept.history.map((h) => h.ref)).toEqual(tracks.slice(0, 9));
    expect((await s.stepped('kara-phone', 'back')).queues.music.current?.ref).toEqual(tracks[8]);
  });

  it('[M1.sessions/d] starts the plan after a Back at the start of the chapter Back returned to', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.chapters[2]!.start + 7);
    await s.stepped('kara-phone', 'back');

    const again = await s.play('kara-phone', bookRef);
    expect(again.startAt).toBeCloseTo(plan.chapters[1]!.start, 2);
    await s.progress('kara-phone', again.progressTarget.playId, 0, again.startAt);
    expect(s.stored('kara-phone').queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 1,
    });
  });

  it('[M1.sessions/d] starts the plan after a Back at the start of the track Back returned to', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);
    await s.stepped('kara-phone', 'back');

    expect((await s.play('kara-phone', album)).startAt).toBeCloseTo(plan.tracks[1]!.offset, 3);
  });

  it('[M1.sessions/d] starts the plan after a Next within a book at the start of the chapter it reached', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, 30);
    await s.stepped('kara-phone', 'next');

    expect((await s.play('kara-phone', bookRef)).startAt).toBeCloseTo(plan.chapters[2]!.start, 2);
  });

  it('[M1.sessions/d] resumes the entry it left off in where this device kept its position', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.chapters[2]!.start + 7);
    await s.stepped('kara-phone', 'back');
    const again = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', again.progressTarget.playId, 0, plan.chapters[1]!.start + 3);

    expect((await s.play('kara-phone', bookRef)).startAt).toBeCloseTo(
      plan.chapters[1]!.start + 3,
      3,
    );
  });
});

describe('autoplay, as a play or a Next meets it', () => {
  it('[M1.sessions/e] names the next episode on a first play, waiting for autoplay to work it out', async () => {
    const s = await server({ slow: { '/api/me': 100 } });
    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toEqual(nextEpisode);
    expect(s.sent).toContain(`POST /api/items/${show.id}/play/${episode.id}`);
  });

  it('goes on towards newer episodes while one is unplayed, and past the newest in the order the person chose, on a play under way too', async () => {
    const s = await server();
    const page = async (who: string) =>
      s.ok<ItemDetail>(s.call(who, 'GET', `/api/items/abs:${show.id}`));
    const sort = (order: 'oldest' | 'newest' | null, id = show.id, who = 'kara-phone') =>
      s.call(who, 'PUT', `/api/items/abs:${id}/sort`, { sort: order });
    const picked = (next: MediaRef, who: string) =>
      vi.waitFor(() => expect(s.stored(who).autoplay.spoken?.picks[0]?.ref).toEqual(next));
    const following = async (of: MediaRef, who = 'kara-phone') =>
      (await s.ok<Following>(s.call(who, 'GET', `/api/items/abs:${of.id}/following`))).items;
    const own = await page('kara-phone');
    expect(own.sort).toBe('oldest');

    expect((await s.play('kara-phone', episode)).next).toEqual(nextEpisode);
    const after = await following(episode);
    expect(after[0]).toMatchObject({ ref: nextEpisode, kind: 'episode', sub: own.title });
    await s.ok(sort('newest'));
    expect((await following(episode))[0]?.ref).toEqual(nextEpisode);
    const turned = await page('kara-laptop');
    expect(turned.sort).toBe('newest');
    expect(turned.episodes.map((e) => e.ref)).toEqual(own.episodes.map((e) => e.ref).reverse());
    expect((await s.play('kara-phone', episode)).next).toEqual(nextEpisode);

    // The newest has none newer, so for someone with no other run the page's order says what follows.
    const [newest, second] = refs(turned.episodes);
    await s.ok(s.put('otto-phone', newest!, 'now'));
    await picked(own.episodes[0]!.ref, 'otto-phone');
    await s.ok(sort('newest', show.id, 'otto-phone'));
    await picked(second!, 'otto-phone');
    expect((await following(newest!, 'otto-phone'))[0]?.ref).toEqual(second);

    await s.ok(sort(null));
    expect((await page('kara-phone')).sort).toBe('oldest');
    expect((await sort('newest', episode.id)).statusCode).toBe(404);
  });

  it.each([
    ['lined up', bookRef, []],
    ['paused, with another waiting to be called over', episode, [lone]],
  ] as const)(
    '[M2.layers/a] works out anew what follows an episode %s on a mark, not on a chosen order',
    async (_where, first, music) => {
      const mark = abs('episode-mark-finished');
      const path = mark.request.path.split('/').slice(0, -1).join('/');
      // The mark as recorded, answered for the episode after.
      const marked = { ...mark, request: { ...mark.request, path: `${path}/${nextEpisode.id}` } };
      const s = await server({ recordings: [marked] });
      const call = (method: 'PUT' | 'DELETE', url: string, body?: object) =>
        s.ok(s.call('kara-laptop', method, url, body));
      await call('PUT', '/api/settings', { queueStyle: 'auralis' });
      await s.ok(s.put('kara-phone', first, 'now'));
      for (const song of music) await s.ok(s.put('kara-phone', song, 'now'));
      await s.ok(s.put('kara-phone', first === episode ? bookRef : episode, 'end'));
      const { queues, rev } = s.stored('kara-phone');
      expect(queues.spoken.line.at(-1)?.called).toBe(first === episode ? true : undefined);
      const picked = (next: MediaRef | undefined) =>
        vi.waitFor(() => {
          const { after, picks } = s.stored('kara-phone').autoplay.spoken!;
          expect(after.ref).toEqual(episode);
          expect(picks[0]?.ref).toEqual(next);
        });
      await picked(nextEpisode);
      const { episodes } = await s.ok<ItemDetail>(
        s.call('kara-phone', 'GET', `/api/items/abs:${show.id}`),
      );
      const newest = episodes.at(-1)!.ref;

      s.clock.now += 1000;
      await call('PUT', `/api/played/abs:${nextEpisode.id}`);
      await picked(newest);
      await call('PUT', `/api/items/abs:${show.id}/sort`, { sort: 'newest' });
      await call('DELETE', `/api/played/abs:${nextEpisode.id}`);
      await picked(nextEpisode);
      // What is queued is as it was.
      expect(s.stored('kara-phone')).toMatchObject({ queues, rev });
    },
  );

  it('answers a play with nothing next once the wait is over, and keeps the pick worked out after', async () => {
    const s = await server({ slow: { '/api/me': 300 }, autoplayWaitMs: 30 });
    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toBeUndefined();
    await vi.waitFor(() =>
      expect(s.stored('kara-phone').autoplay.spoken?.picks[0]).toEqual({
        itemId: expect.any(String),
        ref: nextEpisode,
      }),
    );
  });

  it('never waits for autoplay when the queue has an item next', async () => {
    const s = await server({ slow: { '/api/me': 2_000 } });
    // A paused episode with nothing after it keeps every autoplay run waiting on Audiobookshelf.
    await s.ok(s.put('kara-phone', episode, 'now'));
    await s.ok(s.put('kara-phone', tracks[0]!, 'now'));
    await s.ok(s.put('kara-phone', lone, 'next'));
    const started = Date.now();
    expect((await s.play('kara-phone', tracks[0]!)).next).toEqual(lone);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('[M1.sessions/e] lets a Next at the queue’s end wait for the radio autoplay is still working out', async () => {
    const s = await server({ slow: { '/InstantMix': 200 } });
    await s.ok(s.put('kara-phone', tracks[13]!, 'now'));

    const next = await s.stepped('kara-phone', 'next');
    expect(next.queues.music.current?.ref).toEqual(mixPick);
  });

  it('works autoplay out again on a session that changed meanwhile, and logs a second miss', async () => {
    const s = await server({ slow: { '/InstantMix': 300 } });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await s.ok(s.put('kara-phone', tracks[13]!, 'now'));
    await wait(100);
    await s.tell('kara-phone', { type: 'switch', queue: 'spoken' });
    await wait(350);
    await s.tell('kara-phone', { type: 'switch', queue: 'music' });

    await vi.waitFor(() => expect(s.logs).toContain(AUTOPLAY_MISSED), { timeout: 2_000 });
    await vi.waitFor(() =>
      expect(s.stored('kara-phone').autoplay.music?.picks[0]).toEqual({
        itemId: expect.any(String),
        ref: mixPick,
      }),
    );
  });
});

describe('[M1.shell/e] Play now on an episode while another show plays', () => {
  it('[M1.shell/e] autoplays the next episode of the show played now, not the show it replaced', async () => {
    const s = await server();
    const other = ref(
      'abs',
      (json(abs('index-show-2')) as { media: { episodes: { id: string }[] } }).media.episodes[0]!
        .id,
    );
    await s.ok(s.put('kara-phone', other, 'now'));
    await vi.waitFor(() => expect(s.stored('kara-phone').autoplay.spoken).toBeTruthy());

    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toEqual(nextEpisode);
    expect(s.stored('kara-phone').queues.spoken.current?.ref).toEqual(episode);

    const next = await s.stepped('kara-phone', 'next');
    expect(next.queues.spoken.current?.ref).toEqual(nextEpisode);
  });
});

/**
 * [recorded], the episode play recorded for the serial show, as Audiobookshelf would answer it
 * for `episodeId` of `showId` under session `id`; with its close and a sync under that session.
 */
function episodePlayOf(showId: string, episodeId: string, id: string): Recording[] {
  const played = structuredClone(abs('episode-play'));
  played.call = `episode-play-${id}`;
  played.request.path = `/api/items/${showId}/play/${episodeId}`;
  Object.assign((played.response.body as { json: object }).json, {
    id,
    libraryItemId: showId,
    episodeId,
  });
  const closed = structuredClone(abs('episode-close'));
  closed.call = `episode-close-${id}`;
  closed.request.path = `/api/session/${id}/close`;
  return [played, closed, ...syncsFor([id])];
}

/** The recorded sync, answered under each of `ids`' sessions. */
function syncsFor(ids: string[]): Recording[] {
  return ids.map((id) => {
    const synced = structuredClone(abs('progress-sync'));
    synced.call = `sync-${id}`;
    synced.request.path = `/api/session/${id}/sync`;
    return synced;
  });
}

describe('[M1.shell/e] Play now on an episode while another show plays, as the web shell sends it', () => {
  const otherEpisode = ref(
    'abs',
    (json(abs('index-show-2')) as { media: { episodes: { id: string }[] } }).media.episodes[0]!.id,
  );
  const OTHER_SESSION = '00000000-0000-4000-8000-000000000002';
  const recordings = [
    ...episodePlayOf(otherShow.id, otherEpisode.id, OTHER_SESSION),
    ...syncsFor([(json(abs('episode-play')) as { id: string }).id]),
  ];
  const report = (seq: number, position: number, paused = false) => ({
    seq,
    position,
    listened: 1,
    paused,
  });

  it('[M1.shell/e] plays the next episode of the show played now once it ends, whatever lands late from the play it replaced', async () => {
    const s = await server({ recordings });
    const other = await s.play('kara-phone', otherEpisode);
    const otherId = other.progressTarget.playId;
    await s.progress('kara-phone', otherId, 0, 10);
    await s.progress('kara-phone', otherId, 1, 20);

    // Play now: the store closes the play it had, with a last report, then plans the episode.
    await s.ok(s.call('kara-phone', 'POST', `/api/play/${otherId}/close`, report(2, 21, true)));
    const plan = await s.play('kara-phone', episode);
    const playId = plan.progressTarget.playId;
    expect(plan.next).toEqual(nextEpisode);

    // A report from the replaced play, landing late, changes nothing.
    await s.call('kara-phone', 'POST', '/api/progress', { playId: otherId, ...report(3, 22) });
    await s.progress('kara-phone', playId, 0, 3);
    expect(s.stored('kara-phone').queues.spoken.current?.ref).toEqual(episode);

    // The episode ends: the store closes its play at its end, then steps on.
    const end = plan.tracks[0]!.duration;
    await s.ok(s.call('kara-phone', 'POST', `/api/play/${playId}/close`, report(1, end, true)));
    const next = await s.stepped('kara-phone', 'next');
    expect(next.queues.spoken.current?.ref).toEqual(nextEpisode);
  });
});

describe('[M1.shell/e] Play now after a Back while another show plays', () => {
  it('[M1.shell/e] plays the next episode of the show played now, not the episode Back left', async () => {
    const s = await server();
    const eps = (json(abs('index-show-2')) as { media: { episodes: { id: string }[] } }).media
      .episodes;
    const left = ref('abs', eps[0]!.id);
    await s.ok(s.put('kara-phone', ref('abs', eps[1]!.id), 'now'));
    await s.ok(s.put('kara-phone', left, 'now'));
    await s.stepped('kara-phone', 'back');

    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toEqual(nextEpisode);
    expect(s.stored('kara-phone').queues.spoken.user).toEqual([]);
    expect(s.stored('kara-phone').history.map((h) => h.ref)).toContainEqual(left);

    const next = await s.stepped('kara-phone', 'next');
    expect(next.queues.spoken.current?.ref).toEqual(nextEpisode);
  });
});

describe('an episode plays through its show', () => {
  it('opens the episode’s session on its show, and streams the episode’s own file', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', episode);
    expect(plan.tracks.map((t) => t.url)).toEqual([`/api/media/abs:${episode.id}/tracks/0`]);

    const streamed = await s.call('kara-phone', 'GET', plan.tracks[0]!.url);
    expect(streamed.statusCode).toBe(200);
    expect(s.sent).toContain(`GET ${abs('episode-file').request.path}`);
    expect(s.stored('kara-phone').queues.spoken.current?.ref).toEqual(episode);
  });
});

/** A recorded Jellyfin track's label: its title, its artists and its length in seconds. */
const trackLabel = (t: (typeof albumTracks)[number]) => ({
  title: t.Name,
  sub: (t.ArtistItems ?? []).map((a) => a.Name).join(', '),
  duration: t.RunTimeTicks! / 10_000_000,
});

describe('[M1.shell] what a plan names', () => {
  it('names a book by its title and author, with its art, as spoken', async () => {
    const s = await server();
    expect((await s.play('kara-phone', bookRef)).meta).toEqual({
      title: 'Three Poems from “Wild Angels”',
      sub: 'Ursula K. Le Guin',
      art: `/api/media/abs:${book.id}/art`,
      variant: 'spoken',
    });
  });

  it('names an episode by its title and its show, with the show’s art, as spoken', async () => {
    const s = await server();
    expect((await s.play('kara-phone', episode)).meta).toEqual({
      title: 'The Marshall Islands, Part Two: For the Good of Humanity and to End All Wars',
      sub: 'Marshall Islands: After the Bomb Dropped',
      art: `/api/media/abs:${show.id}/art`,
      variant: 'spoken',
    });
  });

  it('names a Jellyfin track by its title and artist, with its album’s art, as music', async () => {
    const s = await server();
    expect((await s.play('kara-phone', tracks[0]!)).meta).toEqual({
      title: 'Femininomenon',
      sub: 'Chappell Roan',
      art: `/api/media/jellyfin:${album.id}/art`,
      variant: 'music',
    });
  });

  it('names an album by its title and album artist, with its art, as music', async () => {
    const s = await server();
    expect((await s.play('kara-phone', album)).meta).toEqual({
      title: 'The Rise and Fall of a Midwest Princess',
      sub: 'Chappell Roan',
      art: `/api/media/jellyfin:${album.id}/art`,
      variant: 'music',
    });
  });

  it('names a book the index does not hold, with no art, since the art route would not serve it', async () => {
    const s = await server();
    const unindexed = ref('abs', abs('item-play').request.path.split('/')[3]!);
    expect((await s.play('kara-phone', unindexed)).meta).toEqual({
      title: 'Exhalation - Stories',
      sub: 'Ted Chiang',
      art: null,
      variant: 'spoken',
    });
  });
});

describe('[M1.shell] GET /api/sessions/this answers the queue page', () => {
  it('labels the current entry and your queue from the index: title, artists and length', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'next'));

    const view = await s.queue('kara-phone', 'music');
    expect(view.current).toMatchObject({ ref: tracks[0], ...trackLabel(albumTracks[0]!) });
    expect(view.user[0]).toMatchObject({ ref: lone, ...trackLabel(otherTracks[0]!) });
    expect(view.user.slice(1)).toEqual(
      albumTracks.slice(1).map((t) => expect.objectContaining({ ...trackLabel(t) })),
    );
    expect(view.played).toEqual([]);
    await vi.waitFor(async () =>
      expect((await s.queue('kara-phone', 'music')).autoplay?.ref).toEqual(mixed),
    );
  });

  it('labels a book’s chapter entries with the chapter, under the book’s title', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', bookRef, 'now'));

    const view = await s.queue('kara-phone', 'spoken');
    const [first, second] = chapters;
    expect(view.current).toMatchObject({
      ref: bookRef,
      chapter: 0,
      title: first!.title,
      sub: 'Three Poems from “Wild Angels”',
      duration: first!.end - first!.start,
    });
    expect(view.user[0]).toMatchObject({ chapter: 1, title: second!.title });
  });

  it('labels an episode with its show', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', episode, 'now'));

    expect((await s.queue('kara-phone', 'spoken')).current).toMatchObject({
      ref: episode,
      title: 'The Marshall Islands, Part Two: For the Good of Humanity and to End All Wars',
      sub: 'Marshall Islands: After the Bomb Dropped',
    });
  });

  it('names autoplay’s kept pick, labelled, without asking an upstream for it again', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', tracks[13]!, 'now'));
    await s.autoplayed('kara-phone');
    await s.queue('kara-phone', 'music');

    const asked = s.sent.length;
    const view = await s.queue('kara-phone', 'music');
    expect(view.autoplay).toEqual({ ref: mixPick, ...trackLabel(albumTracks[11]!) });
    expect(s.sent.slice(asked)).toEqual([]);
  });

  it('lists the session’s newest 20 plays, newest last, each labelled', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    for (let n = 0; n < 13; n += 1) await s.stepped('kara-phone', 'next');
    await s.ok(s.put('kara-phone', album, 'now'));
    for (let n = 0; n < 13; n += 1) await s.stepped('kara-phone', 'next');
    const history = s.stored('kara-phone').history;
    expect(history.length).toBeGreaterThan(20);

    const view = await s.queue('kara-phone', 'music');
    expect(view.played.map((p) => p.seq)).toEqual(history.slice(-20).map((h) => h.seq));
    const last = history.at(-1)!;
    const track = albumTracks.find((t) => t.Id === last.ref.id)!;
    expect(view.played.at(-1)).toEqual({
      seq: last.seq,
      queue: 'music',
      ref: last.ref,
      playedAt: last.playedAt,
      ...trackLabel(track),
    });
  });

  it('labels a track the index does not hold from Jellyfin, as the person', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    removeItem(s.db, 'jellyfin', tracks[0]!.id, emptyCounts());

    const view = await s.queue('kara-phone', 'music');
    expect(view.current).toMatchObject({ ref: tracks[0], ...trackLabel(albumTracks[0]!) });
    expect(s.sent).toContain(`GET /Items/${tracks[0]!.id}`);
  });

  it('labels a book the index does not hold, chapter by chapter, from Audiobookshelf as the person', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', bookRef, 'now'));
    removeItem(s.db, 'abs', book.id, emptyCounts());

    const view = await s.queue('kara-phone', 'spoken');
    const [first, second] = chapters;
    expect(view.current).toMatchObject({
      ref: bookRef,
      chapter: 0,
      title: first!.title,
      sub: 'Three Poems from “Wild Angels”',
      duration: first!.end - first!.start,
    });
    expect(view.user[0]).toMatchObject({ chapter: 1, title: second!.title });
    expect(s.sent).toContain(`GET /api/items/${book.id}`);
  });

  it('labels an episode the index does not hold with its show, finding the show from the person’s progress on Audiobookshelf', async () => {
    const s = await server({ recordings: [abs('me-finished')] });
    const first = show.mediaType === 'podcast' ? show.media.episodes[0]! : undefined;
    const ref1 = ref('abs', first!.id);
    await s.ok(s.put('kara-phone', ref1, 'now'));
    removeItem(s.db, 'abs', first!.id, emptyCounts());

    const view = await s.queue('kara-phone', 'spoken');
    expect(view.current).toMatchObject({
      ref: ref1,
      title: first!.title,
      sub: show.media.metadata.title,
      duration: first!.audioFile?.duration ?? null,
    });
    expect(s.sent).toEqual(expect.arrayContaining(['GET /api/me', `GET /api/items/${show.id}`]));
  });
});

describe('[M1.shell] a progress answer cuts the plan where the session plays something else next', () => {
  it('says nothing while the album plays on, and the end of its track once an item is put next', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    const before = await s.progress('kara-phone', playId, 0, plan.tracks[2]!.offset + 5);
    expect(before.endAt).toBeUndefined();

    await s.ok(s.put('kara-phone', lone, 'next'));
    const after = await s.progress('kara-phone', playId, 1, plan.tracks[2]!.offset + 6);
    expect(after.endAt).toBe(plan.tracks[3]!.offset);
  });

  it('cuts a book at the end of its chapter once an episode is put next', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[1]!.start + 3);
    await s.ok(s.put('kara-phone', episode, 'next'));

    const answer = await s.progress('kara-phone', playId, 1, plan.chapters[1]!.start + 4);
    expect(answer.endAt).toBe(plan.chapters[2]!.start);
  });

  it('stops an album at once when a report is already past the end of its track', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[2]!.offset + 5);
    await s.ok(s.put('kara-phone', lone, 'next'));
    await s.progress('kara-phone', playId, 1, plan.tracks[2]!.offset + 6);

    const late = plan.tracks[3]!.offset + 3;
    const answer = await s.progress('kara-phone', playId, 2, late);
    expect(answer.endAt).toBe(late);
  });

  it('stops a book at once when a report is already past the end of its chapter', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[1]!.start + 3);
    await s.ok(s.put('kara-phone', episode, 'next'));
    await s.progress('kara-phone', playId, 1, plan.chapters[1]!.start + 4);

    const late = plan.chapters[2]!.start + 2;
    const answer = await s.progress('kara-phone', playId, 2, late);
    expect(answer.endAt).toBe(late);
  });

  it('says nothing on the plan’s last entry, where the plan ends anyway', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const last = plan.tracks.at(-1)!;
    await s.progress('kara-phone', plan.progressTarget.playId, 0, last.offset + 5);
    await s.ok(s.put('kara-phone', lone, 'next'));

    const answer = await s.progress('kara-phone', plan.progressTarget.playId, 1, last.offset + 6);
    expect(answer.endAt).toBeUndefined();
  });
});

describe('[M1.shell] a Next or Back inside an album plans the rest of it as one gapless plan', () => {
  const urls = (refs: MediaRef[]) => refs.map((t) => `/api/media/jellyfin:${t.id}/tracks/0`);

  it('plans tracks 2 to the last, in order, starting at track 2, after a Next from track 1', async () => {
    const s = await server();
    const whole = await s.play('kara-phone', album);
    expect((await s.stepped('kara-phone', 'next')).queues.music.current?.ref).toEqual(tracks[1]);

    const plan = await s.play('kara-phone', tracks[1]!);
    expect(plan.tracks.map((t) => t.url)).toEqual(urls(tracks.slice(1)));
    expect(plan.startAt).toBe(plan.tracks[0]!.offset);
    expect(plan.tracks[1]!.offset).toBeCloseTo(plan.tracks[0]!.duration, 6);
    expect(plan.meta).toEqual(whole.meta);
  });

  it('moves the session on through the album as the plan reports from a later track', async () => {
    const s = await server();
    await s.play('kara-phone', album);
    await s.stepped('kara-phone', 'next');
    const plan = await s.play('kara-phone', tracks[1]!);

    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[1]!.offset + 5);
    expect(s.stored('kara-phone').queues.music.current?.ref).toEqual(tracks[2]);
    expect(s.stored('kara-phone').history.map((h) => h.ref)).toEqual(tracks.slice(0, 2));
  });

  it('plans from the track Back returned to on to the album’s last', async () => {
    const s = await server();
    const whole = await s.play('kara-phone', album);
    await s.progress('kara-phone', whole.progressTarget.playId, 0, whole.tracks[2]!.offset + 5);
    expect((await s.stepped('kara-phone', 'back')).queues.music.current?.ref).toEqual(tracks[1]);

    const plan = await s.play('kara-phone', tracks[1]!);
    expect(plan.tracks.map((t) => t.url)).toEqual(urls(tracks.slice(1)));
    expect(plan.startAt).toBe(0);
  });

  it('plans the track alone when the session plays something else after it', async () => {
    const s = await server();
    await s.play('kara-phone', album);
    await s.ok(s.put('kara-phone', lone, 'next'));

    const plan = await s.play('kara-phone', tracks[0]!);
    expect(plan.tracks.map((t) => t.url)).toEqual(urls([tracks[0]!]));
  });
});
