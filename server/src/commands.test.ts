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
  ref,
  refs,
  server,
  show,
  tracks,
} from './adapters/http/sessionsServer.js';
import { seedsFrom, songOf } from './browse/seeds.js';
import { OWED_RESEND_MS, POSITION_FAILED } from './queues/positions.js';
import { claimsOf, unfollowShow } from './store/claims.js';
import { heldOf } from './store/heldProgress.js';
import { importedPlays } from './store/importedPlays.js';
import { userPlays } from './store/listening.js';

type Server = Awaited<ReturnType<typeof server>>;

const PHONE = 'kara-phone';
const media = ({ source, id }: MediaRef, n = 0) => `/api/media/${source}:${id}/tracks/${n}`;
const songs = (...items: MediaRef[]) => items.map((ref) => ({ ref, itemId: randomUUID() }));

/** Commands as a player keeps them: each with its id, made `after` ms past the recorded now. */
const log = (...told: [after: number, command: Told][]): Command[] =>
  told.map(([after, command]) => ({ id: randomUUID(), at: NOW + after, ...command }) as Command);

const sendAll = async (s: Server, commands: Command[], who = PHONE) =>
  s.ok<CommandsAnswer>(
    s.call(who, 'POST', '/api/sessions/this/commands', { sentAt: s.clock.now, commands }),
  );

const outcomes = ({ results }: CommandsAnswer) =>
  results.map(({ outcome, reason }) => (reason === undefined ? outcome : `${outcome}: ${reason}`));

/**
 * The queues, what played and where, as they are kept; not autoplay's picks, worked out apart, nor when
 * the server was told. An id a server made up for a group is its place among its queue's groups.
 */
const kept = (s: Server, who = PHONE) => {
  const { active, queues, history, shuffle, repeat } = s.stored(who);
  for (const { current } of Object.values(queues)) if (current?.heard) current.heard.toldAt = null;
  const made = Object.values(queues).flatMap(({ groups }) =>
    groups.map(({ id }, at): [string, string] => [id, `group ${at}`]),
  );
  const named = made.reduce(
    (text, [id, name]) => text.replaceAll(id, name),
    JSON.stringify(queues),
  );
  return { active, queues: JSON.parse(named) as typeof queues, history, shuffle, repeat };
};

/** The book finished, by the recorded progress read but for its end. */
const finishedBook = (() => {
  const read = structuredClone(abs('progress-read'));
  const progress = json(read) as { currentTime: number; duration: number; isFinished: boolean };
  Object.assign(progress, { currentTime: progress.duration, isFinished: true });
  return read;
})();

const sessionsOpened = (s: Server) => s.sent.filter((call) => /\/play(\/|$)/.test(call));

describe('[M1.queue/d] whose commands they are', () => {
  it('[M1.queue/d] takes none that name another person, and names the person in every answer', async () => {
    const s = await server();
    const { person } = await s.session(PHONE);
    const send = (body: object) =>
      s.call(PHONE, 'POST', '/api/sessions/this/commands', {
        sentAt: s.clock.now,
        commands: log([0, { type: 'add', refs: songs(tracks[0]!), how: 'now' }]),
        ...body,
      });

    const refused = await send({ person: randomUUID() });

    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: 'other_person' });
    expect((await s.session(PHONE)).queues.music.current).toBeNull();
    const taken = await s.ok<CommandsAnswer>(send({ person }));
    expect(taken.session.person).toBe(person);
    expect(taken.session.queues.music.current?.ref).toEqual(tracks[0]);
  });
});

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

