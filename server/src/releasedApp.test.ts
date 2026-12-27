/**
 * The released Android app, Airwyrm, call by call. It never reads a listening session: it plans each
 * item with `POST /api/play`, reads the files from the media routes, reports to `POST /api/progress`,
 * tells each song it played to `POST /api/plays`, and plays a plan's `next` when an item ends. What
 * those calls answer is compared with `releasedApp.recorded.snap`, recorded before the queue had
 * layers, so a change to the queue that reaches the released app fails here. `next` is asserted
 * apart, in the test itself, since the queue's rules decide it. A plan's `speed` is newer than the
 * app, which passes over what it does not know.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MediaRef, PlaybackPlan, ProgressAnswer } from '@auralis/schema';
import { mediaRefKey } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { itemSummarySchema } from './adapters/audiobookshelf/schemas.js';
import { type Recording, recordingSchema } from './adapters/http/recording.js';
import {
  abs,
  album,
  albumTracks,
  book,
  bookRef,
  episode,
  json,
  mixed,
  nextEpisode,
  ref,
  server,
  tracks,
} from './adapters/http/sessionsServer.js';
import { absTree } from './libraryIndex/rows.js';
import { applyTree, emptyCounts } from './libraryIndex/store.js';

const jellyfin = (call: string): Recording =>
  recordingSchema.parse(
    JSON.parse(
      readFileSync(
        fileURLToPath(new URL(`./adapters/jellyfin/recordings/${call}.json`, import.meta.url)),
        'utf8',
      ),
    ),
  );

/** `recording` as the same call answers at another path, or with another body. */
const answeredAt = (
  { request, response, ...recording }: Recording,
  path: string,
  body = response.body,
): Recording => ({ ...recording, request: { ...request, path }, response: { ...response, body } });

/** Each song of the album but the first, recorded only in the album's answer, as its own answer. */
const songs = (json(jellyfin('jf-album-tracks')) as { Items: { Id: string }[] }).Items.slice(
  1,
).flatMap((item) => [
  answeredAt(jellyfin('jf-track'), `/Items/${item.Id}`, { json: item }),
  answeredAt(jellyfin('jf-stream'), `/Audio/${item.Id}/stream`),
]);

const nextInSeries = itemSummarySchema.parse(json(abs('series-book-1')));
const recordings = [
  jellyfin('jf-stream'),
  ...songs,
  ...[1, 2, 3, 4].map((n) => abs(`multi-file-${n}`)),
  // A report of the episode's play, as one of the book's was answered.
  answeredAt(abs('progress-sync'), abs('episode-close').request.path.replace(/close$/, 'sync')),
];

