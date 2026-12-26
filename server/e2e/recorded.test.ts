/**
 * The recorded-upstreams server, driven the way the emulator's smoke test drives it: an Android
 * sign-in through the stand-in sign-on, the code swapped for a bearer, then a plan and a range
 * request on its track. Everything answers from the committed recordings, in-process.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  type ItemDetail,
  type LibraryList,
  mediaRefKey,
  type PlaybackPlan,
  type SessionView,
} from '@auralis/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { topLevelOfKind } from '../src/libraryIndex/store.js';
import { openDatabase } from '../src/store/connection.js';
import { mp3Seconds, type RecordedServer, recordedServer } from './recorded.js';

const tone = readFileSync(
  fileURLToPath(
    new URL('../src/adapters/audiobookshelf/recordings/item-file.m4a', import.meta.url),
  ),
);
const flacTone = readFileSync(
  fileURLToPath(new URL('../src/adapters/jellyfin/recordings/jf-stream.flac', import.meta.url)),
);

let servers: RecordedServer[] = [];
afterEach(async () => {
  await Promise.all(servers.map((s) => s.close()));
  servers = [];
});

async function boot(options: Parameters<typeof recordedServer>[0] = {}) {
  const server = await recordedServer({ logger: false, ...options });
  servers.push(server);
  return server;
}

const path = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};

/** An Android sign-in, as the app starts it and a browser follows it; the app's redirect back. */
async function androidSignIn(server: RecordedServer) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const login = await server.app.inject({
    url: `/api/auth/login?client=android&code_challenge=${challenge}&device_id=emulator`,
  });
  expect(login.statusCode, login.body).toBe(302);
  const authorize = String(login.headers.location);
  const back = server.signOn.authorize(authorize);
  const callback = await server.app.inject({ url: path(back) });
  return { verifier, authorize, back, callback };
}

