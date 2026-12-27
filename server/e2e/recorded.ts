/**
 * The real server on recorded upstreams, for the Android emulator's tests. It is `assembleServer`,
 * as `main.ts` runs it, configured through its environment, with one thing swapped: the `fetch`
 * its adapters are given answers from the committed recordings instead of the network.
 *
 * Before it starts, one index pass reads every library page the recordings hold, each page on
 * its own (the four-file book is on the books library's page 15, the show and the albums on page
 * 4), so the library lists hold the recorded books, shows and albums, each recorded show ordered
 * by its recorded feed. The scheduled index job stays
 * off: a real run starts from the first page, which is not recorded.
 *
 * The sign-on is replayed from its recordings (discovery, keys, token exchange, userinfo) by a
 * stand-in that also does the two things a browser meets and a recording cannot hold: it serves
 * the authorize step, sending the browser back to the app with a fresh code and the same state,
 * and it re-signs the recorded ID token with the test key for that sign-in's nonce and the time of
 * the exchange. Every other claim is the recording's, so the identity is the recorded one, unless the
 * authorize step names another.
 *
 * Requests run on stand-in mediums (`standInMedia.ts`), since a real medium's download is never
 * recorded, and the job turns every second so a test sees them move. Search lists books from a
 * stand-in catalogue (`standInBooks.ts`) over the recorded Audible search, and albums from the real
 * album catalogue over MusicBrainz's recorded searches (`standInAlbums.ts`).
 *
 * Nothing here ships: the image copies `server/src` without its tests and recordings, and never
 * this folder (`scripts/guards/image.test.mjs`).
 */
import { createServer, type Server as HttpServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type MediaRef } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import { AbsClient } from '../src/adapters/audiobookshelf/client.js';
import { type FetchLike } from '../src/adapters/http/fetch.js';
import { type Recording, recordingSchema } from '../src/adapters/http/recording.js';
import { replayFetch, standInsBeside } from '../src/adapters/http/replay.js';
import { PLACEHOLDER, PLACEHOLDER_ORIGIN } from '../src/adapters/http/scrub.js';
import { decodePart, signWithTestKey } from '../src/adapters/http/testSigningKey.js';
import { parseFeed } from '../src/adapters/feed/client.js';
import { ABS_PODCAST_CALLS, ABS_STUBS_CALLS } from '../src/adapters/record-podcasts.js';
import { JellyfinClient } from '../src/adapters/jellyfin/client.js';
import { type BuildAppOptions } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { runIndex } from '../src/libraryIndex/job.js';
import { topLevelOfKind } from '../src/libraryIndex/store.js';
import { assembleServer } from '../src/server.js';
import { openDatabase } from '../src/store/connection.js';
import { s256 } from '../src/store/signIn.js';
import { keepEveryTrack, standInAlbums } from './standInAlbums.js';
import { type BookSource, standInBooks } from './standInBooks.js';
import { standInMedia } from './standInMedia.js';
import { type MusicSource, standInMusic } from './standInMusic.js';
import { standInShows } from './standInShows.js';
import { standInSpotify } from './standInSpotify.js';

const ADAPTERS = fileURLToPath(new URL('../src/adapters/', import.meta.url));

/** The recorded sign-on's issuer, as its discovery, ID token and the scrubber name it. */
const SIGN_ON_ISSUER = PLACEHOLDER_ORIGIN;
const ABS_ORIGIN = 'http://abs.upstream.invalid';
const JELLYFIN_ORIGIN = 'http://jellyfin.upstream.invalid';
/** Listens on loopback only; the emulator reaches it as 10.0.2.2, or through `adb reverse`. */
const LISTEN_HOST = '127.0.0.1';

