/**
 * A session read whole and changed by commands, through the real routes, on the recorded index and
 * upstreams of adapters/http/sessionsServer.ts: what plays next is listed ready to play, commands kept
 * offline end where they would have ended live, and each applies once.
 */
import { randomUUID } from 'node:crypto';
import type { Command, CommandsAnswer, MediaRef, SessionView } from '@auralis/schema';
import { describe, expect, it, vi } from 'vitest';
import type { Told } from './adapters/http/commands.js';
import {
  abs,
  album,
  albumTracks,
  book,
  bookRef,
  chapters,
  episode,
  json,
  lone,
  mixPick,
  mixed,
  nextEpisode,
  NOW,
  progressRead,
  refs,
  server,
  tracks,
} from './adapters/http/sessionsServer.js';

type Server = Awaited<ReturnType<typeof server>>;

const PHONE = 'kara-phone';
const media = ({ source, id }: MediaRef, n = 0) => `/api/media/${source}:${id}/tracks/${n}`;
const songs = (...items: MediaRef[]) => items.map((ref) => ({ ref, itemId: randomUUID() }));

/** Commands as a player keeps them: each with its id, made `after` ms past the recorded now. */
const log = (...told: [after: number, command: Told][]): Command[] =>
  told.map(([after, command]) => ({ id: randomUUID(), at: NOW + after, ...command }) as Command);

const sendAll = async (s: Server, commands: Command[], who = PHONE) =>
  s.ok<CommandsAnswer>(s.call(who, 'POST', '/api/sessions/this/commands', { commands }));

const outcomes = ({ results }: CommandsAnswer) =>
  results.map(({ outcome, reason }) => (reason === undefined ? outcome : `${outcome}: ${reason}`));

/** The queues, what played and where, as they are kept; not autoplay's picks, worked out apart. */
const kept = (s: Server, who = PHONE) => {
  const { active, queues, history, shuffle, repeat } = s.stored(who);
  return { active, queues, history, shuffle, repeat };
};

const sessionsOpened = (s: Server) => s.sent.filter((call) => /\/play(\/|$)/.test(call));