describe('[M1.queue/f] what is current, ready to play', () => {
  it('[M1.queue/f] is given for both queues, with its tracks, opening nothing upstream', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: [{ ref: bookRef }], how: 'now' });
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[0]!), how: 'now' });

    const { currents, queues } = await s.session(PHONE);

    const song = albumTracks[0]!;
    expect(currents.music).toEqual({
      ...queues.music.current,
      queue: 'music',
      art: `/api/media/jellyfin:${album.id}/art`,
      autoplay: false,
      startAt: 0,
      tracks: [
        {
          url: media(tracks[0]!),
          mime: 'audio/flac',
          duration: song.RunTimeTicks! / 10_000_000,
          offset: 0,
        },
      ],
    });
    expect(currents.spoken).toMatchObject({
      itemId: queues.spoken.current!.itemId,
      chapter: 0,
      endAt: chapters[0]!.end,
      tracks: [{ url: media(bookRef, 0) }],
    });
    expect(sessionsOpened(s)).toEqual([]);
  });

  it('[M1.queue/f] is nothing in a queue on nothing, and names nothing it cannot play', async () => {
    const s = await server();
    s.db
      .prepare(`UPDATE index_items SET files = ? WHERE source = 'abs' AND upstream_id = ?`)
      .run(JSON.stringify([{ mime: 'audio/x-ms-wma', duration: 60 }]), episode.id);
    await s.tell(PHONE, { type: 'add', refs: songs(episode), how: 'now' });

    const { currents } = await s.session(PHONE);

    expect(currents).toMatchObject({ music: null, spoken: { ref: episode, tracks: null } });
  });

  it('[M1.queue/f] starts where the person is in it, here or on another device, whichever is newer', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: [{ ref: bookRef }], how: 'now' });
    expect((await s.session(PHONE)).currents.spoken?.startAt).toBe(progressRead.currentTime);
    const { itemId } = (await s.session(PHONE)).queues.spoken.current!;

    const after = await s.tell(PHONE, {
      type: 'position',
      itemId,
      ms: 5_000,
      listened: 0,
      paused: true,
    });

    expect(after.currents.spoken?.startAt).toBe(5);
  });

  it('[M1.queue/f] starts a chapter come back to, and an item finished before, from the start', async () => {
    const s = await server({ recordings: [finishedBook] });
    const [, second] = chapters;
    await s.tell(PHONE, { type: 'add', refs: [{ ref: bookRef }], how: 'now' });
    expect((await s.session(PHONE)).currents.spoken?.startAt).toBe(0);
    await s.tell(PHONE, { type: 'next' }, { type: 'next' });

    const back = await s.tell(PHONE, { type: 'back' });

    expect(back.currents.spoken).toMatchObject({ chapter: 1, startAt: second!.start });
  });
});

describe('[M1.queue/f] a book played now', () => {
  const now = (extra: { from?: number } = {}): Told => ({
    type: 'add',
    refs: [{ ref: bookRef }],
    how: 'now',
    ...extra,
  });
  const from = (chapter: number) => Math.round(chapters[chapter]!.start * 1000);
  const readAt = (currentTime: number) => {
    const read = structuredClone(abs('progress-read'));
    Object.assign(json(read) as object, { currentTime });
    return read;
  };

  it('[M1.queue/f] starts where Audiobookshelf has the person, on a chapter ready to play, with no history', async () => {
    const s = await server({ recordings: [readAt(90)] });

    const { currents, upcoming } = await s.tell(PHONE, now());

    expect(currents.spoken).toMatchObject({ chapter: 2, startAt: 90, endAt: chapters[2]!.end });
    expect(upcoming[0]).toMatchObject({ chapter: 3, startAt: chapters[3]!.start });
    expect(s.stored(PHONE).history).toEqual([]);
    expect(sessionsOpened(s)).toEqual([]);
    expect((await s.play(PHONE, bookRef)).startAt).toBe(90);
    expect(s.stored(PHONE).history).toEqual([]);
  });

  it('[M1.queue/f] starts at a chapter named by where it starts, and stays there for a plan of it', async () => {
    const s = await server({ recordings: [readAt(90)] });

    for (const chapter of [1, 3, 2]) {
      const { currents } = await s.tell(PHONE, now({ from: from(chapter) }));
      expect(currents.spoken?.chapter).toBe(chapter);
      expect(currents.spoken?.startAt).toBeCloseTo(chapters[chapter]!.start, 2);
      expect((await s.play(PHONE, bookRef)).startAt).toBeCloseTo(chapters[chapter]!.start, 2);
      expect(s.stored(PHONE).queues.spoken.current?.chapter).toBe(chapter);
    }
    const past = await s.tell(PHONE, now({ from: 9_999_000 }));
    expect(past.currents.spoken?.startAt).toBeCloseTo(chapters[3]!.start, 2);
  });

  it('[M1.queue/f] starts where commands of the same batch left it, newer than Audiobookshelf’s', async () => {
    const s = await server();
    const { queues } = await s.tell(PHONE, now({ from: from(3) }));
    const { itemId } = queues.spoken.current!;
    s.clock.now = NOW + 60_000;

    const { currents } = await s.tell(
      PHONE,
      { type: 'position', itemId, ms: from(3) + 5_000, listened: 5, paused: true },
      { type: 'add', refs: songs(tracks[0]!), how: 'now' },
      now(),
    );

    expect(currents.spoken).toMatchObject({ itemId, chapter: 3 });
    expect(currents.spoken?.startAt).toBeCloseTo(chapters[3]!.start + 5, 2);
  });

  it('[M1.queue/f] starts where Auralis knows of when Audiobookshelf does not say', async () => {
    const s = await server();
    s.down.add('/me/progress/');
    const { currents } = await s.tell(PHONE, now());
    expect(currents.spoken).toMatchObject({ chapter: 0, startAt: 0 });
  });
});