export interface RecordedServerOptions {
  /** The host clients use in URLs; the listeners stay on loopback. Default `127.0.0.1`. */
  address?: string;
  port?: number;
  signOnPort?: number;
  logger?: BuildAppOptions['logger'];
  /** The recorded person, as if they had begun nothing on Audiobookshelf or Jellyfin. */
  nothingPlayed?: boolean;
  /** How Search's source of books the library lacks behaves. Default: it answers. */
  bookSource?: BookSource;
  /** How YouTube Music behaves. Default: there is none, as with no extractor named. */
  music?: MusicSource;
  /** The recorded album as one whose every track is a kept song, so its page offers its copy. */
  keptAlbum?: boolean;
  /**
   * The four-file book's files as long as they were recorded, 21 to 62 s, each the tone over and over.
   * Default: one 5 s tone each, so that a test hears a file end, but every chapter is as good as over.
   */
  wholeBook?: boolean;
  /** Spotify playlist import over the recorded All Out 80s and its searches; needs `music`. */
  spotify?: boolean;
  /**
   * Shows from iTunes' recorded searches, a show asked for arriving as the recorded show other than
   * the one whose episode plays (`standInShows.ts`).
   */
  shows?: boolean;
}

export interface RecordedServer {
  /** The app, built and ready; `listen()` opens it and the sign-on to the network. */
  app: FastifyInstance;
  /** Where clients reach the app. */
  origin: string;
  signOn: {
    origin: string;
    /** The authorize step: an authorization URL in, where the browser is sent back to out. */
    authorize(url: string): string;
  };
  /** The recorded identity every sign-in becomes. */
  user: { username: string; groups: string[] };
  /** The recorded item that plays: one file. */
  playable: MediaRef;
  /** The recorded book of four files, played directly, timed everywhere by its stand-in tones. */
  multiFile: MediaRef;
  /** The recorded Jellyfin track that plays, its file the 5 s FLAC stand-in tone. */
  music: MediaRef;
  /** The recorded show the podcasts list holds, whose recorded episode plays. */
  show: MediaRef;
  /** That show's episode that plays. */
  episode: MediaRef;
  /** The recorded album the music list holds, which plays. */
  album: MediaRef;
  /** The database file the server and its index share. */
  database: string;
  listen(): Promise<void>;
  close(): Promise<void>;
}

function recordingsOf(upstream: string): Recording[] {
  const dir = join(ADAPTERS, upstream, 'recordings');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => recordingSchema.parse(JSON.parse(readFileSync(join(dir, name), 'utf8'))));
}

function call(recordings: Recording[], name: string): Recording {
  const found = recordings.find((r) => r.call === name);
  if (!found) throw new Error(`no ${name} recording`);
  return found;
}

function jsonOf<T>(recording: Recording): T {
  const { body } = recording.response;
  if (body === null || !('json' in body)) throw new Error(`${recording.call} has no JSON body`);
  return body.json as T;
}

/** An MPEG-1 Layer III file's length in seconds, from its frames: 1152 samples each. */
export function mp3Seconds(bytes: Uint8Array): number {
  const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const RATES = [44_100, 48_000, 32_000];
  let at = 0;
  let frames = 0;
  let rate = 0;
  while (at + 4 <= bytes.length) {
    const [a, b, c] = [bytes[at]!, bytes[at + 1]!, bytes[at + 2]!];
    if (a !== 0xff || (b & 0xfe) !== 0xfa)
      throw new Error(`not an MPEG-1 Layer III frame at ${at}`);
    const bitrate = BITRATES[c >> 4];
    rate = RATES[(c >> 2) & 3] ?? 0;
    if (!bitrate || !rate) throw new Error(`a free or bad bitrate or sample rate at ${at}`);
    at += Math.floor((144_000 * bitrate) / rate) + ((c >> 1) & 1);
    frames++;
  }
  return (frames * 1152) / rate;
}

/** The recordings of the four-file book's files, each answered with the one stand-in tone. */
const FILE_CALL = /^multi-file-(\d+)$/;

/** How many times each of the four-file book's files plays the tone: once, or to its recorded length. */
function tonesOf(play: Recording, toneSeconds: number, whole: boolean): number[] {
  const { audioTracks } = jsonOf<{ audioTracks: { duration: number }[] }>(play);
  return audioTracks.map(({ duration }) => (whole ? Math.round(duration / toneSeconds) : 1));
}