/** The app on a server whose recorded four-file book comes before a recorded one in its series. */
async function app() {
  const s = await server({ recordings });
  if (book.mediaType !== 'book' || nextInSeries.mediaType !== 'book') throw new Error('not books');
  const [series] = nextInSeries.media.metadata.series!;
  const first = structuredClone(book);
  first.media.metadata.series = [{ ...series!, sequence: '0' }];
  for (const one of [first, nextInSeries]) applyTree(s.db, absTree(one), 2, emptyCounts());

  const answers: { call: string; status: number; answer: unknown }[] = [];
  /** Ids the server makes up, by when they first came. */
  const plays: string[] = [];
  const named = (text: string) =>
    plays.reduce((said, id, n) => said.replaceAll(id, `<play ${n + 1}>`), text);
  const keep = (call: string, status: number, answer: unknown) =>
    answers.push(
      JSON.parse(named(JSON.stringify({ call, status, answer }))) as (typeof answers)[0],
    );
  const call = async <T>(url: string, payload: object, said: string) => {
    const res = await s.call('kara-phone', 'POST', url, payload);
    return { status: res.statusCode, body: res.json<T>(), said: `POST ${url}: ${said}` };
  };

  let open: { item: MediaRef; plan: PlaybackPlan; seq: number } | undefined;
  /** Plans `item`, and answers what it says plays next. */
  const plan = async (item: MediaRef) => {
    const { status, body, said } = await call<PlaybackPlan>(
      '/api/play',
      { ref: item },
      mediaRefKey(item),
    );
    expect(status, JSON.stringify([body, s.logs])).toBe(200);
    const { next, speed: _unread, ...rest } = body;
    if (!plays.includes(rest.progressTarget.playId)) plays.push(rest.progressTarget.playId);
    keep(said, status, rest);
    open = { item, plan: body, seq: 0 };
    return next;
  };
  /** Reads the start of file `n` of what plays, as the player's first request for it does. */
  const file = async (n = 0) => {
    const track = open!.plan.tracks[n]!;
    const at = `item=${encodeURIComponent(mediaRefKey(open!.item))}&at=${track.offset}`;
    const url = `${track.url}?${at}`;
    const res = await s.get('kara-phone', url, { range: 'bytes=0-1' });
    const { 'content-type': type, 'content-range': range, 'accept-ranges': ranges } = res.headers;
    keep(`GET ${url}`, res.statusCode, { type, range, ranges, bytes: res.rawPayload.length });
  };
  /** Reports `position` seconds into what plays, `listened` of them since the last report. */
  const report = async (position: number, listened: number, paused = false) => {
    s.clock.now += Math.round(listened * 1000);
    const { plan: of, seq } = open!;
    open!.seq += 1;
    const { playId } = of.progressTarget;
    const { status, body, said } = await call<ProgressAnswer>(
      '/api/progress',
      { playId, seq, position, listened, paused },
      `${position} s${paused ? ', paused' : ''}`,
    );
    keep(said, status, body);
    return status;
  };
  /** Tells of a song that played to its end. */
  const told = async (item: MediaRef, seconds: number) => {
    const at = s.clock.now - Math.round(seconds * 1000);
    const play = { ref: item, at, listened: seconds, position: seconds, planned: true };
    const { status, body, said } = await call('/api/plays', { plays: [play] }, mediaRefKey(item));
    keep(said, status, body);
  };
  /** Closes what plays, paused `position` seconds in. */
  const close = async (position: number) => {
    const { playId } = open!.plan.progressTarget;
    const last = { seq: open!.seq, position, listened: 0, paused: true };
    const { status, body, said } = await call(`/api/play/${playId}/close`, last, `${position} s`);
    keep(named(said), status, body);
  };
  /** Plays a song to its end, as the app does one of its own queue, and answers what comes next. */
  const song = async (item: MediaRef) => {
    const next = await plan(item);
    await file();
    const length = albumTracks.find(({ Id }) => Id === item.id)!.RunTimeTicks! / 10_000_000;
    await report(0, 0);
    await report(15, 15);
    await report(length, length - 15, true);
    await told(item, length);
    return next;
  };
  return { s, answers, plan, file, report, close, song };
}

describe('the released Android app', () => {
  it('gets the answers it got before the queue had layers, but for what comes next', async () => {
    const { answers, plan, file, report, close, song } = await app();
    const next: Record<string, MediaRef | undefined> = {};

    // An album, into its second song; then that song by itself, which the album plays on from.
    next['an album'] = await plan(album);
    await file();
    await report(0, 0);
    await report(230, 230);
    next['a song of the album'] = await plan(tracks[1]!);
    await file();
    await report(15, 15);

    // Another song by itself, the one following it, then the album they are on. Each is named here,
    // not taken from `next`, so a new rule for what comes next changes no other answer.
    next['a song'] = await song(tracks.at(-1)!);
    next['the song following it'] = await song(tracks[2]!);
    next['the album again'] = await plan(album);

    // A book of four files: into its second, left, come back to, and played to its end.
    next['a book'] = await plan(bookRef);
    await file(0);
    await report(0, 0);
    await report(30, 30, true);
    await close(30);
    // The server has forgotten the play, so the app plans it again and tells it there.
    expect(await report(30, 0)).toBe(404);
    next['the book again'] = await plan(bookRef);
    await file(1);
    await report(90, 60);
    await file(2);
    await report(167.58, 77.58, true);

    // An episode, to its end.
    next['an episode'] = await plan(episode);
    await file();
    await report(0, 0);
    await report(2790.4, 2790.4, true);

    await expect(`${JSON.stringify(answers, null, 2)}\n`).toMatchFileSnapshot(
      join(fileURLToPath(new URL('.', import.meta.url)), 'releasedApp.recorded.snap'),
    );
    expect(next).toEqual({
      'an album': mixed,
      'a song of the album': mixed,
      'a song': tracks[2],
      'the song following it': tracks[3],
      'the album again': mixed,
      'a book': ref('abs', nextInSeries.id),
      'the book again': ref('abs', nextInSeries.id),
      'an episode': nextEpisode,
    });
  });
});