describe('[M1.queue/f] a position in an earlier chapter', () => {
  const [three, one, again] = [randomUUID(), randomUUID(), randomUUID()];
  const ms = (chapter: number, seconds: number) =>
    Math.round((chapters[chapter]!.start + seconds) * 1000);
  const line = (s: Server) => {
    const { current, user } = s.stored(PHONE).queues.spoken;
    return [current, ...user].map((item) => item?.chapter);
  };
  const back = (itemId: string, at: number, backTo?: string): Told => ({
    type: 'position',
    itemId,
    ms: at,
    listened: 5,
    paused: false,
    ...(backTo === undefined ? {} : { backTo }),
  });

  /** The book from its last chapter, then back to its second, on a little, and forward again. */
  const commands = () =>
    log(
      [0, { type: 'add', refs: [{ ref: bookRef }], how: 'now', from: ms(3, 0) }],
      [100, { type: 'started', itemId: three, ref: bookRef, chapter: 3 }],
      [10_000, back(three, ms(1, 5), one)],
      [20_000, back(one, ms(1, 10))],
    );

  it('[M1.queue/f] moves the queue back there, adding nothing to history, each chapter passed queued again once', async () => {
    const s = await server();
    s.clock.now = NOW + 60_000;

    const answer = await sendAll(s, commands());

    expect(outcomes(answer)).toEqual(['applied', 'applied', 'applied', 'applied']);
    expect(line(s)).toEqual([1, 2, 3]);
    expect(s.stored(PHONE).history).toEqual([]);
    const { currents, queues } = answer.session;
    expect(currents.spoken).toMatchObject({ itemId: one, chapter: 1, startAt: ms(1, 10) / 1000 });
    expect(queues.spoken.position?.ms).toBe(ms(1, 10));
    // The chapter left keeps its id.
    expect(queues.spoken.user.at(-1)?.itemId).toBe(three);

    await s.tell(PHONE, back(one, 0, again));
    expect(line(s)).toEqual([0, 1, 2, 3]);
    await s.tell(PHONE, { type: 'next' }, { type: 'next' });
    expect(line(s)).toEqual([2, 3]);
    expect(s.stored(PHONE).history.map(({ chapter }) => chapter)).toEqual([0, 1]);
  });

  it('[M1.queue/f] ends the same sent live as sent once back in reach', async () => {
    const live = await server();
    const told = commands();
    for (const command of told) {
      live.clock.now = command.at;
      await sendAll(live, [command]);
    }
    const replayed = await server();
    live.clock.now = replayed.clock.now = NOW + 60_000;
    await sendAll(replayed, told);
    await sendAll(replayed, told);

    const alike = (s: Server) => {
      const { queues, ...rest } = kept(s);
      const user = queues.spoken.user.map(({ itemId: _itemId, ...item }) => item);
      return { ...rest, queues: { ...queues, spoken: { ...queues.spoken, user } } };
    };
    expect(alike(replayed)).toEqual(alike(live));
  });

  it('[M1.queue/f] puts what it passes before the chapter a Back came from', async () => {
    const s = await server();
    const at = (chapter: number, itemId: string): Told => ({
      type: 'started',
      itemId,
      ref: bookRef,
      chapter,
    });
    const back2 = randomUUID();
    await s.tell(PHONE, { type: 'add', refs: [{ ref: bookRef }], how: 'now', from: ms(2, 0) });
    await s.tell(PHONE, at(3, three), { type: 'back' }, at(2, back2));
    const { history } = s.stored(PHONE);

    await s.tell(PHONE, back(back2, ms(0, 5), one));

    expect(line(s)).toEqual([0, 1, 2, 3]);
    expect(s.stored(PHONE).history).toEqual(history);
    await s.tell(PHONE, { type: 'next' });
    expect(line(s)).toEqual([1, 2, 3]);
  });

  it('[M1.queue/f] goes back to the same chapter just after the server started again', async () => {
    const s = await server();
    s.clock.now = NOW + 60_000;
    const [play, started, ...rest] = commands();
    await sendAll(s, [play!, started!]);
    await s.restart();

    const { session } = await sendAll(s, rest);

    expect(session.queues.spoken.current).toMatchObject({ itemId: one, chapter: 1 });
    expect(session.queues.spoken.user.map(({ chapter }) => chapter)).toEqual([2, 3]);
  });

  it('[M1.queue/f] only takes the new id in the same chapter, and moves nothing without one, or told late', async () => {
    const s = await server();
    s.clock.now = NOW + 60_000;
    await sendAll(s, commands());
    const { itemId } = s.stored(PHONE).queues.spoken.current!;

    await s.tell(PHONE, back(itemId, ms(1, 1), again));
    expect(s.stored(PHONE).queues.spoken.current?.itemId).toBe(again);
    await sendAll(s, log([15_000, back(again, 2_000, randomUUID())]));
    await s.tell(PHONE, back(again, 3_000));

    expect(line(s)).toEqual([1, 2, 3]);
    expect(s.stored(PHONE).queues.spoken.current?.itemId).toBe(again);
  });
});