interface Timed {
  duration?: number;
  currentTime?: number;
  progress?: number;
  audioTracks?: { duration: number; startOffset: number }[];
  tracks?: { duration: number; startOffset: number }[];
  audioFiles?: { duration: number }[];
  chapters?: { start: number; end: number }[];
}

/**
 * `recorded` with the book `id` timed by files of these `lengths` in seconds, wherever the answer has it:
 * a play session, its item, a library page, or how far its person is, who is as far through as recorded.
 * Each file starts where the last ends, and is one chapter under its recorded title. The recordings keep
 * the real timings, which the adapter tests read.
 */
function timedByStandIns(recorded: Recording, id: string, lengths: number[]): Recording {
  const { body } = recorded.response;
  if (body === null || !('json' in body)) return recorded;
  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((sum, s) => sum + s, 0));
  const total = lengths.reduce((sum, s) => sum + s, 0);
  const time = (timed: Timed) => {
    if (timed.duration !== undefined) timed.duration = total;
    if (timed.progress !== undefined) timed.currentTime = timed.progress * total;
    timed.audioFiles?.forEach((file, i) => (file.duration = lengths[i]!));
    for (const track of [timed.audioTracks, timed.tracks]) {
      track?.forEach((t, i) => Object.assign(t, { startOffset: starts[i], duration: lengths[i] }));
    }
    timed.chapters?.forEach((chapter, i) => {
      Object.assign(chapter, { start: starts[i], end: starts[i]! + lengths[i]! });
    });
  };
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    const its = value as { id?: unknown; libraryItemId?: unknown; media?: Timed };
    if (its.id === id || its.libraryItemId === id) {
      time(value as Timed);
      if (its.media) time(its.media);
    }
    Object.values(value).forEach(visit);
  };
  const timed = structuredClone(recorded);
  visit(jsonOf(timed));
  return timed;
}

/**
 * The recorded sync, as it would answer for the session [play] opened: ABS's sync is recorded for
 * M1.progress's own session only, which the server does not replay, so each session it plans
 * syncs with that recording's answer under its own path.
 */
function syncFor(play: Recording, sync: Recording): Recording {
  const { id } = jsonOf<{ id: string }>(play);
  const synced = structuredClone(sync);
  synced.call = `${play.call}-sync`;
  synced.request.path = `/api/session/${id}/sync`;
  return synced;
}

/** A recording answered as if its person had played nothing: their own progress, played tracks. */
function asNothingPlayed(recording: Recording): Recording {
  const { path, query } = recording.request;
  const own = path === '/api/me';
  const played = path === '/Items' && query.Filters === 'IsPlayed';
  if (!own && !played) return recording;
  const blank = structuredClone(recording);
  const json = jsonOf<{ mediaProgress?: unknown[]; Items?: unknown[]; TotalRecordCount?: number }>(
    blank,
  );
  if (own) json.mediaProgress = [];
  else Object.assign(json, { Items: [], TotalRecordCount: 0 });
  return blank;
}

/** A recorded page's query value, as a number. */
function queryNumber(recording: Recording, name: string): number {
  const value = Number(recording.request.query[name]);
  if (!Number.isInteger(value)) throw new Error(`${recording.call} has no ${name}`);
  return value;
}

/**
 * Indexes every library page the recordings hold into the database at `file`, one pass a page,
 * each over that page's own library only: an Audiobookshelf items page by its `page` and `limit`,
 * a Jellyfin albums page by its `StartIndex`, `Limit` and `ParentId`. Throws if a pass fails or
 * fails to read any show's feed, so no recorded show is left in the unknown order.
 */