describe('[M1.queue/b] what plays next, ready to play', () => {
  it('[M1.queue/b] lists the queued entries, then autoplay’s picks, each with tracks to play', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[12]!, tracks[13]!), how: 'now' });
    await s.autoplayed(PHONE);

    const { upcoming } = await s.session(PHONE);

    expect(upcoming[0]).toMatchObject({ ref: tracks[13], queue: 'music', autoplay: false });
    expect(upcoming[1]).toMatchObject({ ref: mixPick, queue: 'music', autoplay: true });
    expect(upcoming.slice(1).every((entry) => entry.autoplay)).toBe(true);
    expect(upcoming).toHaveLength(11);
    for (const entry of upcoming.slice(0, 2)) {
      const song = albumTracks.find((t) => t.Id === entry.ref.id)!;
      const seconds = song.RunTimeTicks! / 10_000_000;
      expect(entry).toMatchObject({ title: song.Name, startAt: 0 });
      expect(entry.tracks).toEqual([
        { url: media(entry.ref), mime: 'audio/flac', duration: seconds, offset: 0 },
      ]);
    }
  });

  it('[M1.queue/b] serves a listed entry’s track through /api/media with no play opened for it', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: songs(nextEpisode, episode), how: 'now' });

    const [entry] = (await s.session(PHONE)).upcoming;
    expect(entry).toMatchObject({ ref: episode, queue: 'spoken', autoplay: false });
    const file = await s.call(PHONE, 'GET', entry!.tracks![0]!.url);

    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe(entry!.tracks![0]!.mime);
    expect(sessionsOpened(s)).toEqual([]);
  });

  it('[M1.queue/b] gives a book’s chapter the files it plays from, where it starts and where it ends', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: [{ ref: bookRef }], how: 'now' });

    const { upcoming } = await s.session(PHONE);

    const files = (json(abs('multi-detail')) as { media: { audioFiles: { duration: number }[] } })
      .media.audioFiles;
    const length = files.reduce((sum, f) => sum + f.duration, 0);
    const listed = upcoming.filter((e) => e.ref.id === book.id);
    expect(listed.length).toBeGreaterThan(0);
    for (const entry of listed) {
      const chapter = chapters[entry.chapter!]!;
      expect(entry).toMatchObject({ startAt: chapter.start, endAt: chapter.end });
      const played = entry.tracks!;
      expect(played[0]!.offset).toBeLessThanOrEqual(chapter.start + 0.05);
      const last = played.at(-1)!;
      expect(last.offset + last.duration).toBeGreaterThanOrEqual(
        Math.min(chapter.end, length) - 0.05,
      );
      for (const track of played) {
        const n = Number(track.url.split('/').at(-1));
        expect(track).toMatchObject({ url: media(bookRef, n), duration: files[n]!.duration });
      }
    }
    expect(sessionsOpened(s)).toEqual([]);
  });

  it('[M1.queue/b] follows Next across the queues, and lists no pick until every queued entry is listed', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: [{ ref: album }, { ref: album }], how: 'now' });
    await s.autoplayed(PHONE).catch(() => undefined);

    const { upcoming } = await s.session(PHONE);

    expect(upcoming).toHaveLength(20);
    expect(upcoming.some((entry) => entry.autoplay)).toBe(false);
    expect(refs(upcoming)).toEqual([...tracks.slice(1), ...tracks.slice(0, 7)]);
  });

  it('lists the coming round and no picks while the whole queue repeats', async () => {
    const s = await server();
    await s.tell(
      PHONE,
      { type: 'add', refs: songs(tracks[0]!, tracks[1]!, tracks[2]!), how: 'now' },
      { type: 'next' },
      { type: 'repeat', mode: 'queue' },
    );

    const { upcoming, repeat } = await s.session(PHONE);

    expect(repeat).toBe('queue');
    expect(upcoming.every((entry) => !entry.autoplay)).toBe(true);
    expect(refs(upcoming).slice(0, 1)).toEqual([tracks[2]]);
    expect(refs(upcoming).at(-1)).toEqual(tracks[1]);
  });

  it('has no tracks for an episode that plays as a transcode', async () => {
    const s = await server();
    s.db
      .prepare(`UPDATE index_items SET files = ? WHERE source = 'abs' AND upstream_id = ?`)
      .run(JSON.stringify([{ mime: 'audio/x-ms-wma', duration: 60 }]), episode.id);
    await s.tell(PHONE, { type: 'add', refs: songs(nextEpisode, episode), how: 'now' });

    const [entry] = (await s.session(PHONE)).upcoming;

    expect(entry).toMatchObject({ ref: episode, tracks: null });
  });

  it('keeps each pick’s id from one answer to the next, asking no upstream again on a tap', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: songs(...tracks.slice(8)), how: 'now' });
    await s.autoplayed(PHONE);
    const picks = ({ upcoming }: SessionView) =>
      upcoming.filter((e) => e.autoplay).map((e) => e.itemId);
    const before = picks(await s.session(PHONE));
    expect(before).toHaveLength(10);
    const mixes = () => s.sent.filter((call) => call.endsWith('/InstantMix')).length;
    const asked = mixes();

    await s.tell(PHONE, { type: 'next' });
    await s.tell(PHONE, { type: 'back' });
    const after = await s.tell(PHONE, { type: 'next' });

    expect(picks(after)).toEqual(before);
    expect(mixes()).toBe(asked);
  });

  it('plays a pick jumped to, under the id the answer gave it', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[13]!), how: 'now' });
    await s.autoplayed(PHONE);
    const pick = (await s.session(PHONE)).upcoming.find((e) => e.ref.id === mixed.id)!;

    const { queues } = await s.tell(PHONE, { type: 'jump', itemId: pick.itemId });

    expect(queues.music.current).toMatchObject({ itemId: pick.itemId, ref: mixed });
  });
});