describe('[M2.layers/a] a position in an earlier chapter, with other things queued', () => {
  const [left, back] = [randomUUID(), randomUUID()];
  const last = chapters.length - 1;
  const to = (s: Server, chapter: number) =>
    s.tell(PHONE, {
      type: 'position',
      itemId: left,
      ms: Math.round((chapters[chapter]!.start + 1) * 1000),
      listened: 5,
      paused: false,
      backTo: back,
    });
  const lists = (s: Server) => {
    const { user, context, line } = s.stored(PHONE).queues.spoken;
    return [user, context?.items ?? [], line].map((list) =>
      list.map(({ ref, chapter }) => (ref.id === bookRef.id ? chapter : 'episode')),
    );
  };
  /** The book playing its chapter `at`, an episode put next and one put last. */
  async function playing(queueStyle: string, at: number) {
    const s = await server();
    await s.ok(s.call(PHONE, 'PUT', '/api/settings', { queueStyle }));
    const from = Math.round(chapters[at]!.start * 1000);
    await s.tell(
      PHONE,
      { type: 'add', refs: [{ ref: bookRef }], how: 'now', from },
      { type: 'started', itemId: left, ref: bookRef, chapter: at },
      { type: 'add', refs: [{ ref: episode }], how: 'next' },
      { type: 'add', refs: [{ ref: nextEpisode }], how: 'end' },
    );
    return s;
  }
  const chaptersFrom = (from: number, till = last) =>
    Array.from({ length: till - from + 1 }, (_, n) => from + n);

  it.each([
    ['spotify', [['episode', 'episode'], chaptersFrom(1), []]],
    ['auralis', [['episode'], chaptersFrom(1), ['episode']]],
  ] as const)(
    'puts each gone back over in the book’s list, right after what plays, in %s style',
    async (style, expected) => {
      // Its last chapter leaves nothing of the book queued.
      for (const at of [last - 1, last]) {
        const s = await playing(style, at);
        const { history, queues } = s.stored(PHONE);

        await to(s, 0);

        const { spoken } = s.stored(PHONE).queues;
        expect(spoken.current).toMatchObject({ itemId: back, chapter: 0 });
        expect(spoken.current?.group).toBe(queues.spoken.current!.group);
        expect(lists(s)).toEqual(expected);
        expect(new Set(spoken.context!.items.map(({ group }) => group))).toEqual(
          new Set([spoken.context!.group]),
        );
        expect(s.stored(PHONE).history).toEqual(history);
      }
    },
  );

  it('puts them in front of the one list in YouTube Music style, behind what was put next', async () => {
    for (const at of [last - 1, last]) {
      const s = await playing('youtube', at);
      await to(s, 0);
      expect(lists(s)).toEqual([['episode', ...chaptersFrom(1), 'episode'], [], []]);
    }
  });

  it.each(['spotify', 'auralis'])(
    'plays from the book again though it was cleared, in %s style',
    async (style) => {
      const s = await playing(style, last);
      await s.tell(PHONE, { type: 'clear', queue: 'spoken' });
      await to(s, 1);
      expect(lists(s)).toEqual([[], chaptersFrom(2), []]);
      expect(s.stored(PHONE).queues.spoken.context?.from).toEqual({ kind: 'book', ref: bookRef });
    },
  );

  it.each(['youtube', 'auralis'])(
    'leaves out one taken out by hand, and never queues one twice, in %s style',
    async (style) => {
      const s = await playing(style, 0);
      const item = (chapter: number) => {
        const { user, context } = s.stored(PHONE).queues.spoken;
        return [...user, ...(context?.items ?? [])].find((i) => i.chapter === chapter)!.itemId;
      };
      await s.tell(PHONE, { type: 'remove', itemIds: [item(1)] });
      await s.tell(PHONE, { type: 'move', itemId: item(2), before: null });
      await s.tell(PHONE, { type: 'jump', itemId: item(3) });
      const { itemId } = s.stored(PHONE).queues.spoken.current!;
      await s.tell(PHONE, {
        type: 'position',
        itemId,
        ms: 1000,
        listened: 5,
        paused: false,
        backTo: back,
      });
      const chaptersLeft = lists(s)
        .flat()
        .filter((chapter) => chapter !== 'episode');
      expect(chaptersLeft.filter((chapter) => chapter === 1)).toEqual([]);
      expect(chaptersLeft.filter((chapter) => chapter === 2)).toHaveLength(1);
      expect(new Set(chaptersLeft).size).toBe(chaptersLeft.length);
    },
  );
});