async function indexRecordedPages(
  file: string,
  upstreams: {
    abs: { recordings: Recording[]; fetch: FetchLike };
    jellyfin: { recordings: Recording[]; fetch: FetchLike };
  },
): Promise<void> {
  const token = PLACEHOLDER;
  const abs = new AbsClient({ baseUrl: ABS_ORIGIN, token, fetch: upstreams.abs.fetch });
  const jellyfin = new JellyfinClient({
    baseUrl: JELLYFIN_ORIGIN,
    token,
    fetch: upstreams.jellyfin.fetch,
  });
  const db = openDatabase(file);
  const passes: Parameters<typeof runIndex>[0][] = [];
  // The recorded shows' feeds, so the index orders each as its feed says: the first serial, the
  // second episodic. Any other feed is not read, and keeps the default order.
  const showFeeds = recordingsOf('feed').filter((r) => /^show-\d+-feed$/.test(r.call));
  const feeds = async (url: string) => {
    const feed = showFeeds.find((r) => r.request.path === new URL(url).pathname);
    if (feed === undefined) throw new Error(`no feed for ${url}`);
    const { body } = feed.response;
    if (body === null || !('text' in body)) throw new Error(`${feed.call} has no text body`);
    return parseFeed(body.text);
  };
  try {
    for (const page of upstreams.abs.recordings) {
      const library = /^\/api\/libraries\/([^/]+)\/items$/.exec(page.request.path)?.[1];
      // A read of the newest items, as a book's import makes, is no page of the library.
      if (library === undefined || page.request.query['page'] === undefined) continue;
      passes.push({
        db,
        pageSize: queryNumber(page, 'limit'),
        pages: { first: queryNumber(page, 'page'), count: 1 },
        feeds,
        abs: {
          getLibraries: async () => (await abs.getLibraries()).filter((l) => l.id === library),
          getLibraryItems: abs.getLibraryItems.bind(abs),
          getItemSummary: abs.getItemSummary.bind(abs),
          findItemSummary: abs.findItemSummary.bind(abs),
        },
      });
    }
    for (const page of upstreams.jellyfin.recordings) {
      const { IncludeItemTypes: types, ParentId: library } = page.request.query;
      if (page.request.path !== '/Items' || types !== 'MusicAlbum' || library === undefined) {
        continue;
      }
      const size = queryNumber(page, 'Limit');
      passes.push({
        db,
        pageSize: size,
        pages: { first: queryNumber(page, 'StartIndex') / size, count: 1 },
        jellyfin: {
          getLibraries: async () => (await jellyfin.getLibraries()).filter((l) => l.Id === library),
          getAlbums: jellyfin.getAlbums.bind(jellyfin),
          getAlbumTracks: jellyfin.getAlbumTracks.bind(jellyfin),
          findAlbum: jellyfin.findAlbum.bind(jellyfin),
        },
      });
    }
    for (const pass of passes) {
      for (const [source, run] of Object.entries(await runIndex(pass))) {
        if (run.error !== null) throw new Error(`indexing ${source}: ${run.error}`);
        if (run.counts.feedsFailed > 0) {
          throw new Error(`indexing ${source}: ${run.counts.feedsFailed} feed(s) not read`);
        }
      }
    }
  } finally {
    db.close();
  }
}

/** The titles of the books the index holds. */
/** The recorded show other than `played`, the one a stand-in podcast request brings. */
function otherShow(file: string, played: string): MediaRef {
  const db = openDatabase(file);
  try {
    const other = topLevelOfKind(db, 'show').find(({ id }) => id !== played);
    if (other === undefined) throw new Error('the recordings hold one show');
    return { source: 'abs', id: other.id };
  } finally {
    db.close();
  }
}

function heldTitles(file: string): string[] {
  const db = openDatabase(file);
  try {
    return topLevelOfKind(db, 'book').map(({ title }) => title);
  } finally {
    db.close();
  }
}

/** Sends each request to the replay for its upstream's origin. */
function byOrigin(upstreams: Record<string, FetchLike>): FetchLike {
  return (url, init) => {
    const replay = upstreams[new URL(url).origin];
    if (!replay) throw new Error(`no recorded upstream at ${new URL(url).origin}`);
    return replay(url, init);
  };
}

interface Pending {
  nonce: string;
  challenge: string;
  /** Who signs in, by `login_hint`, when it is not the recorded person. */
  as: string | null;
}

