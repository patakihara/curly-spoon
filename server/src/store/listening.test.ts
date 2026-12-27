import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommandResult, HistoryEntry, MediaRef, QueueItem } from '@auralis/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from './connection.js';
import { createDevice, deleteDevice } from './devices.js';
import {
  answeredCommands,
  COMMANDS_KEPT_MS,
  HISTORY_KEPT,
  digestQueued,
  DuplicateSavedQueue,
  emptyQueue,
  HistoryRewritten,
  listSessions,
  NotYourDigest,
  openSession,
  PositionWithoutItem,
  rememberCommands,
  saveAutoplay,
  savePosition,
  saveSession,
  StaleRevision,
  userPlays,
  type SessionItem,
  type SessionPlay,
  type SessionQueue,
  type SessionValue,
  type StoredSession,
} from './listening.js';
import { createList } from './lists.js';
import { writeSettings } from './settings.js';
import { upsertUser } from './users.js';

const song: MediaRef = { source: 'jellyfin', id: '0123456789abcdef0123456789abcdef' };
const album: MediaRef = { source: 'jellyfin', id: 'fedcba9876543210fedcba9876543210' };
const book: MediaRef = { source: 'abs', id: 'book-1' };
const show: MediaRef = { source: 'abs', id: 'show-1' };

const entry = (ref: MediaRef, chapter?: number): QueueItem => ({
  itemId: randomUUID(),
  ref,
  ...(chapter === undefined ? {} : { chapter }),
});

const value = (session: StoredSession): SessionValue => ({
  active: session.active,
  switchAfterCurrent: session.switchAfterCurrent,
  queueStyle: session.queueStyle,
  autoplayOn: session.autoplayOn,
  queues: session.queues,
  history: session.history,
  shuffle: session.shuffle,
  repeat: session.repeat,
  musicFrom: session.musicFrom,
  autoplay: session.autoplay,
  radio: session.radio,
  autoplayAt: session.autoplayAt,
  spokenDigest: session.spokenDigest,
  saved: session.saved,
});