describe('[M2.layers/a] shuffle, across a person’s devices', () => {
  const LAPTOP = 'kara-laptop';
  const add = (ref: MediaRef): Told => ({ type: 'add', refs: [{ ref }], how: 'now' });
  const inOrder = tracks.map(({ id }) => id);
  const playedBy = (s: Server, who: string) => {
    const { current, user, context } = s.stored(who).queues.music;
    return [current, ...user, ...(context?.items ?? [])].map((item) => item!.ref.id);
  };

  it('switched on one, shuffles the other’s next play of that album, not its queue now', async () => {
    const s = await server();
    await s.tell(LAPTOP, add(album));
    await s.tell(PHONE, add(album));
    expect((await s.tell(PHONE, { type: 'shuffle', on: true })).shuffle).toBe(true);

    expect((await s.session(LAPTOP)).shuffle).toBe(false);
    expect(playedBy(s, LAPTOP)).toEqual(inOrder);

    await s.tell(LAPTOP, { type: 'clear', queue: 'music' });
    expect((await s.tell(LAPTOP, add(album))).shuffle).toBe(true);
    const played = playedBy(s, LAPTOP);
    expect(played.toSorted()).toEqual(inOrder.toSorted());
    expect(played).not.toEqual(inOrder);
    // Someone else’s own is as it was.
    expect((await s.tell('otto-phone', add(album))).shuffle).toBe(false);
  });

  it('said offline before the other said otherwise, leaves what is kept alone', async () => {
    const s = await server();
    s.clock.now = NOW + 60_000;
    await s.tell(LAPTOP, add(album), { type: 'shuffle', on: true });
    await sendAll(s, log([10_000, add(album)], [11_000, { type: 'shuffle', on: false }]));
    await s.tell(PHONE, { type: 'clear', queue: 'music' });
    expect((await s.tell(PHONE, add(album))).shuffle).toBe(true);
  });

  it('leaves the album the released app plays in its own order', async () => {
    const s = await server();
    await s.tell(LAPTOP, add(album), { type: 'shuffle', on: true });
    await s.ok(s.call(PHONE, 'POST', '/api/play', { ref: album }));
    expect(playedBy(s, PHONE)).toEqual(inOrder);
    expect((await s.session(PHONE)).shuffle).toBe(false);
  });
});

describe('[M1.queue/f] the autoplay switches', () => {
  const LAPTOP = 'kara-laptop';
  const settings = (s: Server, autoplay: object) =>
    s.ok(s.call(PHONE, 'PUT', '/api/settings', { autoplay }));
  const picks = async (s: Server, who: string) =>
    (await s.session(who)).upcoming.filter((entry) => entry.autoplay);

  it('[M1.queue/f] off, a queue gets no picks at once on every device, nor plays on; on again, they return', async () => {
    const s = await server();
    for (const who of [PHONE, LAPTOP]) {
      await s.tell(who, { type: 'add', refs: songs(tracks[13]!), how: 'now' });
      await s.autoplayed(who);
      expect((await picks(s, who)).length).toBeGreaterThan(0);
    }

    await settings(s, { music: false });

    for (const who of [PHONE, LAPTOP]) {
      const { upcoming, queues } = await s.session(who);
      expect(upcoming, who).toEqual([]);
      expect(queues.music.autoplay, who).toBeNull();
    }
    expect((await s.tell(LAPTOP, { type: 'next' })).queues.music.current).toBeNull();

    await settings(s, { music: true });

    await vi.waitFor(async () => expect((await picks(s, PHONE)).length).toBeGreaterThan(0));
  });

  it('[M1.queue/f] each for its own queue: with music off, a show still plays on', async () => {
    const s = await server();
    await settings(s, { music: false });
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[13]!), how: 'now' });
    await s.tell(PHONE, { type: 'add', refs: songs(episode), how: 'now' });

    await vi.waitFor(async () => expect(refs(await picks(s, PHONE))).toContainEqual(nextEpisode));

    await settings(s, { spoken: false });
    expect(await picks(s, PHONE)).toEqual([]);
  });

  it('[M1.queue/f] off, a plan names nothing after its item', async () => {
    const s = await server();
    expect((await s.play(PHONE, episode)).next).toEqual(nextEpisode);
    await settings(s, { spoken: false });

    expect((await s.play(PHONE, episode)).next).toBeUndefined();
  });

  it('[M1.queue/f] take nothing back that played: a pick an offline player went on to still counts', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[13]!), how: 'now' });
    await settings(s, { music: false });

    const { queues } = await s.tell(PHONE, { type: 'started', ...songs(mixPick)[0]! });

    expect(queues.music.current?.ref).toEqual(mixPick);
  });
});