describe('[M1.queue/c] commands kept offline end where they would have ended live', () => {
  const queued = songs(...tracks.slice(0, 6));
  const [first, second, , fourth, fifth] = queued.map((q) => q.itemId);
  const start: Told = { type: 'add', refs: queued, how: 'now' };

  /** What a player did in the quarter of an hour it was offline. */
  const offline = () => {
    const [guest, spoken] = songs(lone, episode);
    return log(
      [10_000, { type: 'position', itemId: first!, ms: 10_000, listened: 10, paused: false }],
      [200_000, { type: 'started', itemId: second!, ref: queued[1]!.ref }],
      [230_000, { type: 'position', itemId: second!, ms: 30_000, listened: 30, paused: true }],
      [240_000, { type: 'jump', itemId: fourth! }],
      [250_000, { type: 'remove', itemIds: [fifth!] }],
      [260_000, { type: 'add', refs: [guest!], how: 'next' }],
      [270_000, { type: 'next' }],
      [280_000, { type: 'position', itemId: guest!.itemId, ms: 9_000, listened: 9, paused: false }],
      [300_000, { type: 'add', refs: [spoken!], how: 'now' }],
      [
        330_000,
        { type: 'position', itemId: spoken!.itemId, ms: 30_000, listened: 30, paused: false },
      ],
      [
        360_000,
        { type: 'position', itemId: spoken!.itemId, ms: 60_000, listened: 30, paused: true },
      ],
    );
  };

  it('[M1.queue/c] a log of plays, a jump, a removal, an add and positions leaves the queue, the history and the position the live ones do', async () => {
    const commands = offline();
    const live = await server();
    await live.tell(PHONE, start);
    for (const command of commands) {
      live.clock.now = command.at;
      expect(outcomes(await sendAll(live, [command]))).toEqual(['applied']);
    }
    live.clock.now = NOW + 900_000;

    const later = await server();
    await later.tell(PHONE, start);
    later.clock.now = NOW + 900_000;
    const answer = await sendAll(later, commands);

    expect(outcomes(answer)).toEqual(commands.map(() => 'applied'));
    expect(kept(later)).toEqual(kept(live));
    const { queues, active } = await live.session(PHONE);
    expect(answer.session.active).toBe(active);
    for (const type of ['music', 'spoken'] as const) {
      const { autoplay: _live, rev: _r, ...own } = queues[type];
      const { autoplay: _later, rev: _s, ...replayed } = answer.session.queues[type];
      expect(replayed).toEqual(own);
    }

    // The third song was passed over, the fifth never played, and each play is at its own time.
    expect(kept(later).history.map((h) => [h.ref, h.playedAt - NOW, h.skipped ?? false])).toEqual([
      [tracks[0], 200_000, false],
      [tracks[1], 240_000, false],
      [tracks[2], 240_000, true],
      [tracks[3], 270_000, false],
    ]);
    expect(answer.session.queues.music.current?.ref).toEqual(lone);
    expect(answer.session.queues.music.position).toEqual({ ms: 9_000, takenAt: NOW + 280_000 });
    expect(answer.session.queues.spoken.position).toEqual({ ms: 60_000, takenAt: NOW + 360_000 });
  });

  it('[M1.queue/c] applies what still can to a session changed meanwhile, keeping what changed', async () => {
    const s = await server();
    await s.tell(PHONE, start);
    const [meanwhile] = songs(nextEpisode);
    await s.tell(
      PHONE,
      { type: 'remove', itemIds: [fourth!] },
      { type: 'add', refs: [meanwhile!], how: 'end' },
    );
    s.clock.now = NOW + 900_000;

    const answer = await sendAll(s, offline());

    expect(outcomes(answer)).toEqual([
      'applied',
      'applied',
      'applied',
      'dropped: gone',
      ...Array.from({ length: 7 }, () => 'applied'),
    ]);
    const { music, spoken } = answer.session.queues;
    expect(music.current?.ref).toEqual(lone);
    expect(refs(music.user)).toEqual([tracks[2], tracks[5]]);
    expect(spoken.current?.ref).toEqual(episode);
    expect(refs(spoken.user)).toEqual([nextEpisode]);
  });

  it('[M1.queue/c] plays what a player played, even an entry taken out of its queue meanwhile', async () => {
    const s = await server();
    await s.tell(PHONE, start);
    await s.tell(PHONE, { type: 'remove', itemIds: [second!] });

    const answer = await sendAll(
      s,
      log([0, { type: 'started', itemId: second!, ref: queued[1]!.ref }]),
    );

    expect(outcomes(answer)).toEqual(['applied']);
    expect(answer.session.queues.music.current?.ref).toEqual(tracks[1]);
  });
});