let dir: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'auralis-listening-'));
  db = openDatabase(join(dir, 'auralis.db'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function twoDevices() {
  const user = upsertUser(db, { username: 'kara', role: 'member' });
  const phone = createDevice(db, { userId: user.id, kind: 'android', name: 'Phone' });
  const laptop = createDevice(db, { userId: user.id, kind: 'web', name: 'Laptop' });
  return { user, phone, laptop };
}

describe('[M1.sessions/a] one listening session per device', () => {
  it('keeps two devices of one user in separate sessions and queues, across a restart', () => {
    const { user, phone, laptop } = twoDevices();
    const onPhone = openSession(db, user.id, phone.id, 1000)!;
    openSession(db, user.id, laptop.id, 1000);

    const queued = entry(song);
    saveSession(db, user.id, phone.id, onPhone.rev, {
      ...value(onPhone),
      queues: {
        ...onPhone.queues,
        music: { ...emptyQueue(), user: [queued] },
      },
    });

    expect(openSession(db, user.id, phone.id)!.queues.music.user).toEqual([queued]);
    const laptopQueues = openSession(db, user.id, laptop.id)!.queues;
    expect(laptopQueues.music.user).toEqual([]);
    expect(laptopQueues.spoken.user).toEqual([]);

    db.close();
    db = openDatabase(join(dir, 'auralis.db'));
    expect(listSessions(db, user.id).map((s) => [s.deviceName, s.rev])).toEqual([
      ['Phone', 1],
      ['Laptop', 0],
    ]);
    expect(openSession(db, user.id, phone.id)!.queues.music.user).toEqual([queued]);
    expect(openSession(db, user.id, laptop.id)!.queues.music.user).toEqual([]);
  });

  it('deletes a device’s session, queues, history and autoplay picks with the device, and nothing else', () => {
    const { user, phone, laptop } = twoDevices();
    for (const device of [phone, laptop]) {
      const session = openSession(db, user.id, device.id)!;
      saveSession(db, user.id, device.id, session.rev, {
        ...value(session),
        queues: {
          ...session.queues,
          spoken: { ...emptyQueue(), current: entry(book, 0) },
        },
        history: [{ seq: 0, queue: 'music', ref: song, playedAt: 1 }],
        autoplay: { music: { after: { ref: song }, picks: [entry(album)] }, spoken: null },
        radio: { seed: song, tracks: [album] },
      });
    }

    deleteDevice(db, user.id, phone.id);

    expect(listSessions(db, user.id).map((s) => s.deviceId)).toEqual([laptop.id]);
    const rows = (table: string) =>
      db.prepare(`SELECT DISTINCT device_id FROM ${table}`).all() as { device_id: string }[];
    expect(rows('queue_items')).toEqual([{ device_id: laptop.id }]);
    expect(rows('play_history')).toEqual([{ device_id: laptop.id }]);
    expect(rows('autoplay_picks')).toEqual([{ device_id: laptop.id }]);
    expect(rows('radio_tracks')).toEqual([{ device_id: laptop.id }]);
  });

  it('never opens or lists a session on another user’s device', () => {
    const { user, phone } = twoDevices();
    const other = upsertUser(db, { username: 'sofia', role: 'member' });
    const own = openSession(db, user.id, phone.id)!;

    expect(openSession(db, other.id, phone.id)).toBeNull();
    expect(listSessions(db, other.id)).toEqual([]);
    expect(saveSession(db, other.id, phone.id, own.rev, value(own))).toBeNull();
    expect(openSession(db, user.id, phone.id)).toEqual(own);
  });
});

describe('a listening session in the store', () => {
  it('starts on first use with empty queues, music active, YouTube Music style, revision 0', () => {
    const { user, phone } = twoDevices();
    expect(listSessions(db, user.id)).toEqual([]);

    const session = openSession(db, user.id, phone.id, 1000);

    expect(session).toEqual({
      userId: user.id,
      deviceId: phone.id,
      active: 'music',
      switchAfterCurrent: null,
      queueStyle: 'youtube',
      autoplayOn: { music: true, spoken: true },
      queues: {
        music: emptyQueue(),
        spoken: emptyQueue(),
      },
      history: [],
      shuffle: false,
      repeat: 'off',
      musicFrom: 0,
      autoplay: { music: null, spoken: null },
      radio: null,
      autoplayAt: null,
      spokenDigest: null,
      saved: [],
      rev: 0,
      updatedAt: 1000,
    });
  });

  it('keeps everything a session holds, in order, and goes up one revision per write', () => {
    const { user, phone } = twoDevices();
    writeSettings(db, user.id, { queueStyle: 'spotify' }, 900);
    const session = openSession(db, user.id, phone.id, 1000)!;
    const written: SessionValue = {
      active: 'spoken',
      switchAfterCurrent: 'music',
      queueStyle: 'spotify',
      autoplayOn: { music: true, spoken: true },
      queues: {
        music: {
          ...emptyQueue(),
          current: { ...entry(song), replayOf: 0 },
          user: [
            { ...entry(song), walk: -1, replayOf: 0 },
            { ...entry(album), walk: 0, position: { ms: 4_000, takenAt: 1200 } },
            { ...entry(song), place: 0 },
            { ...entry(song), again: 2, heard: { seconds: 9.5, toldAt: 1400, playId: null } },
          ],
          context: {
            group: 'playing',
            from: { kind: 'album', ref: album },
            items: [
              { ...entry(song), place: 1, group: 'playing' },
              { ...entry(song), place: 0, again: 1 },
            ],
          },
          line: [{ ...entry(song), group: 'imported', asked: 'last' }],
          groups: [
            { id: 'imported', from: { kind: 'list', list: 'list-1' }, shuffled: true },
            { id: 'playing', from: { kind: 'album', ref: album }, shuffled: false },
          ],
        },
        spoken: {
          ...emptyQueue(),
          current: {
            ...entry(book, 2),
            after: 1,
            heard: { seconds: 0, toldAt: null, playId: 'play-1' },
          },
          position: { ms: 61_000, takenAt: 1500 },
          user: [entry(book, 3), entry(book, 4)],
          going: { kind: 'show', ref: show },
        },
      },
      history: [
        { seq: 0, queue: 'music', ref: song, playedAt: 10 },
        { seq: 1, queue: 'spoken', ref: book, chapter: 1, playedAt: 20, after: 0 },
        { seq: 2, queue: 'music', ref: album, playedAt: 25, skipped: true },
      ],
      shuffle: true,
      repeat: 'queue',
      musicFrom: 2,
      autoplay: {
        music: { after: { ref: song }, picks: [entry(album), entry(song)] },
        spoken: { after: { ref: book, chapter: 2 }, picks: [] },
      },
      radio: { seed: song, tracks: [album, song] },
      autoplayAt: 1500,
      spokenDigest: null,
      saved: [],
    };

    const saved = saveSession(db, user.id, phone.id, session.rev, written, 2000);

    expect(saved).toEqual({
      ...written,
      userId: user.id,
      deviceId: phone.id,
      rev: 1,
      updatedAt: 2000,
    });
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
    expect(listSessions(db, user.id)).toEqual([
      {
        deviceId: phone.id,
        deviceName: 'Phone',
        active: 'spoken',
        switchAfterCurrent: 'music',
        currents: {
          music: { itemId: written.queues.music.current!.itemId, ref: song },
          spoken: { itemId: written.queues.spoken.current!.itemId, ref: book, chapter: 2 },
        },
        rev: 1,
        updatedAt: 2000,
      },
    ]);
  });

  it('keeps a thing with no name, played from or lined up, live or put aside', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const digest = createList(db, user.id, { kind: 'digest', name: 'Science' });
    const queue: SessionQueue = {
      ...emptyQueue(),
      context: { group: 'g', from: null, items: [{ ...entry(song), group: 'g' }] },
      line: [{ ...entry(album), group: 'later', asked: 'last' }],
      groups: [
        { id: 'later', from: null, shuffled: true, out: [{ ref: song }] },
        { id: 'g', from: null, shuffled: false },
      ],
    };
    const written: SessionValue = {
      ...value(start),
      queues: { music: queue, spoken: emptyQueue() },
      saved: [{ owner: digest.id, queue, autoplay: null, savedAt: 1 }],
    };
    saveSession(db, user.id, phone.id, start.rev, written);
    const { queues, saved } = openSession(db, user.id, phone.id)!;
    expect(queues.music).toEqual(queue);
    expect(saved[0]!.queue).toEqual(queue);
  });

  it.each(['user', 'context', 'line'] as const)(
    'keeps everything an entry carries in %s, live or put aside',
    (list) => {
      const { user, phone } = twoDevices();
      const start = openSession(db, user.id, phone.id)!;
      const digest = createList(db, user.id, { kind: 'digest', name: 'Science' });
      const groups = [{ id: 'g', from: { kind: 'book' as const, ref: book }, shuffled: true }];
      const full = (): SessionItem => ({
        ...entry(book, 3),
        walk: 0,
        replayOf: 1,
        position: { ms: 61_000, takenAt: 900 },
        list: digest.id,
        again: 2,
        place: 4,
        heard: { seconds: 9.5, toldAt: 1400, playId: 'play-1' },
        group: 'g',
        asked: 'next',
        called: true,
      });
      const holding = (): SessionQueue => {
        const items = [full(), { ...full(), asked: 'last' as const }, entry(song)];
        return {
          ...emptyQueue(),
          ...(list === 'context'
            ? { context: { group: 'g', from: { kind: 'book', ref: book }, items } }
            : { [list]: items }),
          groups,
        };
      };
      const written: SessionValue = {
        ...value(start),
        queues: { music: holding(), spoken: holding() },
        saved: [{ owner: digest.id, queue: holding(), autoplay: null, savedAt: 1 }],
      };

      const saved = saveSession(db, user.id, phone.id, start.rev, written)!;

      expect(value(saved)).toEqual(written);
      expect(openSession(db, user.id, phone.id)).toEqual(saved);
    },
  );

  it('keeps what came with a current item, and only the groups its entries name', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const current: SessionItem = { ...entry(song), group: 'g', asked: 'last', called: true };
    const group = { id: 'g', from: { kind: 'album' as const, ref: album }, shuffled: false };

    const saved = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: {
        ...start.queues,
        music: { ...emptyQueue(), current, groups: [group, { ...group, id: 'played' }] },
      },
    })!;

    expect(saved.queues.music).toEqual({ ...emptyQueue(), current, groups: [group] });
  });

  it('[M2.layers/a] keeps which entry waits paused, what was taken out of a group and what a play came with', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const from = { kind: 'book' as const, ref: book };
    const spoken: SessionQueue = {
      ...emptyQueue(),
      user: [{ ...entry(book, 2), group: 'g', paused: true }, entry(show)],
      groups: [{ id: 'g', from, shuffled: false, out: [{ ref: book, chapter: 4 }, { ref: song }] }],
    };
    const played: SessionPlay = { seq: 0, queue: 'spoken', ref: book, playedAt: 5, group: 'g' };

    saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: { ...start.queues, spoken },
      history: [played],
    });

    const again = openSession(db, user.id, phone.id)!;
    expect(again.queues.spoken).toEqual(spoken);
    expect(again.history).toEqual([played]);
  });

  it('[M2.layers/e] keeps which entry a person moved, in a queue put aside too', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const moved: SessionQueue = { ...emptyQueue(), user: [{ ...entry(show), moved: true }] };
    const written = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: { ...start.queues, spoken: moved },
      saved: [{ owner: null, queue: moved, autoplay: null, savedAt: 1 }],
    })!;
    const again = openSession(db, user.id, phone.id)!;
    expect(again).toEqual(written);
    expect([again.queues.spoken, again.saved[0]!.queue]).toEqual([moved, moved]);
  });

  it('keeps a list of a person’s own as what a queue plays from, under the id it has', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const from = { kind: 'list' as const, list: 'list-1' };
    const music = {
      ...emptyQueue(),
      context: { group: 'g', from, items: [{ ...entry(song), group: 'g' }] },
      groups: [{ id: 'g', from, shuffled: false }],
    };

    saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: { ...start.queues, music },
    });

    expect(openSession(db, user.id, phone.id)!.queues.music).toEqual(music);
  });

  it('reads the queue style and the autoplay switches from its person’s settings, on every device, and a save leaves it alone', () => {
    const { user, phone, laptop } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    openSession(db, user.id, laptop.id);

    const saved = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queueStyle: 'spotify',
      autoplayOn: { music: false, spoken: false },
    });
    expect(saved!.queueStyle).toBe('youtube');
    expect(saved!.autoplayOn).toEqual({ music: true, spoken: true });

    writeSettings(db, user.id, { queueStyle: 'spotify', autoplay: { spoken: false } }, 2000);
    for (const { id } of [phone, laptop]) {
      expect(openSession(db, user.id, id)).toMatchObject({
        queueStyle: 'spotify',
        autoplayOn: { music: true, spoken: false },
      });
    }
    expect(openSession(db, user.id, phone.id)!.rev).toBe(saved!.rev);
  });

  it('refuses a write made from an older revision, and keeps the newer one', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const first = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      active: 'spoken',
    });

    expect(() =>
      saveSession(db, user.id, phone.id, start.rev, {
        ...value(start),
        switchAfterCurrent: 'music',
      }),
    ).toThrow(StaleRevision);
    expect(openSession(db, user.id, phone.id)).toEqual(first);
  });

  const plays = (from: number, to: number): HistoryEntry[] =>
    Array.from({ length: to - from }, (_, n) => ({
      seq: from + n,
      queue: 'music' as const,
      ref: song,
      playedAt: from + n,
    }));

  it('keeps only the newest plays, forgetting the oldest only as new plays push them out', () => {
    const { user, phone } = twoDevices();
    let session = openSession(db, user.id, phone.id)!;

    session = saveSession(db, user.id, phone.id, session.rev, {
      ...value(session),
      history: plays(0, HISTORY_KEPT + 20),
    })!;
    expect(session.history.map((h) => h.seq)).toEqual(
      plays(20, HISTORY_KEPT + 20).map((h) => h.seq),
    );

    session = saveSession(db, user.id, phone.id, session.rev, {
      ...value(session),
      history: [...session.history.slice(1), ...plays(HISTORY_KEPT + 20, HISTORY_KEPT + 21)],
    })!;
    expect(session.history.map((h) => h.seq)).toEqual(
      plays(21, HISTORY_KEPT + 21).map((h) => h.seq),
    );

    const overTrimmed = [
      ...session.history.slice(2),
      ...plays(HISTORY_KEPT + 21, HISTORY_KEPT + 22),
    ];
    expect(() =>
      saveSession(db, user.id, phone.id, session.rev, { ...value(session), history: overTrimmed }),
    ).toThrow(HistoryRewritten);
    expect(openSession(db, user.id, phone.id)).toEqual(session);
  });

  it('keeps every play when Back walks the history: replays are marked, no play is forgotten', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const played = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      history: plays(0, 3),
    })!;

    const music = {
      ...emptyQueue(),
      current: { ...entry(song), replayOf: 1 },
      user: [{ ...entry(song), walk: 0, replayOf: 2 }],
    };
    const walked = saveSession(db, user.id, phone.id, played.rev, {
      ...value(played),
      queues: { ...played.queues, music },
    })!;

    expect(openSession(db, user.id, phone.id)!.history).toEqual(plays(0, 3));
    expect(openSession(db, user.id, phone.id)!.queues.music).toEqual(music);
    for (const removed of [plays(0, 2), [...plays(0, 1), ...plays(2, 3)], []]) {
      expect(() =>
        saveSession(db, user.id, phone.id, walked.rev, { ...value(walked), history: removed }),
      ).toThrow(HistoryRewritten);
    }
    expect(openSession(db, user.id, phone.id)).toEqual(walked);
  });

  it('takes an unchanged play back whether its missing chapter is left out or undefined', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const played = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      history: plays(0, 2),
    })!;

    const resaved = saveSession(db, user.id, phone.id, played.rev, {
      ...value(played),
      history: played.history.map((h) => ({ ...h, chapter: undefined })),
    });

    expect(resaved?.history).toEqual(plays(0, 2));
  });

  it('refuses a save that edits a stored play, reuses its number or adds an older one', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const played = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      history: [
        { seq: 0, queue: 'music', ref: song, playedAt: 10 },
        { seq: 1, queue: 'music', ref: album, playedAt: 20 },
      ],
    })!;

    const edited = [played.history[0]!, { ...played.history[1]!, ref: song }];
    expect(() =>
      saveSession(db, user.id, phone.id, played.rev, { ...value(played), history: edited }),
    ).toThrow(HistoryRewritten);
    const relinked = [played.history[0]!, { ...played.history[1]!, after: 0 }];
    expect(() =>
      saveSession(db, user.id, phone.id, played.rev, { ...value(played), history: relinked }),
    ).toThrow(HistoryRewritten);

    const reused: HistoryEntry[] = [
      played.history[0]!,
      { seq: 1, queue: 'spoken', ref: book, chapter: 0, playedAt: 30 },
    ];
    expect(() =>
      saveSession(db, user.id, phone.id, played.rev, { ...value(played), history: reused }),
    ).toThrow(HistoryRewritten);

    const gapped = saveSession(db, user.id, phone.id, played.rev, {
      ...value(played),
      history: [...played.history, { seq: 3, queue: 'music', ref: song, playedAt: 30 }],
    })!;
    expect(() =>
      saveSession(db, user.id, phone.id, gapped.rev, {
        ...value(gapped),
        history: [...gapped.history, { seq: 2, queue: 'music', ref: album, playedAt: 40 }],
      }),
    ).toThrow(HistoryRewritten);

    expect(openSession(db, user.id, phone.id)).toEqual(gapped);
  });

  it('keeps what a queue is playing from after its list runs out', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const from = { kind: 'album' as const, ref: album };
    const playing = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: {
        ...start.queues,
        music: {
          ...emptyQueue(),
          current: entry(song),
          context: { group: 'g', from, items: [entry(song)] },
        },
      },
    })!;

    const ranOut = saveSession(db, user.id, phone.id, playing.rev, {
      ...value(playing),
      queues: {
        ...playing.queues,
        music: { ...playing.queues.music, context: { group: 'g', from, items: [] } },
      },
    })!;

    expect(ranOut.queues.music.context).toMatchObject({ from, items: [] });
    expect(openSession(db, user.id, phone.id)!.queues.music).toEqual(ranOut.queues.music);
  });

  it('keeps autoplay’s picks and radio run until the session drops them', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const picked = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      autoplay: { music: { after: { ref: song }, picks: [entry(album)] }, spoken: null },
      radio: { seed: song, tracks: [] },
    })!;
    expect(openSession(db, user.id, phone.id)!.radio).toEqual({ seed: song, tracks: [] });

    saveSession(db, user.id, phone.id, picked.rev, {
      ...value(picked),
      autoplay: { music: null, spoken: { after: { ref: book, chapter: 9 }, picks: [] } },
      radio: null,
    });

    const read = openSession(db, user.id, phone.id)!;
    expect(read.autoplay).toEqual({
      music: null,
      spoken: { after: { ref: book, chapter: 9 }, picks: [] },
    });
    expect(read.radio).toBeNull();
  });

  it('keeps the device’s last position in its current item, and never one without an item', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const position = { ms: 125_000, takenAt: 4000 };
    const saved = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: {
        ...start.queues,
        music: { ...emptyQueue(), current: entry(song), position },
      },
    })!;

    expect(openSession(db, user.id, phone.id)!.queues.music.position).toEqual(position);
    expect(() =>
      saveSession(db, user.id, phone.id, saved.rev, {
        ...value(saved),
        queues: { ...saved.queues, spoken: { ...emptyQueue(), position } },
      }),
    ).toThrow(PositionWithoutItem);
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('keeps a position for the current item it was taken in, leaving the revision alone', () => {
    const { user, phone, laptop } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const playing = entry(song);
    const saved = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: {
        ...start.queues,
        music: { ...emptyQueue(), current: playing },
      },
    })!;
    const position = { ms: 61_000, takenAt: 7000 };

    expect(savePosition(db, user.id, phone.id, 'music', playing.itemId, position)).toBe(true);
    expect(
      savePosition(db, user.id, phone.id, 'music', randomUUID(), { ms: 1, takenAt: 8000 }),
    ).toBe(false);
    expect(savePosition(db, user.id, laptop.id, 'music', playing.itemId, position)).toBe(false);
    const other = upsertUser(db, { username: 'otto', role: 'member' });
    expect(savePosition(db, other.id, phone.id, 'music', playing.itemId, position)).toBe(false);

    const read = openSession(db, user.id, phone.id)!;
    expect(read.queues.music.position).toEqual(position);
    expect(read.rev).toBe(saved.rev);
  });

  it('keeps a position in an entry that waits, in whichever list, leaving the current one’s alone', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const at = { ms: 5_000, takenAt: 6000 };
    const [next, playingFrom, linedUp] = [entry(album), entry(album), entry(album)];
    const saved = saveSession(db, user.id, phone.id, start.rev, {
      ...value(start),
      queues: {
        ...start.queues,
        music: {
          ...emptyQueue(),
          current: entry(song),
          position: at,
          user: [next],
          context: { group: 'g', from: { kind: 'album', ref: album }, items: [playingFrom] },
          line: [linedUp],
        },
      },
    })!;
    const position = { ms: 61_000, takenAt: 7000 };

    for (const { itemId } of [next, playingFrom, linedUp]) {
      expect(savePosition(db, user.id, phone.id, 'music', itemId, position)).toBe(true);
    }

    const read = openSession(db, user.id, phone.id)!;
    const { user: list, context, line, position: current } = read.queues.music;
    expect([list, context!.items, line]).toEqual(
      [next, playingFrom, linedUp].map((item) => [{ ...item, position }]),
    );
    expect(current).toEqual(at);
    expect(read.rev).toBe(saved.rev);
  });

  it('keeps autoplay worked out from the current revision, leaving it alone, and drops a stale one', () => {
    const { user, phone } = twoDevices();
    const start = openSession(db, user.id, phone.id)!;
    const picks = {
      autoplay: { music: { after: { ref: song }, picks: [entry(album)] }, spoken: null },
      radio: { seed: song, tracks: [album] },
      autoplayAt: 9000,
    };

    expect(saveAutoplay(db, user.id, phone.id, start.rev, picks)).toBe(true);
    const read = openSession(db, user.id, phone.id)!;
    expect(read.rev).toBe(start.rev);
    expect({ autoplay: read.autoplay, radio: read.radio, autoplayAt: read.autoplayAt }).toEqual(
      picks,
    );

    const moved = saveSession(db, user.id, phone.id, read.rev, {
      ...value(read),
      active: 'spoken',
    })!;
    const stale = { autoplay: { music: null, spoken: null }, radio: null, autoplayAt: 10_000 };
    expect(saveAutoplay(db, user.id, phone.id, start.rev, stale)).toBe(false);
    expect(openSession(db, user.id, phone.id)).toEqual(moved);
    const other = upsertUser(db, { username: 'otto', role: 'member' });
    expect(saveAutoplay(db, other.id, phone.id, moved.rev, stale)).toBe(false);
  });
});