describe('[M1.queue/c] commands kept offline end where they would have ended live', () => {
  const queued = songs(...tracks.slice(0, 6));
  const [first, second, , fourth, fifth] = queued.map((q) => q.itemId);
  // Under one id, so that the songs' group has one id on every server.
  const start = { id: randomUUID(), type: 'add', refs: queued, how: 'now' } as const;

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
    expect(again.results.slice(0, 3)).toEqual(answer.results.slice(0, 3));
    expect(outcomes(again).slice(3)).toEqual(['repeated: gone', 'repeated']);
    expect(again.session.queues.music.current?.ref).toEqual(tracks[3]);
  });

  it('[M1.queue/d] keeps a dropped command dropped, though it could apply by the time it is sent again', async () => {
    const s = await server();
    const [a, b] = songs(tracks[0]!, tracks[1]!);
    await s.tell(PHONE, { type: 'add', refs: [a!], how: 'now' });
    const commands = log([0, { type: 'jump', itemId: b!.itemId }]);
    const once = await sendAll(s, commands);
    await s.tell(PHONE, { type: 'add', refs: [b!], how: 'end' });

    const twice = await sendAll(s, commands);

    expect(outcomes(once)).toEqual(['dropped: gone']);
    expect(twice.results).toEqual(once.results);
    expect(twice.session.queues.music.current?.ref).toEqual(tracks[0]);
  });

  it('[M1.queue/d] names what an add put there each time it is sent, for a player that missed the first answer', async () => {
    const s = await server();
    const [mine] = songs(lone);
    const commands = log([0, { type: 'add', refs: [mine!, { ref: album }], how: 'now' }]);
    const once = await sendAll(s, commands);

    const twice = await sendAll(s, commands);

    const { current, user } = twice.session.queues.music;
    const named = [current!, ...user].map(({ itemId, ref }) => ({ itemId, ref }));
    expect(once.results[0]!.entries).toEqual(named);
    expect(named[0]).toEqual({ itemId: mine!.itemId, ref: lone });
    expect(twice.results).toEqual([{ ...once.results[0], outcome: 'repeated' }]);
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

    const stale = await s.call(PHONE, 'POST', '/api/sessions/this/commands', {
      rev,
      sentAt: s.clock.now,
      commands,
    });

    expect(stale.statusCode).toBe(409);
    expect(kept(s)).toEqual(before);
    expect(outcomes(await sendAll(s, commands))).toEqual(['applied', 'applied']);
  });
});