/**
 * The recorded sign-on, with a live authorize step and ID tokens minted per exchange. An authorize
 * with a `login_hint` signs in another person by that name, in the recorded one's groups.
 */
function standInSignOn(options: { origin: string; clientId: string; redirectUri: string }) {
  const recorded = recordingsOf('oidc');
  const discovery = structuredClone(call(recorded, 'discovery'));
  const discoveryJson = jsonOf<{ authorization_endpoint: string; token_endpoint: string }>(
    discovery,
  );
  discoveryJson.authorization_endpoint = `${options.origin}/authorize`;
  const tokenPath = new URL(discoveryJson.token_endpoint).pathname;
  const token = call(recorded, 'token');
  const tokenJson = jsonOf<{ id_token: string }>(token);
  const [idHeader, idPayload] = tokenJson.id_token.split('.') as [string, string];
  const claims = decodePart(idPayload) as { iat: number; exp: number };
  const userinfo = jsonOf<object>(call(recorded, 'userinfo'));
  const replay = replayFetch(recorded.map((r) => (r.call === 'discovery' ? discovery : r)));
  const pending = new Map<string, Pending>();
  /** Who each access token given to another person names. */
  const others = new Map<string, { sub: string; preferred_username: string; name: string }>();

  function authorize(url: string): string {
    const params = new URL(url).searchParams;
    const need = (name: string, expected?: string): string => {
      const value = params.get(name);
      if (value === null || value === '' || (expected !== undefined && value !== expected)) {
        throw new Error(`authorize: ${name} is ${value === null ? 'missing' : `not ${expected}`}`);
      }
      return value;
    };
    need('response_type', 'code');
    need('client_id', options.clientId);
    const redirectUri = need('redirect_uri', options.redirectUri);
    need('code_challenge_method', 'S256');
    const state = need('state');
    const code = randomBytes(24).toString('base64url');
    pending.set(code, {
      nonce: need('nonce'),
      challenge: need('code_challenge'),
      as: params.get('login_hint'),
    });
    const back = new URL(redirectUri);
    back.searchParams.set('code', code);
    back.searchParams.set('state', state);
    return back.toString();
  }

  const fetch: FetchLike = async (url, init) => {
    if ((init?.method ?? 'GET') !== 'POST' || new URL(url).pathname !== tokenPath) {
      const bearer = new Headers(init?.headers).get('authorization') ?? '';
      const other = others.get(bearer.replace(/^Bearer /, ''));
      if (other !== undefined) return Response.json({ ...userinfo, ...other });
      return replay(url, init);
    }
    const form = new URLSearchParams(String(init?.body ?? ''));
    const code = form.get('code') ?? '';
    const started = pending.get(code);
    pending.delete(code);
    if (!started || s256(form.get('code_verifier') ?? '') !== started.challenge) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    const { as } = started;
    const other = as === null ? null : { sub: `sub-of-${as}`, preferred_username: as, name: as };
    const access = other === null ? {} : { access_token: randomBytes(24).toString('base64url') };
    if (other !== null) others.set(access.access_token!, other);
    const now = Math.floor(Date.now() / 1000);
    const idToken = signWithTestKey(decodePart(idHeader), {
      ...claims,
      ...other,
      nonce: started.nonce,
      iat: now,
      auth_time: now,
      exp: now + (claims.exp - claims.iat),
    });
    return new Response(JSON.stringify({ ...tokenJson, ...access, id_token: idToken }), {
      status: token.response.status,
      headers: token.response.headers,
    });
  };

  return { authorize, fetch };
}

/** The standing sign-on's authorize step over HTTP: a 302 back to the app, or a 400. */
function signOnListener(authorize: (url: string) => string, origin: string): HttpServer {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', origin);
    if (req.method !== 'GET' || url.pathname !== '/authorize') {
      res.writeHead(404).end();
      return;
    }
    try {
      res.writeHead(302, { location: authorize(url.toString()) }).end();
    } catch (error) {
      res.writeHead(400, { 'content-type': 'text/plain' }).end(String(error));
    }
  });
}