async function bearerFor(server: RecordedServer) {
  const { verifier, callback } = await androidSignIn(server);
  const code = new URL(String(callback.headers.location)).searchParams.get('code') ?? '';
  const res = await server.app.inject({
    method: 'POST',
    url: '/api/auth/token',
    payload: { code, codeVerifier: verifier },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ token: string }>().token;
}

/** Turns on the setting that shows everyone's library, as a person would. */
async function seesEveryones(server: RecordedServer, headers: Record<string, string>) {
  const changed = await server.app.inject({
    method: 'PUT',
    url: '/api/settings',
    headers,
    payload: { showEveryonesLibrary: true },
  });
  expect(changed.statusCode, changed.body).toBe(200);
}

describe('the recorded-upstreams server', () => {
  it('boots and answers its health check', async () => {
    const server = await boot();
    const res = await server.app.inject({ url: '/api/health' });
    expect(res.json()).toEqual({ status: 'ok', commit: null, signOn: true });
  });

  it('sends an Android sign-in to the stand-in sign-on, which returns it to the app with a code and the same state', async () => {
    const server = await boot({ address: '10.0.2.2', port: 8787, signOnPort: 8788 });
    const { authorize, back, callback } = await androidSignIn(server);
    expect(authorize.startsWith('http://10.0.2.2:8788/authorize?')).toBe(true);
    const sent = new URL(authorize).searchParams;
    const returned = new URL(back);
    expect(`${returned.origin}${returned.pathname}`).toBe('http://10.0.2.2:8787/api/auth/callback');
    expect(returned.searchParams.get('state')).toBe(sent.get('state'));
    expect(callback.statusCode, callback.body).toBe(302);
    expect(String(callback.headers.location)).toMatch(/^auralis:\/\/auth\/callback\?code=[\w-]+$/);
  });

  it('swaps the callback code for a bearer that is the recorded identity', async () => {
    const server = await boot();
    const token = await bearerFor(server);
    const me = await server.app.inject({
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ username: server.user.username });
  });

  it('signs in more than once in one boot', async () => {
    const server = await boot();
    await bearerFor(server);
    await bearerFor(server);
  });

  it('[M1.shell] lists the recorded books, shows and albums to a person showing everyone’s library, each owned', async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    await seesEveryones(server, headers);
    const listed = async (medium: string) => {
      const res = await server.app.inject({ url: `/api/library/${medium}`, headers });
      expect(res.statusCode, res.body).toBe(200);
      return res.json<LibraryList>().items;
    };
    for (const [medium, item] of [
      ['books', server.multiFile],
      ['podcasts', server.show],
      ['music', server.album],
    ] as const) {
      expect(await listed(medium)).toContainEqual(
        expect.objectContaining({ ref: item, availability: { kind: 'owned' } }),
      );
    }
  });

  it("[M1.shell] names the show's episode that plays, one of the show's own episodes", async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    const show = await server.app.inject({
      url: `/api/items/${server.show.source}:${server.show.id}`,
      headers,
    });
    expect(show.statusCode, show.body).toBe(200);
    expect(show.json<ItemDetail>().episodes.map((e) => e.ref)).toContainEqual(server.episode);
    const planned = await server.app.inject({
      method: 'POST',
      url: '/api/play',
      headers,
      payload: { ref: server.episode },
    });
    expect(planned.statusCode, planned.body).toBe(200);
  });

  it('[M2.sorting] orders each recorded show as its recorded feed says: the serial one oldest first, the episodic one newest first', async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    await seesEveryones(server, headers);
    const shows = await server.app.inject({ url: '/api/library/podcasts', headers });
    const sorts = await Promise.all(
      shows.json<LibraryList>().items.map(async ({ ref }) => {
        const page = await server.app.inject({
          url: `/api/items/${ref.source}:${ref.id}`,
          headers,
        });
        return [ref.id, page.json<ItemDetail>().sort] as const;
      }),
    );
    expect(sorts).toHaveLength(2);
    expect(Object.fromEntries(sorts)[server.show.id]).toBe('oldest');
    expect(sorts.find(([id]) => id !== server.show.id)?.[1]).toBe('newest');
  });

  it("[M2.sorting] stores each recorded show's order as read from its feed, never left unknown", async () => {
    const server = await boot();
    const db = openDatabase(server.database);
    try {
      const orders = db
        .prepare(
          `SELECT upstream_id AS id, episode_order AS episodeOrder FROM index_items
           WHERE source = 'abs' AND kind = 'show'`,
        )
        .all() as { id: string; episodeOrder: string | null }[];
      expect(orders).toHaveLength(2);
      expect(orders.find((o) => o.id === server.show.id)?.episodeOrder).toBe('serial');
      expect(orders.find((o) => o.id !== server.show.id)?.episodeOrder).toBe('episodic');
    } finally {
      db.close();
    }
  });

  it('plans the recorded item, and its track answers a range request with 206 audio', async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    const planned = await server.app.inject({
      method: 'POST',
      url: '/api/play',
      headers,
      payload: { ref: server.playable },
    });
    expect(planned.statusCode, planned.body).toBe(200);
    const [track] = planned.json<PlaybackPlan>().tracks;
    expect(track).toBeDefined();

    const res = await server.app.inject({
      url: track!.url,
      headers: { ...headers, range: 'bytes=0-99' },
    });
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-type']).toBe('audio/mp4');
    expect(res.headers['content-range']).toBe(`bytes 0-99/${tone.byteLength}`);
    expect(res.rawPayload).toEqual(tone.subarray(0, 100));
  });

  it('plans the recorded four-file book as four tracks, each answering a range request with 206', async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    const planned = await server.app.inject({
      method: 'POST',
      url: '/api/play',
      headers,
      payload: { ref: server.multiFile },
    });
    expect(planned.statusCode, planned.body).toBe(200);
    const { tracks, chapters } = planned.json<PlaybackPlan>();
    expect(tracks).toHaveLength(4);
    expect(chapters).toHaveLength(4);
    for (const track of tracks) {
      const res = await server.app.inject({
        url: track.url,
        headers: { ...headers, range: 'bytes=0-9' },
      });
      expect(res.statusCode, track.url).toBe(206);
      expect(res.headers['content-type']).toBe('audio/mpeg');
    }
  });

  it('times the four-file book by its 5 s stand-in tones, so its tracks and chapters meet end to end', async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    const planned = await server.app.inject({
      method: 'POST',
      url: '/api/play',
      headers,
      payload: { ref: server.multiFile },
    });
    const { tracks, chapters } = planned.json<PlaybackPlan>();
    let offset = 0;
    tracks.forEach((track, i) => {
      expect(track.duration).toBeCloseTo(5, 1);
      expect(track.offset).toBeCloseTo(offset, 6);
      expect(chapters[i]!.start).toBeCloseTo(track.offset, 6);
      expect(chapters[i]!.end).toBeCloseTo(track.offset + track.duration, 6);
      offset += track.duration;
    });
    // The titles are the recording's own.
    expect(chapters[1]!.title).toBe('Ars Lunga');
  });

  it.each([
    ['its 5 s tones', false, [5, 5, 5, 5]],
    ['its files as long as recorded', true, [21, 62, 41, 44]],
  ] as const)('times the four-file book alike everywhere, by %s', async (_, wholeBook, lengths) => {
    const server = await boot({ wholeBook });
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    const post = (url: string, payload: object) =>
      server.app.inject({ method: 'POST', url, headers, payload });
    const plan = (await post('/api/play', { ref: server.multiFile })).json<PlaybackPlan>();
    lengths.forEach((length, i) => {
      expect(Math.abs(plan.tracks[i]!.duration - length)).toBeLessThan(3);
    });
    const file = await server.app.inject({ url: plan.tracks[1]!.url, headers });
    expect(mp3Seconds(file.rawPayload)).toBeCloseTo(plan.tracks[1]!.duration, 6);

    const total = plan.chapters.at(-1)!.end;
    const key = mediaRefKey(server.multiFile);
    const read = async <T>(url: string) => (await server.app.inject({ url, headers })).json<T>();
    const item = await read<ItemDetail>(`/api/items/${key}`);
    expect(item.chapters).toEqual(plan.chapters);
    expect(item.duration).toBeCloseTo(total, 6);
    // As the library page that was indexed has it too.
    const db = openDatabase(server.database);
    const indexed = topLevelOfKind(db, 'book').find(({ id }) => id === server.multiFile.id);
    db.close();
    expect(indexed!.duration).toBeCloseTo(total, 6);
    // As far through as the recorded person was, 20 s of 168.
    expect(item.progress).toBeCloseTo(0.119, 3);

    // The queue has a chapter an entry, each as long.
    const told = await server.app.inject({
      method: 'POST',
      url: '/api/sessions/this/commands',
      headers,
      payload: {
        sentAt: Date.now(),
        commands: [
          {
            type: 'add',
            id: randomUUID(),
            at: Date.now(),
            how: 'now',
            refs: [{ ref: server.multiFile }],
            from: 0,
          },
        ],
      },
    });
    expect(told.statusCode, told.body).toBe(200);
    const { queues } = await read<SessionView>('/api/sessions/this');
    const { current, user, context } = queues.spoken;
    const entries = [current!, ...user, ...(context?.items ?? [])];
    expect(entries.map(({ title }) => title)).toEqual(plan.chapters.map(({ title }) => title));
    entries.forEach((entry, i) => {
      expect(entry.duration).toBeCloseTo(plan.tracks[i]!.duration, 6);
    });
  });

  it('plans the recorded Jellyfin track, and its track answers a range request with 206 FLAC', async () => {
    const server = await boot();
    expect(server.music.source).toBe('jellyfin');
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    const planned = await server.app.inject({
      method: 'POST',
      url: '/api/play',
      headers,
      payload: { ref: server.music },
    });
    expect(planned.statusCode, planned.body).toBe(200);
    const { tracks } = planned.json<PlaybackPlan>();
    expect(tracks).toHaveLength(1);
    expect(tracks[0]!.mime).toBe('audio/flac');

    const res = await server.app.inject({
      url: tracks[0]!.url,
      headers: { ...headers, range: 'bytes=0-99' },
    });
    expect(res.statusCode, res.body).toBe(206);
    expect(res.headers['content-type']).toBe('audio/flac');
    expect(res.headers['content-range']).toBe(`bytes 0-99/${flacTone.byteLength}`);
    expect(res.rawPayload).toEqual(flacTone.subarray(0, 100));
  });

  it('takes a progress report and a close for each book and the track it plans', async () => {
    const server = await boot();
    const headers = { authorization: `Bearer ${await bearerFor(server)}` };
    for (const ref of [server.playable, server.multiFile, server.music]) {
      const planned = await server.app.inject({
        method: 'POST',
        url: '/api/play',
        headers,
        payload: { ref },
      });
      expect(planned.statusCode, planned.body).toBe(200);
      const { playId } = planned.json<PlaybackPlan>().progressTarget;
      const reported = await server.app.inject({
        method: 'POST',
        url: '/api/progress',
        headers,
        payload: { playId, seq: 0, position: 3, listened: 0, paused: false },
      });
      expect(reported.statusCode, reported.body).toBe(200);
      const closed = await server.app.inject({
        method: 'POST',
        url: `/api/play/${playId}/close`,
        headers,
        payload: { seq: 1, position: 4, listened: 0, paused: true },
      });
      expect(closed.statusCode, closed.body).toBe(200);
    }
  });

  it('signs in another person when the sign-in names one', async () => {
    const server = await boot();
    const signedInAs = async (hint: string | null) => {
      const login = await server.app.inject({ url: '/api/auth/login' });
      const authorize = new URL(String(login.headers.location));
      if (hint !== null) authorize.searchParams.set('login_hint', hint);
      const callback = await server.app.inject({
        url: path(server.signOn.authorize(authorize.toString())),
        cookies: Object.fromEntries(login.cookies.map(({ name, value }) => [name, value])),
      });
      expect(callback.statusCode, callback.body).toBe(302);
      const cookies = Object.fromEntries(callback.cookies.map(({ name, value }) => [name, value]));
      const session = await server.app.inject({ url: '/api/sessions/this', cookies });
      return (session.json() as { person: string }).person;
    };
    const recorded = await signedInAs(null);
    const other = await signedInAs('mags');
    expect(other).not.toBe(recorded);
    expect(await signedInAs('mags')).toBe(other);
    expect(await signedInAs(null)).toBe(recorded);
  });

  it('refuses a callback whose state is not the sign-in it started', async () => {
    const server = await boot();
    const login = await server.app.inject({
      url: `/api/auth/login?client=android&code_challenge=${'a'.repeat(43)}`,
    });
    const back = new URL(server.signOn.authorize(String(login.headers.location)));
    back.searchParams.set('state', randomBytes(24).toString('base64url'));
    const callback = await server.app.inject({ url: path(back.toString()) });
    expect(callback.statusCode).toBe(400);
    expect(callback.json()).toEqual({ error: 'bad_state' });
  });

  it('refuses a sign-in whose ID token carries another nonce than the one the app sent', async () => {
    const server = await boot();
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const login = await server.app.inject({
      url: `/api/auth/login?client=android&code_challenge=${challenge}`,
    });
    const authorize = new URL(String(login.headers.location));
    authorize.searchParams.set('nonce', randomBytes(24).toString('base64url'));
    const callback = await server.app.inject({
      url: path(server.signOn.authorize(authorize.toString())),
    });
    expect(callback.statusCode).toBe(400);
    expect(callback.json()).toEqual({ error: 'bad_token' });
  });

  it('refuses at the stand-in sign-on a sign-in sent back anywhere but the app', async () => {
    const server = await boot();
    const login = await server.app.inject({
      url: `/api/auth/login?client=android&code_challenge=${'a'.repeat(43)}`,
    });
    const elsewhere = new URL(String(login.headers.location));
    elsewhere.searchParams.set('redirect_uri', 'http://elsewhere.invalid/api/auth/callback');
    expect(() => server.signOn.authorize(elsewhere.toString())).toThrow(/redirect_uri/);
  });

  it('refuses a play without a session', async () => {
    const server = await boot();
    const res = await server.app.inject({
      method: 'POST',
      url: '/api/play',
      payload: { ref: server.playable },
    });
    expect(res.statusCode).toBe(401);
  });
});
