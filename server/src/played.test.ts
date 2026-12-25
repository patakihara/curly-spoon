/**
 * An episode marked played and unplayed through the real routes, and one finished before that is
 * played again: Audiobookshelf then says only that it is under way (its `MediaProgress`), and
 * Auralis still knows that it was finished. Its answers are the recorded ones of `listsServer.ts`.
 */
import { ItemDetail, mediaRefKey, type MediaRef, Ok } from '@auralis/schema';
import { afterEach, describe, expect, it } from 'vitest';
import {
  finishedEpisode,
  index,
  karaMe,
  listsServer,
  markCall,
  one,
  refused,
  show1,
  two,
} from './adapters/http/listsServer.js';
import { openDatabase } from './store/connection.js';
import { playedOf } from './store/played.js';

let close: () => Promise<unknown> = () => Promise.resolve();
afterEach(() => close());

async function server(options: Parameters<typeof listsServer>[1] = {}) {
  const db = openDatabase(':memory:');
  index(db);
  const kara = await listsServer(db, options);
  close = () => kara.app.close();
  const episode = async (ref: MediaRef) => {
    const { episodes } = kara.ok(
      await kara.call('GET', `/items/${encodeURIComponent(mediaRefKey(show1))}`),
      ItemDetail,
    );
    const { progress, finished, played } = episodes.find((e) => e.ref.id === ref.id)!;
    return { progress, finished, played };
  };
  const mark = (method: 'PUT' | 'DELETE', ref: MediaRef) =>
    kara.call(method, `/played/${encodeURIComponent(mediaRefKey(ref))}`);
  return { ...kara, db, episode, mark };
}

const under = (ref: MediaRef) => ({
  ...finishedEpisode,
  episodeId: ref.id,
  isFinished: false,
  progress: 0.25,
  lastUpdate: 5,
});
const over = (ref: MediaRef) => ({ ...under(ref), isFinished: true, progress: 1 });

describe('an episode played before', () => {
  it('stays played while it is played again, and only an unplayed mark ends that', async () => {
    const kara = await server({ me: karaMe([over(one)]) });
    expect(await kara.episode(one)).toEqual({ progress: 1, finished: true, played: true });
    expect(await kara.episode(two)).toEqual({ progress: null, finished: false, played: false });

    kara.karaAnswers(karaMe([under(one), under(two)]));
    expect(await kara.episode(one)).toEqual({ progress: 0.25, finished: false, played: true });
    expect(await kara.episode(two)).toEqual({ progress: 0.25, finished: false, played: false });

    expect(kara.ok(await kara.mark('DELETE', one), Ok)).toEqual({ ok: true });
    expect(kara.sent.filter((call) => call === markCall(one))).toHaveLength(1);
    expect(await kara.episode(one)).toEqual({ progress: 0.25, finished: false, played: false });
  });

  it('is marked played on their Audiobookshelf, and nothing but an episode can be', async () => {
    const kara = await server({ me: karaMe([]) });
    expect(kara.ok(await kara.mark('PUT', one), Ok)).toEqual({ ok: true });
    expect(kara.sent).toContain(markCall(one));
    expect(await kara.episode(one)).toEqual({ progress: null, finished: false, played: true });
    expect(await kara.mark('PUT', show1)).toEqual(refused(404, 'not_found'));
    expect(playedOf(kara.db, kara.users.kara!, 'abs')).toEqual(new Set([one.id]));
  });
});