describe('the commands a device has had applied', () => {
  it('are known by their ids with what became of them, on that device alone, until they are 30 days old', () => {
    const { user, phone, laptop } = twoDevices();
    const first: CommandResult = {
      id: randomUUID(),
      outcome: 'applied',
      entries: [{ itemId: randomUUID(), ref: song }],
    };
    const second: CommandResult = { id: randomUUID(), outcome: 'dropped', reason: 'gone' };
    const third: CommandResult = { id: randomUUID(), outcome: 'applied' };
    const known = (device: string, ...results: CommandResult[]) => [
      ...answeredCommands(
        db,
        device,
        results.map(({ id }) => id),
      ).values(),
    ];
    rememberCommands(db, phone.id, [first, second], 1000);
    rememberCommands(db, phone.id, [second], 2000);

    expect(known(phone.id, first, second, third)).toEqual([first, second]);
    expect(known(laptop.id, first)).toEqual([]);

    rememberCommands(db, phone.id, [third], 1000 + COMMANDS_KEPT_MS);
    expect(known(phone.id, first)).toEqual([first]);
    rememberCommands(db, phone.id, [], 1001 + COMMANDS_KEPT_MS);
    expect(known(phone.id, first, third)).toEqual([third]);

    deleteDevice(db, user.id, phone.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM answered_commands').get()).toEqual({ n: 0 });
  });
});

describe('a digest’s queue in a listening session', () => {
  function inDigest() {
    const { user, phone } = twoDevices();
    const digest = createList(db, user.id, { kind: 'digest', name: 'Science' });
    const start = openSession(db, user.id, phone.id, 1000)!;
    const own = {
      ...emptyQueue(),
      current: { ...entry(book, 2), after: 0 },
      position: { ms: 61_000, takenAt: 900 },
      user: [{ ...entry(book, 3), walk: 0, position: { ms: 2_000, takenAt: 800 } }, entry(book, 4)],
      context: { group: 'g', from: { kind: 'book' as const, ref: book }, items: [entry(book, 5)] },
      going: {
        kind: 'list' as const,
        list: createList(db, user.id, { kind: 'mix', name: 'Mix' }).id,
      },
    };
    const written: SessionValue = {
      ...value(start),
      active: 'spoken',
      spokenDigest: digest.id,
      queues: {
        ...start.queues,
        // The entries the digest's rule put there name it; the one put next does not.
        spoken: {
          ...emptyQueue(),
          current: { ...entry(song), list: digest.id },
          user: [entry(book), { ...entry(album), list: digest.id }],
          going: { kind: 'list', list: digest.id },
        },
      },
      history: [
        { seq: 0, queue: 'spoken', ref: book, chapter: 1, playedAt: 10 },
        { seq: 1, queue: 'spoken', ref: album, playedAt: 20, after: 0, list: digest.id },
      ],
      saved: [
        {
          owner: null,
          queue: own,
          autoplay: { after: { ref: book, chapter: 2 }, picks: [entry(book, 6)] },
          savedAt: 1500,
        },
        {
          owner: digest.id,
          queue: { ...own, current: { ...own.current, list: digest.id } },
          autoplay: null,
          savedAt: 1600,
        },
      ],
    };
    const saved = saveSession(db, user.id, phone.id, start.rev, written, 2000)!;
    return { user, phone, digest, start, written, saved };
  }

  it('keeps the digest it plays, its entries, the queues it saved, the lists that keep them going and the plays made in it, across a reopen', () => {
    const { user, phone, written, saved } = inDigest();

    expect(saved).toMatchObject({
      spokenDigest: written.spokenDigest,
      saved: written.saved,
      history: written.history,
      queues: written.queues,
      rev: 1,
    });
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('still refuses a write from an older revision, keeping the digest and saved queues', () => {
    const { user, phone, start, saved } = inDigest();

    expect(() =>
      saveSession(db, user.id, phone.id, start.rev, { ...value(start), saved: [] }),
    ).toThrow(StaleRevision);
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('refuses a save that changes which digest a stored play was played in', () => {
    const { user, phone, saved } = inDigest();
    const [first, second] = saved.history as [SessionPlay, SessionPlay];

    for (const history of [
      [first, { ...second, skipped: true }],
      [{ ...first, list: second.list! }, second],
      [
        first,
        {
          seq: second.seq,
          queue: second.queue,
          ref: second.ref,
          playedAt: second.playedAt,
          after: 0,
        },
      ],
    ]) {
      expect(() =>
        saveSession(db, user.id, phone.id, saved.rev, { ...value(saved), history }),
      ).toThrow(HistoryRewritten);
    }
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('refuses a digest or saved queue owner that is not one of this person’s digests', () => {
    const { user, phone, saved } = inDigest();
    const other = upsertUser(db, { username: 'otto', role: 'member' });
    const theirs = createList(db, other.id, { kind: 'digest', name: 'Otto’s' });
    const playlist = createList(db, user.id, { kind: 'playlist', name: 'Commute' });
    const own = saved.saved[0]!;

    for (const id of [theirs.id, playlist.id, 'no-such-list']) {
      expect(() =>
        saveSession(db, user.id, phone.id, saved.rev, { ...value(saved), spokenDigest: id }),
      ).toThrow(NotYourDigest);
      expect(() =>
        saveSession(db, user.id, phone.id, saved.rev, {
          ...value(saved),
          saved: [{ ...own, owner: id }],
        }),
      ).toThrow(NotYourDigest);
    }
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('refuses two saved queues of one owner', () => {
    const { user, phone, saved } = inDigest();
    const own = saved.saved[0]!;

    expect(() =>
      saveSession(db, user.id, phone.id, saved.rev, {
        ...value(saved),
        saved: [own, { ...own, savedAt: 9000 }],
      }),
    ).toThrow(DuplicateSavedQueue);
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('refuses a saved queue with a position but no current item, as a live queue does', () => {
    const { user, phone, saved } = inDigest();
    const own = saved.saved[0]!;

    expect(() =>
      saveSession(db, user.id, phone.id, saved.rev, {
        ...value(saved),
        saved: [{ ...own, queue: { ...own.queue, current: null } }],
      }),
    ).toThrow(PositionWithoutItem);
    expect(openSession(db, user.id, phone.id)).toEqual(saved);
  });

  it('keeps only what a live queue keeps of a saved queue’s entries', () => {
    const { user, phone, saved } = inDigest();
    const own = saved.saved[0]!;
    const marked = { walk: 1, after: 0 };
    const queue: SessionQueue = {
      ...own.queue,
      current: { ...own.queue.current!, walk: 2 },
      user: [{ ...own.queue.user[0]!, ...marked }],
      context: { ...own.queue.context!, items: [{ ...entry(book, 5), ...marked }] },
    };

    const resaved = saveSession(db, user.id, phone.id, saved.rev, {
      ...value(saved),
      saved: [{ ...own, queue }],
    })!;

    const { walk: _walk, ...current } = queue.current!;
    const { after: _after, ...userItem } = queue.user[0]!;
    const { after: _a, ...contextItem } = queue.context!.items[0]! as SessionItem;
    expect(resaved.saved[0]!.queue).toEqual({
      ...queue,
      current,
      user: [userItem],
      context: { ...queue.context!, items: [contextItem] },
    });
  });

  it('goes with its device, saved queues and all', () => {
    const { user, phone } = inDigest();

    deleteDevice(db, user.id, phone.id);

    expect(db.prepare('SELECT COUNT(*) AS n FROM saved_queues').get()).toEqual({ n: 0 });
  });

  it('reads a queue saved before queues had a third list, with nothing in it', () => {
    const { user, phone, saved } = inDigest();
    const before = saved.saved[0]!.queue;
    const { line: _line, going: _going, groups: _groups, context: named, ...rest } = before;
    const { group: _group, ...context } = named!;
    const old = { ...rest, context };
    db.prepare("UPDATE saved_queues SET queue = ? WHERE owner = ''").run(JSON.stringify(old));

    expect(openSession(db, user.id, phone.id)!.saved[0]!.queue).toEqual({
      ...old,
      context: { ...context, group: expect.any(String) as string },
      line: [],
      going: null,
      groups: [],
    });
  });

  it('refuses a saved queue whose JSON no longer reads as one', () => {
    const { user, phone } = inDigest();
    db.prepare('UPDATE saved_queues SET queue = \'{"current":7}\'').run();

    expect(() => openSession(db, user.id, phone.id)).toThrow();
  });
});

describe('[M2.sorting] a user’s plays across devices', () => {
  it('holds every play on each of the user’s devices, newest first, with its device and digest', () => {
    const { user, phone, laptop } = twoDevices();
    const other = upsertUser(db, { username: 'otto', role: 'member' });
    const tablet = createDevice(db, { userId: other.id, kind: 'web', name: 'Tablet' });
    const digest = createList(db, user.id, { kind: 'digest', name: 'Science' });
    const write = (userId: string, deviceId: string, history: SessionPlay[]) => {
      const start = openSession(db, userId, deviceId)!;
      saveSession(db, userId, deviceId, start.rev, { ...value(start), history });
    };
    write(user.id, phone.id, [
      { seq: 0, queue: 'spoken', ref: book, chapter: 1, playedAt: 10 },
      { seq: 1, queue: 'spoken', ref: album, playedAt: 40, after: 0, list: digest.id },
      // Passed over, so it never played.
      { seq: 2, queue: 'spoken', ref: book, chapter: 9, playedAt: 41, skipped: true },
    ]);
    write(user.id, laptop.id, [
      { seq: 0, queue: 'music', ref: song, playedAt: 20 },
      { seq: 1, queue: 'spoken', ref: book, chapter: 2, playedAt: 30, after: 0 },
    ]);
    write(other.id, tablet.id, [{ seq: 0, queue: 'music', ref: song, playedAt: 50 }]);

    expect(userPlays(db, user.id)).toEqual([
      {
        deviceId: phone.id,
        seq: 1,
        queue: 'spoken',
        ref: album,
        playedAt: 40,
        after: 0,
        list: digest.id,
      },
      {
        deviceId: laptop.id,
        seq: 1,
        queue: 'spoken',
        ref: book,
        chapter: 2,
        playedAt: 30,
        after: 0,
      },
      { deviceId: laptop.id, seq: 0, queue: 'music', ref: song, playedAt: 20 },
      { deviceId: phone.id, seq: 0, queue: 'spoken', ref: book, chapter: 1, playedAt: 10 },
    ]);
    expect(userPlays(db, other.id).map((p) => p.deviceId)).toEqual([tablet.id]);
  });

  it('orders plays made at the same moment by device, then newest play first', () => {
    const { user, phone, laptop } = twoDevices();
    for (const device of [laptop, phone]) {
      const start = openSession(db, user.id, device.id)!;
      saveSession(db, user.id, device.id, start.rev, {
        ...value(start),
        history: [
          { seq: 0, queue: 'music', ref: song, playedAt: 10 },
          { seq: 1, queue: 'music', ref: song, playedAt: 10, after: 0 },
        ],
      });
    }
    const [first, second] = [phone.id, laptop.id].sort();
    expect(userPlays(db, user.id).map((p) => [p.deviceId, p.seq])).toEqual([
      [first, 1],
      [first, 0],
      [second, 1],
      [second, 0],
    ]);
  });

  it('is empty for a user with no device', () => {
    const user = upsertUser(db, { username: 'nell', role: 'member' });
    expect(userPlays(db, user.id)).toEqual([]);
  });
});

describe('[M2.sorting/b] what every digest’s queue holds, across a user’s devices', () => {
  const episode = (n: number): MediaRef => ({ source: 'abs', id: `episode-${n}` });

  it('holds the current and queued entries a digest’s rule put in the queue a device plays now, never a digest’s put aside or your own', () => {
    const { user, phone, laptop } = twoDevices();
    const other = upsertUser(db, { username: 'otto', role: 'member' });
    const tablet = createDevice(db, { userId: other.id, kind: 'web', name: 'Tablet' });
    const digest = createList(db, user.id, { kind: 'digest', name: 'Science' });
    const news = createList(db, user.id, { kind: 'digest', name: 'News' });
    const otherDigest = createList(db, other.id, { kind: 'digest', name: 'Mine' });
    const queue = (current: SessionItem | null, user: SessionItem[] = []): SessionQueue => ({
      ...emptyQueue(),
      current,
      user,
    });
    const write = (userId: string, deviceId: string, change: Partial<SessionValue>) => {
      const start = openSession(db, userId, deviceId)!;
      saveSession(db, userId, deviceId, start.rev, { ...value(start), ...change });
    };
    // The phone plays a digest's queue, one entry of it your own; your own queue is put aside.
    write(user.id, phone.id, {
      active: 'spoken',
      spokenDigest: digest.id,
      queues: {
        music: queue(null),
        spoken: queue({ ...entry(episode(1)), list: digest.id }, [
          entry(episode(2)),
          { ...entry(episode(3)), list: digest.id },
        ]),
      },
      saved: [{ owner: null, queue: queue(entry(episode(4))), autoplay: null, savedAt: 1 }],
    });
    // The laptop plays your own queue, another digest's put aside. An entry of your own queue
    // that still names a digest plays as your own.
    write(user.id, laptop.id, {
      active: 'spoken',
      queues: {
        music: queue(null),
        spoken: queue(entry(episode(5)), [{ ...entry(episode(10)), list: news.id }]),
      },
      saved: [
        {
          owner: news.id,
          queue: queue({ ...entry(episode(6)), list: news.id }, [
            { ...entry(episode(7)), list: news.id },
            entry(episode(8)),
          ]),
          autoplay: null,
          savedAt: 2,
        },
      ],
    });
    write(other.id, tablet.id, {
      active: 'spoken',
      spokenDigest: otherDigest.id,
      queues: {
        music: queue(null),
        spoken: queue({ ...entry(episode(9)), list: otherDigest.id }),
      },
    });

    expect(
      digestQueued(db, user.id)
        .map((r) => r.id)
        .sort(),
    ).toEqual([1, 3].map((n) => episode(n).id));
    expect(digestQueued(db, other.id)).toEqual([episode(9)]);
  });
});