describe('[M1.queue/c] what a device listened to on its own', () => {
  const user = (s: Server) => s.stored(PHONE).userId;
  const claimed = (s: Server) => claimsOf(s.db, user(s)).map(({ ref }) => ref);
  const jellyfin = (s: Server) =>
    s.sent.filter((call) => call.startsWith('POST /Sessions/Playing'));
  const counted = (s: Server) => jellyfin(s).filter((call) => call.endsWith('/Playing')).length;
  const settle = () => new Promise((settled) => setTimeout(settled, 50));
  const position = (itemId: string, ms: number, listened: number): Told => ({
    type: 'position',
    itemId,
    ms,
    listened,
    paused: false,
  });

  it('[M1.queue/c] is theirs, as if played here: an episode follows its show, a song claims its album and counts on Jellyfin', async () => {
    const s = await server();
    const [spoken, first, second] = songs(episode, tracks[0]!, tracks[1]!);
    s.clock.now = NOW + 900_000;
    const commands = log(
      [0, { type: 'add', refs: [spoken!], how: 'now' }],
      [60_000, position(spoken!.itemId, 60_000, 60)],
      [70_000, { type: 'add', refs: [first!], how: 'now' }],
      [80_000, position(first!.itemId, 10_000, 10)],
      [90_000, position(first!.itemId, 20_000, 10)],
      [100_000, { type: 'started', ...second! }],
      [110_000, position(second!.itemId, 5_000, 5)],
    );

    await sendAll(s, commands);
    await vi.waitFor(() => expect(jellyfin(s)).toHaveLength(4));
    await sendAll(s, commands);
    await settle();

    expect(claimed(s)).toEqual([ref('abs', show.id), album]);
    expect(jellyfin(s)).toHaveLength(4);
    expect(counted(s)).toBe(2);
    const begun = s.bodies.filter(({ call }) => call === 'POST /Sessions/Playing');
    expect(begun.map(({ body }) => (body as { ItemId: string }).ItemId)).toEqual([
      tracks[0]!.id,
      tracks[1]!.id,
    ]);
  });

  it('[M1.queue/c] counts once for Jellyfin and for Home’s taste, though /api/plays tells of the same play', async () => {
    const s = await server();
    const [first, after] = songs(tracks[0]!, tracks[1]!);
    s.clock.now = NOW + 900_000;
    await sendAll(
      s,
      log(
        [0, { type: 'started', ...first! }],
        [15_000, position(first!.itemId, 15_000, 15)],
        [200_000, position(first!.itemId, 200_000, 185)],
        [200_000, { type: 'started', ...after! }],
      ),
    );
    const { duration, title } = songOf(s.db, first!.ref)!;
    const play = { ref: first!.ref, at: NOW, listened: 200, position: duration!, planned: true };
    await s.ok(s.call(PHONE, 'POST', '/api/plays', { plays: [play] }));
    await vi.waitFor(() => expect(jellyfin(s)).toHaveLength(2));
    await settle();

    expect(counted(s)).toBe(1);
    const now = s.clock.now;
    const listened = {
      heard: [],
      tracks: [{ id: first!.ref.id, albumId: null, plays: counted(s), playedAt: now }],
      plays: userPlays(s.db, user(s)),
      airwyrm: importedPlays(s.db, user(s), 0),
      imported: [],
    };
    expect(listened.plays).toHaveLength(1);
    // Another song played one and a half times outweighs one play of it, and not two.
    const rival = (playedAt: number) => ({ ...listened.plays[0]!, ref: lone, playedAt });
    const plays = [...listened.plays, rival(now), rival(now - 60 * 24 * 60 * 60_000)];
    expect(seedsFrom(s.db, listened, now).music.map((seed) => seed.title)).toEqual([title]);
    expect(seedsFrom(s.db, { ...listened, plays }, now).music[0]!.title).toBe(
      songOf(s.db, lone)!.title,
    );
  });

  it('counts for nothing when none was listened to', async () => {
    const s = await server();
    const [one] = songs(tracks[0]!);
    await s.tell(PHONE, { type: 'add', refs: [one!], how: 'now' }, position(one!.itemId, 9_000, 0));
    await settle();
    expect(claimed(s)).toEqual([]);
    expect(jellyfin(s)).toEqual([]);
  });

  it('leaves a show unfollowed since as it is', async () => {
    const s = await server();
    const [one] = songs(episode);
    unfollowShow(s.db, user(s), ref('abs', show.id), NOW + 120_000);
    s.clock.now = NOW + 900_000;
    await sendAll(
      s,
      log(
        [0, { type: 'add', refs: [one!], how: 'now' }],
        [60_000, position(one!.itemId, 60_000, 60)],
      ),
    );
    expect(claimed(s)).toEqual([]);
  });

  it('[M1.queue/c] counts once with a play planned here before it, and with one that carries it on', async () => {
    const s = await server();
    const [one] = songs(tracks[0]!);
    await s.tell(PHONE, { type: 'add', refs: [one!], how: 'now' });
    const plan = await s.play(PHONE, tracks[0]!);
    await s.progress(PHONE, plan.progressTarget.playId, 0, 10);
    s.clock.now = NOW + 60_000;

    await s.tell(PHONE, position(one!.itemId, 40_000, 30));
    await s.play(PHONE, tracks[0]!);
    await s.tell(PHONE, position(one!.itemId, 50_000, 10));
    await settle();

    expect(counted(s)).toBe(1);
  });

  it('counts the first play here of a song it told of first, and that song played again as another', async () => {
    const s = await server();
    const [one] = songs(tracks[0]!);
    await s.tell(PHONE, { type: 'add', refs: [one!], how: 'now' }, position(one!.itemId, 9_000, 9));
    await vi.waitFor(() => expect(counted(s)).toBe(1));
    await s.play(PHONE, tracks[0]!);
    await settle();
    expect(counted(s)).toBe(1);

    s.clock.now = NOW + 3_600_000;
    await s.play(PHONE, tracks[0]!);
    await vi.waitFor(() => expect(counted(s)).toBe(2));
  });

  it('[M1.queue/c] counts each round of a song that repeats, though a play here had the first', async () => {
    const s = await server();
    await s.tell(
      PHONE,
      { type: 'add', refs: songs(tracks[0]!), how: 'now' },
      { type: 'repeat', mode: 'queue' },
    );
    await s.play(PHONE, tracks[0]!);
    const { itemId } = (await s.session(PHONE)).queues.music.current!;
    s.clock.now = NOW + 900_000;

    for (const again of [1, 2]) {
      await s.tell(
        PHONE,
        { type: 'started', itemId, ref: tracks[0]!, again },
        position(itemId, 9_000, 9),
        position(itemId, 12_000, 3),
      );
    }
    await settle();

    expect(counted(s)).toBe(3);
    expect(s.stored(PHONE).history).toHaveLength(2);
    const { music } = (await s.session(PHONE)).queues;
    expect(music.current).toMatchObject({ itemId, again: 2 });
  });
});