export async function recordedServer(options: RecordedServerOptions = {}): Promise<RecordedServer> {
  const address = options.address ?? LISTEN_HOST;
  const port = options.port ?? 8787;
  const signOnPort = options.signOnPort ?? 8788;
  const origin = `http://${address}:${port}`;
  const signOnOrigin = `http://${address}:${signOnPort}`;

  const dataDir = mkdtempSync(join(tmpdir(), 'auralis-recorded-'));
  const secret = (name: string) => {
    const file = join(dataDir, name);
    writeFileSync(file, `${PLACEHOLDER}\n`);
    chmodSync(file, 0o600);
    return file;
  };
  const clientId = (
    decodePart(
      jsonOf<{ id_token: string }>(call(recordingsOf('oidc'), 'token')).id_token.split('.')[1]!,
    ) as { azp: string }
  ).azp;
  const config = loadConfig({
    PORT: String(port),
    HOST: LISTEN_HOST,
    DATA_DIR: join(dataDir, 'data'),
    PUBLIC_ORIGIN: origin,
    OIDC_ISSUER: SIGN_ON_ISSUER,
    OIDC_CLIENT_ID: clientId,
    OIDC_CLIENT_SECRET_FILE: secret('oidc-client-secret'),
    ABS_URL: ABS_ORIGIN,
    ABS_PROVISION_KEY_FILE: secret('abs-provision-key'),
    JELLYFIN_URL: JELLYFIN_ORIGIN,
    JELLYFIN_API_KEY_FILE: secret('jellyfin-api-key'),
    // The recordings hold a few pages of each library, not the first a real run starts from.
    INDEX_EVERY_MINUTES: '0',
    // Nothing here answers for LRCLIB, and the backfill would ask it of every recorded track.
    LYRICS_EVERY_MINUTES: '0',
    LRCLIB_URL: '',
    REQUESTS_EVERY_SECONDS: '1',
  });

  const signOn = standInSignOn({
    origin: signOnOrigin,
    clientId,
    redirectUri: config.oidc!.redirectUri,
  });
  // The four-file book is recorded three times under one play call: directly, transcoded, and
  // directly again for M1.progress. Its first segment is recorded twice, before and after it was
  // cut, and its bookmark's delete twice, present and gone. The server replays M1.play's direct
  // play, the cut segment and the delete that finds the bookmark; the transcode's plan is
  // exercised in server/src/play.test.ts. M1.progress's sync answers for each session it plans.
  // Its files are all one 5 s stand-in tone, so all that is told of the book is timed by that tone.
  const notReplayed = new Set([
    'hls-play',
    'hls-segment-pending',
    'progress-play',
    'progress-sync',
    'bookmark-delete-missing',
    // A throwaway Audiobookshelf's subscribe calls, which answer for another library.
    ...ABS_PODCAST_CALLS,
    // The same throwaway's Podcasts library, as the stubbing job reads it.
    ...ABS_STUBS_CALLS,
  ]);
  const absRecorded = recordingsOf('audiobookshelf');
  const replayed = absRecorded.filter((r) => !notReplayed.has(r.call));
  const sync = call(absRecorded, 'progress-sync');
  const person = (r: Recording) => (options.nothingPlayed ? asNothingPlayed(r) : r);
  const multiPlay = call(replayed, 'multi-play');
  const multiFileId = multiPlay.request.path.split('/')[3] ?? '';
  const standIns = standInsBeside(ADAPTERS)!;
  const toneSeconds = mp3Seconds(standIns(call(replayed, 'multi-file-1'), 'multi-file.mp3'));
  const tones = tonesOf(multiPlay, toneSeconds, options.wholeBook === true);
  const lengths = tones.map((n) => n * toneSeconds);
  const abs = [
    ...replayed.map((r) => timedByStandIns(r, multiFileId, lengths)),
    ...['item-play', 'multi-play'].map((name) => syncFor(call(replayed, name), sync)),
  ].map(person);
  const jellyfin = recordingsOf('jellyfin').map(person);
  const absFetch = replayFetch(abs, {
    readBytes: (recording, name) => {
      const bytes = standIns(recording, name);
      const file = FILE_CALL.exec(recording.call)?.[1];
      if (file === undefined) return bytes;
      return Buffer.concat(Array<Uint8Array>(tones[Number(file) - 1]!).fill(bytes));
    },
  });
  const jellyfinFetch = replayFetch(jellyfin, { readBytes: standInsBeside(ADAPTERS) });
  mkdirSync(config.dataDir, { recursive: true });
  const database = join(config.dataDir, 'auralis.sqlite');
  await indexRecordedPages(database, {
    abs: { recordings: abs, fetch: absFetch },
    jellyfin: { recordings: jellyfin, fetch: jellyfinFetch },
  });
  const albumId = call(jellyfin, 'jf-album').request.path.split('/')[2] ?? '';
  if (options.keptAlbum === true) keepEveryTrack(database, { source: 'jellyfin', id: albumId });
  const deepInertia = fileURLToPath(
    new URL('../../web/public/art/deep-inertia.jpg', import.meta.url),
  );
  const [playedShow = ''] = call(abs, 'episode-play')
    .request.path.split('/')
    .filter((_, i) => i === 3);
  const shows =
    options.shows === true
      ? standInShows(recordingsOf('itunes'), {
          art: deepInertia,
          arrives: otherShow(database, playedShow),
        })
      : null;
  const server = await assembleServer(config, {
    fetch: byOrigin({
      [SIGN_ON_ISSUER]: signOn.fetch,
      [ABS_ORIGIN]: absFetch,
      [JELLYFIN_ORIGIN]: jellyfinFetch,
    }),
    logger: options.logger,
    steps: [
      ...standInMedia({ source: 'abs', id: multiFileId }),
      ...(shows === null ? [] : [shows.steps]),
    ],
    ...(shows === null ? {} : { showCatalogue: shows.catalogue }),
    bookCatalogue: standInBooks(
      options.bookSource ?? 'answers',
      recordingsOf('audible'),
      ADAPTERS,
      heldTitles(database),
    ),
    albumCatalogue: standInAlbums(recordingsOf('musicbrainz'), deepInertia),
    ...(options.music === undefined
      ? {}
      : {
          music: standInMusic(options.music, {
            adapters: ADAPTERS,
            art: deepInertia,
            dataDir: config.dataDir,
          }),
        }),
    ...(options.spotify === true
      ? { spotifyImport: standInSpotify({ adapters: ADAPTERS, art: deepInertia }) }
      : {}),
  });

  const userinfo = jsonOf<{ preferred_username: string; groups: string[] }>(
    call(recordingsOf('oidc'), 'userinfo'),
  );
  const itemId = call(abs, 'item-play').request.path.split('/')[3] ?? '';
  const trackId = call(jellyfin, 'jf-track').request.path.split('/')[2] ?? '';
  const [showId = '', episodeId = ''] = call(abs, 'episode-play')
    .request.path.split('/')
    .filter((_, i) => i === 3 || i === 5);
  const signOnHttp = signOnListener(signOn.authorize, signOnOrigin);

  return {
    app: server.app,
    origin,
    signOn: { origin: signOnOrigin, authorize: signOn.authorize },
    user: { username: userinfo.preferred_username, groups: userinfo.groups },
    playable: { source: 'abs', id: itemId },
    multiFile: { source: 'abs', id: multiFileId },
    music: { source: 'jellyfin', id: trackId },
    show: { source: 'abs', id: showId },
    episode: { source: 'abs', id: episodeId },
    album: { source: 'jellyfin', id: albumId },
    database,
    async listen() {
      await new Promise<void>((resolve, reject) => {
        signOnHttp.once('error', reject).listen(signOnPort, LISTEN_HOST, resolve);
      });
      await server.app.listen({ port, host: LISTEN_HOST });
    },
    async close() {
      await new Promise<void>((resolve) => {
        if (!signOnHttp.listening) resolve();
        else signOnHttp.close(() => resolve());
      });
      await server.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