describe('[M1.queue/d] each command applies once', () => {
  it('[M1.queue/d] answers a batch sent twice as repeated, changing nothing the second time', async () => {
    const s = await server();
    const [a, b, c] = songs(tracks[0]!, tracks[1]!, tracks[2]!);
    const commands = log(
      [0, { type: 'add', refs: [a!, b!, c!], how: 'now' }],
      [1, { type: 'next' }],
      [2, { type: 'add', refs: songs(lone), how: 'end' }],
      [3, { type: 'position', itemId: b!.itemId, ms: 5_000, listened: 5, paused: false }],
    );
    s.clock.now = NOW + 10;
    const once = await sendAll(s, commands);
    const after = kept(s);

    const twice = await sendAll(s, commands);

    expect(outcomes(once)).toEqual(commands.map(() => 'applied'));
    expect(outcomes(twice)).toEqual(commands.map(() => 'repeated'));
    expect(kept(s)).toEqual(after);
    expect(twice.session.rev).toBe(once.session.rev);
  });

  it('[M1.queue/d] reports the entries since gone, and applies the rest of the batch once', async () => {
    const s = await server();
    const [a, b, c, d] = songs(tracks[0]!, tracks[1]!, tracks[2]!, tracks[3]!);
    await s.tell(PHONE, { type: 'add', refs: [a!, b!, c!, d!], how: 'now' });
    await s.tell(PHONE, { type: 'remove', itemIds: [b!.itemId] });
    const commands = log(
      [0, { type: 'jump', itemId: b!.itemId }],
      [1, { type: 'position', itemId: b!.itemId, ms: 1, listened: 1, paused: false }],
      [2, { type: 'move', itemId: d!.itemId, before: b!.itemId }],
      [3, { type: 'remove', itemIds: [b!.itemId, c!.itemId] }],
      [4, { type: 'next' }],
    );
    s.clock.now = NOW + 10;

    const answer = await sendAll(s, commands);
    const again = await sendAll(s, commands);

    expect(outcomes(answer)).toEqual([
      'dropped: gone',
      'dropped: gone',
      'dropped: gone',
      'applied: gone',
      'applied',
    ]);
    expect(answer.session.queues.music.current?.ref).toEqual(tracks[3]);
    expect(answer.session.queues.music.user).toEqual([]);
    expect(outcomes(again).slice(3)).toEqual(['repeated', 'repeated']);
    expect(again.session.queues.music.current?.ref).toEqual(tracks[3]);
  });

  it('[M1.queue/d] applies none of a batch made from an older revision, and all of it when sent again without one', async () => {
    const s = await server();
    const { rev } = await s.tell(PHONE, { type: 'add', refs: songs(tracks[0]!), how: 'now' });
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[1]!), how: 'end' });
    const before = kept(s);
    const commands = log(
      [0, { type: 'add', refs: songs(lone), how: 'end' }],
      [0, { type: 'next' }],
    );

    const stale = await s.call(PHONE, 'POST', '/api/sessions/this/commands', { rev, commands });

    expect(stale.statusCode).toBe(409);
    expect(kept(s)).toEqual(before);
    expect(outcomes(await sendAll(s, commands))).toEqual(['applied', 'applied']);
  });
});

describe('where a device tells it was', () => {
  const [entry] = songs(bookRef);
  const at = (after: number, ms: number, listened = 5): Command =>
    log([after, { type: 'position', itemId: '', ms, listened, paused: false }])[0]!;
  const PLAYED = `POST /api/items/${book.id}/play`;
  const closes = (s: Server) => s.bodies.filter(({ call }) => call.endsWith('/close'));

  /** The book playing on the phone by commands alone, and what sends positions in its first chapter. */
  async function reading() {
    const s = await server();
    const { queues } = await s.tell(PHONE, { type: 'add', refs: [entry!], how: 'now' });
    const { itemId } = queues.spoken.current!;
    return {
      s,
      tell: (...positions: Command[]) =>
        sendAll(
          s,
          positions.map((p) => ({ ...p, itemId }) as Command),
        ),
    };
  }

  it('reaches Audiobookshelf when newer than what it holds, its listening counted once', async () => {
    const { s, tell } = await reading();
    s.clock.now = NOW + 60_000;

    const { session } = await tell(at(10_000, 20_000, 10), at(20_000, 30_000, 10));

    expect(session.queues.spoken.position).toEqual({ ms: 30_000, takenAt: NOW + 20_000 });
    await vi.waitFor(() => expect(closes(s)).toHaveLength(1));
    expect(closes(s)[0]!.body).toMatchObject({ currentTime: 30, timeListened: 20 });
    expect(s.sent.filter((call) => call === PLAYED)).toHaveLength(1);
  });

  it('goes nowhere when Audiobookshelf holds a newer one, which the session answers', async () => {
    const { s, tell } = await reading();

    const { session } = await tell(at(-120_000, 20_000));

    expect(session.queues.spoken.position).toEqual({
      ms: Math.round(progressRead.currentTime * 1000),
      takenAt: progressRead.lastUpdate,
    });
    await new Promise((settled) => setTimeout(settled, 50));
    expect(closes(s)).toEqual([]);
    expect(s.sent).not.toContain(PLAYED);
  });

  it('keeps the newest of two told out of order', async () => {
    const { s, tell } = await reading();
    s.clock.now = NOW + 60_000;

    const { session } = await tell(at(20_000, 30_000), at(10_000, 20_000));

    expect(session.queues.spoken.position?.ms).toBe(30_000);
  });

  it('is reported by the play the device holds of it, opening no other', async () => {
    const s = await server();
    await s.play(PHONE, bookRef);
    const { current } = (await s.session(PHONE)).queues.spoken;
    s.sent.length = 0;
    s.clock.now = NOW + 60_000;

    await sendAll(s, [{ ...at(30_000, 40_000, 12), itemId: current!.itemId } as Command]);

    await vi.waitFor(() => expect(s.bodies.some(({ call }) => call.endsWith('/sync'))).toBe(true));
    const synced = s.bodies.filter(({ call }) => call.endsWith('/sync'));
    expect(synced).toHaveLength(1);
    expect(synced[0]!.body).toMatchObject({ currentTime: 40, timeListened: 12 });
    expect(sessionsOpened(s)).toEqual([]);
  });
});