describe('a device whose clock is wrong', () => {
  it.each([
    ['slow', -7_200_000],
    ['fast', 7_200_000],
  ])('two hours %s keeps its positions, at the time they were', async (_, off) => {
    const s = await server();
    const { queues } = await s.tell(PHONE, { type: 'add', refs: songs(lone), how: 'now' });
    const { itemId } = queues.music.current!;
    await s.tell(PHONE, { type: 'position', itemId, ms: 1_000, listened: 0, paused: false });
    s.clock.now = NOW + 60_000;
    const told = (ms: number, before: number) =>
      s.ok<CommandsAnswer>(
        s.call(PHONE, 'POST', '/api/sessions/this/commands', {
          sentAt: s.clock.now + off,
          commands: [
            {
              id: randomUUID(),
              at: s.clock.now + off - before,
              type: 'position',
              itemId,
              ms,
              listened: 1,
              paused: false,
            },
          ],
        }),
      );

    const { results, session } = await told(20_000, 10_000);

    expect(results[0]).toMatchObject({ outcome: 'applied' });
    expect(results[0]!.reason).toBeUndefined();
    expect(session.queues.music.position).toEqual({ ms: 20_000, takenAt: NOW + 50_000 });
  });

  it('is left alone while it is only seconds off', async () => {
    const s = await server();
    await s.tell(PHONE, { type: 'add', refs: songs(tracks[0]!, lone), how: 'now' });
    s.clock.now = NOW + 60_000;
    await s.ok(
      s.call(PHONE, 'POST', '/api/sessions/this/commands', {
        sentAt: NOW + 57_000,
        commands: log([30_000, { type: 'next' }]),
      }),
    );
    expect(s.stored(PHONE).history[0]!.playedAt).toBe(NOW + 30_000);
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

  it('goes nowhere when Audiobookshelf holds a newer one, which the session answers, and says so', async () => {
    const { s, tell } = await reading();
    const late = at(-120_000, 20_000);

    const answer = await tell(late);
    const { session } = answer;
    expect(outcomes(answer)).toEqual(['applied: superseded']);
    expect(outcomes(await tell(late))).toEqual(['repeated: superseded']);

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

    const answer = await tell(at(20_000, 30_000), at(10_000, 20_000));
    const { session } = answer;

    expect(outcomes(answer)).toEqual(['applied', 'applied: superseded']);
    expect(session.queues.spoken.position?.ms).toBe(30_000);
  });

  const owed = (s: Server) => heldOf(s.db, s.stored(PHONE).userId, bookRef);

  it.each([
    ['cannot take it', `/items/${book.id}/play`],
    ['refuses it', '/close'],
    ['cannot be asked', '/me/progress/'],
  ])('is held with its listening while Audiobookshelf %s, and told once later', async (_, part) => {
    const { s, tell } = await reading();
    s.down.add(part);
    s.clock.now = NOW + 60_000;
    await tell(at(10_000, 20_000, 10));
    await vi.waitFor(() => expect(s.logs).toContain(POSITION_FAILED));
    expect(owed(s)).toMatchObject({ position: 20, untold: 10 });
    s.down.clear();
    s.bodies.length = 0;

    s.clock.now = NOW + 60_000 + OWED_RESEND_MS;
    await s.tell(PHONE, { type: 'switch', queue: 'music' });

    await vi.waitFor(() => expect(closes(s)).toHaveLength(1));
    expect(closes(s)[0]!.body).toMatchObject({ currentTime: 20, timeListened: 10 });
    await vi.waitFor(() => expect(owed(s)).toBeUndefined());
    s.clock.now += 2 * OWED_RESEND_MS;
    await s.tell(PHONE, { type: 'switch', queue: 'spoken' });
    await new Promise((settled) => setTimeout(settled, 50));
    expect(closes(s)).toHaveLength(1);
  });

  it('goes with the next report of the item’s own play, its listening counted once', async () => {
    const { s, tell } = await reading();
    s.down.add('/close');
    s.clock.now = NOW + 60_000;
    await tell(at(10_000, 20_000, 10));
    await vi.waitFor(() => expect(s.logs).toContain(POSITION_FAILED));
    s.down.clear();

    const { progressTarget, startAt } = await s.play(PHONE, bookRef);
    expect(startAt).toBe(20);
    s.clock.now += 5_000;
    await s.progress(PHONE, progressTarget.playId, 0, 25);
    await s.progress(PHONE, progressTarget.playId, 1, 26);

    const synced = s.bodies.filter(({ call }) => call.endsWith('/sync'));
    expect(synced.map(({ body }) => (body as { timeListened: number }).timeListened)).toEqual([
      11, 1,
    ]);
    expect(owed(s)).toBeUndefined();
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
