/**
 * Playing an item, as the signed-in person. A Jellyfin track or album plans and streams as
 * `playback/jellyfin.ts` says. For an Audiobookshelf item, `POST /api/play` opens an
 * Audiobookshelf session offering the types the clients play (a podcast episode's on its show, as
 * the library index names it), and ABS chooses:
 * - direct play: one track per file at `/api/media/{ref}/tracks/{n}`, chapters at their absolute
 *   positions across files;
 * - a transcode: one HLS track at `/api/media/{ref}/hls/{playId}/output.m3u8`, the transcode
 *   living in the session.
 * Anything else ABS answers, such as a file in a type the clients do not play, is refused 422.
 * Every plan names the session it holds open as its progress target. `POST /api/progress` reports
 * to it: to ABS, a sync with the wall-clock time listened, as the person, never retried, since a
 * repeat counts the listening twice; to Jellyfin, as `listening/jellyfinReports.ts` says, through the device's
 * line, never waiting for Jellyfin's answer. `POST /api/play/{playId}/close`
 * closes it, with a last report when given; so does planning again on the same device, or its
 * idle time running out. Each play also keeps the device's listening session (`queues/sessions.ts`):
 * the item becomes current, the plan names what plays after it, and progress keeps where the
 * device is, moving the session on through an album's tracks or a book's chapters. A track the
 * session plays on through its album from (a Next or Back inside an album) plans as the rest of
 * that album, so it stays gapless. When the
 * session plays something else after the track or chapter the plan is on (an item put next), the
 * progress answer says where the plan must stop (`endAt`). Every plan names what it plays (`meta`),
 * as the upstream's own answer names it, with art where this server serves it.
 * The media routes pass a checked `Range` through with the person's own token and send the bytes
 * on as they come, never transcoded or buffered whole. An indexed item the person's own account
 * does not reach goes through Auralis's own account instead (`upstream/reach.ts`): a household
 * play. It reports to no upstream. An Audiobookshelf one keeps its position in `held_progress`,
 * where its next plan starts; a Jellyfin one, like any music, keeps none. Only the playlist is read whole, parsed,
 * and passed on with bare segment names that resolve under the same route. A streamed song needs
 * no upstream account: it plays for anyone signed in, only if search or radio has named it, reports
 * nowhere, claims nothing, and every byte comes through `music/`'s cache. Its plan never waits for
 * autoplay's pick, which no client reads: the server preloads the pick once it is worked out. A
 * song kept into the library plays as the Jellyfin track it was kept as, with or without
 * streaming: the session goes on holding the song's own ref, so a queue or history row from before
 * the keep plays and moves on as ever. A song played far enough through is kept by itself
 * (`requests/songs/autoKeep.ts`), from its play's reports and close. A channel's episode paused or closed is also
 * told to the person's YouTube account, once connected, in the background (`listening/youtubeSync.ts`). An episode a
 * radio named plays from its show's feed for anyone signed in, through this server's own ranges
 * (`adapters/feed/audio.ts`); where they are in it is held here, and no upstream hears of it.
 */
import { randomUUID } from 'node:crypto';
import {
  HLS_MIME,
  mediaHls,
  mediaRefKey,
  mediaTrack,
  parseMediaRefKey,
  closePlay,
  play,
  reportProgress,
  tellPlays,
  type MediaRef,
  type PlaybackChapter,
  type PlaybackMeta,
  type PlaybackPlan,
  type PlaybackTrack,
  type ProgressReport,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  type AbsClient,
  contentUrlParts,
  hlsSessionOf,
} from '../adapters/audiobookshelf/client.js';
import {
  type playSessionSchema,
  type ShowSummary,
  SUPPORTED_MIME_TYPES,
} from '../adapters/audiobookshelf/schemas.js';
import { AdapterError } from '../adapters/http/fetch.js';
import type { JellyfinClient } from '../adapters/jellyfin/client.js';
import type { UpstreamFile } from '../adapters/stream.js';
import { cutTo, shownChapters } from '../chapters/kept.js';
import { emptyCounts, indexedRow } from '../libraryIndex/store.js';
import { type PlayCounts, songPlay } from '../listening/playCounts.js';
import { Reads } from '../runs/follow.js';
import { placeOf } from '../listening/place.js';
import type { Positions } from '../listening/positions.js';
import type { Sessions } from '../queues/sessions.js';
import { Refusal, serve, serveStream, type StreamAnswer } from '../route.js';
import type { Db } from '../store/connection.js';
import { keepLate } from '../store/lateListens.js';
import { dropHeld, heldOf, heldTaken, keepHeld, oweHeld } from '../store/heldProgress.js';
import type { Upstreams } from '../upstream/links.js';
import { type Reach, type Stand } from '../upstream/reach.js';
import { feedCard, heldIn, holderOf, metaOf, rowCard, streamedCard } from '../library/cards.js';
import { signedIn } from './auth.js';
import { type JellyfinPlan, planJellyfin, planRun } from '../playback/jellyfin.js';
import { type OpenPlays, type UpstreamReport } from '../listening/openPlays.js';
import {
  MOST_SONG_SECONDS,
  type Music,
  StreamingUnavailable,
  TrackRefused,
} from '../streaming/index.js';
import { ExtractorFailure } from '../adapters/ytdlp/extractor.js';
import { RangeRefused, StreamFailure } from '../streaming/streamCache.js';
import { keptTrack } from '../library/keptSongs.js';
import type { FeedAudio } from '../adapters/feed/audio.js';
import { feedEpisode, isFeedEpisode, rememberFeedEpisode } from '../store/feedEpisodes.js';
import { tellsPlays } from '../store/devices.js';
import { keepToldPlays } from '../store/importedPlays.js';
import { speedOf } from '../library/speeds.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { type Channels, YoutubeResting } from '../youtube/channels.js';
import { awaitedVideo, renamedRef, DIRECT_IDLE_MS, showAwaited } from '../libraryIndex/awaited.js';
import {
  type AwaitedEpisode,
  awaitedEpisode,
  awaitedEpisodeMeasured,
} from '../store/awaitedEpisodes.js';
import { channelOfItem } from '../libraryIndex/youtube.js';
import { videoOfAudio } from '../libraryIndex/channelFeed.js';
import { isStub } from '../youtube/stub.js';
import type { YoutubeSync } from '../listening/youtubeSync.js';
import { type z } from 'zod';
import type { Caller, HeldPlan, PlanEntry } from '../listening/types.js';
import { jellyfinReports } from '../listening/jellyfinReports.js';
import { refusalFor } from '../upstream/access.js';

const CLIENT_VERSION = '0.0.0';

/**
 * ABS answers 404 for a segment its transcode has not cut yet (recorded), and players give up
 * on a 404. The proxy asks again, this many times this far apart, before passing the 404 on,
 * and stops as soon as the client has gone.
 */
const SEGMENT_WAIT = { tries: 20, everyMs: 500 };

/** Waits `ms`, or less if `signal` aborts first. */
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });

type AbsSession = z.infer<typeof playSessionSchema>;

/**
 * What an Audiobookshelf play is, as its session names it: a book by its title and author, an
 * episode (of `show`) by its own title and its show's; with the book's or the show's art, where
 * this server serves it.
 */
function absMeta(db: Db, session: AbsSession, ref: MediaRef, show: string | null): PlaybackMeta {
  const named = session.mediaMetadata?.title ?? null;
  const row = indexedRow(db, ref.source, ref.id);
  const card = {
    ...(row === undefined ? { art: null, parent: null } : rowCard(row, holderOf(db, row))),
    kind: show === null ? ('book' as const) : ('episode' as const),
    title: session.displayTitle ?? named ?? '',
    sub: show === null ? (session.displayAuthor ?? null) : named,
  };
  return metaOf(card, 'spoken');
}

/**
 * How to play what ABS answered, reporting to its session, or null when the clients cannot play
 * it: neither direct play of files in types they play, nor one transcode. `chaptersOf` gives the
 * chapters of a play of that length.
 */
function planFor(
  session: AbsSession,
  ref: string,
  meta: PlaybackMeta,
  startAt: number,
  chaptersOf: (length: number) => PlaybackChapter[],
): PlaybackPlan | null {
  const [first, ...rest] = session.audioTracks;
  const hls = first === undefined || rest.length > 0 ? null : hlsSessionOf(first.contentUrl);
  if (hls !== null && first?.duration !== undefined) {
    return {
      meta,
      tracks: [
        {
          url: `/api/media/${ref}/hls/${hls}/output.m3u8`,
          mime: HLS_MIME,
          duration: first.duration,
          offset: 0,
        },
      ],
      chapters: chaptersOf(first.duration),
      startAt,
      progressTarget: { playId: hls },
    };
  }
  const tracks: PlaybackTrack[] = [];
  for (const [n, track] of session.audioTracks.entries()) {
    if (
      contentUrlParts(track.contentUrl) === null ||
      track.mimeType === undefined ||
      !(SUPPORTED_MIME_TYPES as readonly string[]).includes(track.mimeType) ||
      track.duration === undefined
    ) {
      return null;
    }
    tracks.push({
      url: `/api/media/${ref}/tracks/${n}`,
      mime: track.mimeType,
      duration: track.duration,
      offset: track.startOffset ?? 0,
    });
  }
  if (tracks.length === 0) return null;
  const last = tracks[tracks.length - 1]!;
  const length = last.offset + last.duration;
  return {
    meta,
    tracks,
    chapters: chaptersOf(length),
    startAt,
    progressTarget: { playId: session.id },
  };
}

/** An upstream answer as this route's: its status, its headers with values, and its body. */
function passOn(opened: UpstreamFile, contentType?: string): StreamAnswer {
  const headers = Object.fromEntries(
    Object.entries(opened.headers).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  if (contentType !== undefined) headers['content-type'] = contentType;
  return { status: opened.status, headers, body: opened.body };
}

/** Why a streamed song cannot play, as this server's answer. */
export function songRefusal(error: unknown): never {
  if (error instanceof StreamingUnavailable) throw new Refusal('streaming_unavailable');
  if (error instanceof TrackRefused) throw new Refusal(error.error);
  if (error instanceof RangeRefused) {
    const headers: Record<string, string> =
      error.size === undefined ? {} : { 'content-range': `bytes */${error.size}` };
    throw new Refusal('range_not_satisfiable', headers);
  }
  throw error;
}

/** Why a YouTube channel's episode cannot play, as this server's answer. */
function youtubeRefusal(error: unknown): never {
  if (error instanceof YoutubeResting) {
    const seconds = Math.max(1, Math.ceil((error.until - Date.now()) / 1000));
    throw new Refusal('youtube_resting', { 'retry-after': String(seconds) });
  }
  if (error instanceof ExtractorFailure && error.reason !== 'unavailable') {
    throw new Refusal('youtube_gone');
  }
  if (error instanceof ExtractorFailure || error instanceof StreamFailure) {
    throw new Refusal('upstream_failed');
  }
  return songRefusal(error);
}

/** `body` as it is, telling `first` when its first bytes are read. */
function onFirstBytes(
  body: ReadableStream<Uint8Array>,
  first: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let told = false;
  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        const { done, value } = await reader.read();
        if (done) return controller.close();
        if (!told) {
          told = true;
          first();
        }
        controller.enqueue(value);
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );
}

export function playRoutes(
  app: FastifyInstance,
  options: {
    db: Db;
    /** Who acts for each person, and what their own accounts say of them. */
    reach: Reach;
    /** This device's listening session, which every play and progress report keeps. */
    sessions: Sessions;
    /** The playback sessions held open, shared with the listening sessions that close them. */
    open: OpenPlays;
    /** A transcode nothing has asked for in this long is closed. */
    transcodeIdleMs: number;
    /** Songs from outside the library. Null or absent, a streamed ref is not linked. */
    music?: Music | null;
    /** Counts what is played, here and by a device on its own. */
    playCounts: PlayCounts;
    /** What devices told of where they were, which may still be on its way upstream. */
    positions: Positions;
    /** YouTube's channels, and the media folder their episodes' files are seen in. */
    youtube?: { channels: Channels; mediaDir: string | null } | null;
    /** Reads the audio of episodes that play from their feed; null or absent, none does. */
    feedAudio?: FeedAudio | null;
    /** Tells the person's YouTube account where they are in a channel's episode. */
    youtubeSync?: Pick<YoutubeSync, 'send'> | null;
    now?: () => number;
  },
): void {
  const { db, reach, sessions, playCounts, positions } = options;
  const music = options.music ?? null;
  const { open, transcodeIdleMs } = options;
  const now = options.now ?? Date.now;

  /**
   * Who acts for the caller on `ref`, after closing any play gone idle: their own account where it
   * reaches, Auralis's on an indexed item it does not. Their own stands where the index holds no
   * such item, or their own check fails (logged): their upstream then says what it says.
   */
  const personFor = async <S extends keyof Upstreams>(
    request: FastifyRequest,
    source: S,
    ref: MediaRef,
  ): Promise<{
    client: NonNullable<Upstreams[S]>;
    household: boolean;
    userId: string;
    deviceId: string;
  }> => {
    await open.sweep();
    const user = signedIn(request);
    const owner = { userId: user.id, deviceId: user.deviceId };
    const own = reach.own(user)[source];
    const row = indexedRow(db, ref.source, ref.id);
    const stayOwn = () => {
      if (own === null) throw new Refusal('not_linked');
      return { client: own as NonNullable<Upstreams[S]>, household: false, ...owner };
    };
    if (row === undefined || reach.household(source) === null) return stayOwn();
    try {
      const acting = await reach.pick(user, source, row);
      return acting === null ? stayOwn() : { ...acting, ...owner };
    } catch (err) {
      app.log.warn({ err }, 'could not check what the person’s own account reaches');
      return stayOwn();
    }
  };
  /** The show an Audiobookshelf id is an episode of, as the library index holds it; else null. */
  const showOf = (id: string): string | null => {
    const row = indexedRow(db, 'abs', id);
    return row?.kind === 'episode' ? row.parentId : null;
  };
  const absFor = async (request: FastifyRequest, ref: MediaRef) => {
    const { client, ...owner } = await personFor(request, 'abs', ref);
    return { abs: client, ...owner };
  };

  /**
   * The YouTube video an episode plays from, because its file is still a stub; null when it plays
   * from Audiobookshelf, as every other episode does.
   */
  const videoOf = (
    episode: ShowSummary['media']['episodes'][number] | undefined,
  ): string | null => {
    if (!options.youtube || episode === undefined) return null;
    // Audiobookshelf holds no address for an episode it found as a file; the index has its feed's.
    const address = episode.enclosure?.url || indexedRow(db, 'abs', episode.id)?.ids.enclosure_url;
    const video = videoOfAudio(address ?? '')?.videoId ?? null;
    if (video === null) return null;
    return isStub(options.youtube.mediaDir, episode.audioFile?.metadata?.path) ? video : null;
  };
  const episodeOf = async (abs: AbsClient, show: string, id: string) => {
    const summary = await abs.getItemSummary(show).catch(refusalFor);
    return summary.mediaType === 'podcast'
      ? summary.media.episodes.find((e) => e.id === id)
      : undefined;
  };
  const audioOf = (video: string, range?: string, signal?: AbortSignal) =>
    options.youtube!.channels.audio(video, range, signal).catch(youtubeRefusal);

  /**
   * Where a play's plan starts, in seconds, when the session does not say, their account having them at `own`:
   * a finished item starts over. Null when nothing says.
   */
  const startOf = (caller: Caller, ref: MediaRef, own: Stand | null = null): number | null => {
    const place = placeOf(new Reads(db, caller.id), ref, { own });
    return place && (place.finished ? 0 : place.ms / 1000);
  };

  /**
   * The plan as this device's session has it: how fast, what plays after it, and where to start when the
   * session's position in the item is newer than the upstream's. A session that cannot be kept
   * (logged) leaves the plan as the upstream planned it.
   */
  const inSession = async (
    caller: Caller,
    planned: PlaybackPlan,
    ref: MediaRef,
    heldBefore: string | null,
    entries: readonly PlanEntry[],
    own: Stand | null = null,
  ): Promise<PlaybackPlan> => {
    const speed = speedOf(db, caller.id, ref);
    const plan = speed === undefined ? planned : { ...planned, speed };
    const preload = (next: MediaRef | undefined) => {
      if (next?.source === 'ytmusic') music?.preload(caller.deviceId, next.id);
    };
    try {
      const { next, position, later } = await sessions.played(
        caller,
        plan.progressTarget.playId,
        ref,
        heldBefore,
        entries,
        { startAt: plan.startAt, own },
      );
      const last = plan.tracks[plan.tracks.length - 1]!;
      const length = last.offset + last.duration;
      preload(next);
      void later?.then(preload);
      return {
        ...plan,
        ...(position === null ? {} : { startAt: Math.min(position.ms / 1000, length) }),
        ...(next === undefined ? {} : { next }),
      };
    } catch (err) {
      app.log.warn({ err }, 'the listening session could not keep this play');
      return plan;
    }
  };

  /**
   * How to play a Jellyfin ref: a track the session plays on through its album from, as that
   * part of the album's own plan; anything else, or a run the album's tracks do not hold, alone.
   * A session that cannot be read (logged) plans the ref alone.
   */
  const jellyfinPlan = async (
    client: JellyfinClient,
    caller: Caller,
    ref: MediaRef,
  ): Promise<JellyfinPlan> => {
    const held = (album: MediaRef) => heldIn(db, album);
    let run: { album: string | null; refs: MediaRef[] } = { album: null, refs: [ref] };
    try {
      run = sessions.albumRun(caller, ref);
    } catch (err) {
      app.log.warn({ err }, 'the listening session could not say what plays after this track');
    }
    if (run.album !== null) {
      const album = await client.getPlayable(run.album).catch(refusalFor);
      const whole = await planJellyfin(client, album, held).catch(refusalFor);
      const part = planRun(
        whole,
        run.refs.map((r) => r.id),
      );
      if (part !== null) return part;
    }
    const item = await client.getPlayable(ref.id).catch(refusalFor);
    return planJellyfin(client, item, held).catch(refusalFor);
  };

  /** Keeps where the device is in a play's plan on its session; a failure is only logged. */
  const keepPosition = (
    caller: Caller,
    held: HeldPlan | null,
    { position, listened, sought }: Pick<ProgressReport, 'position' | 'listened' | 'sought'>,
  ) => {
    if (held === null) return;
    try {
      sessions.progress(caller, held, position, listened, sought);
    } catch (err) {
      app.log.warn({ err }, 'the listening session could not keep a position');
    }
  };

  /**
   * Where the session says a play must stop, given where its taken report says it is; a failure
   * is only logged, and says nothing.
   */
  const stopAt = (
    caller: Caller,
    held: HeldPlan | null,
    position: number | undefined,
  ): number | undefined => {
    if (held === null) return undefined;
    try {
      return sessions.endAt(caller, held, position);
    } catch (err) {
      app.log.warn({ err }, 'the listening session could not say where the play ends');
      return undefined;
    }
  };

  /**
   * A streamed song's plan, from its own row and how its file is typed. It never waits for
   * autoplay: what plays after it is preloaded once the run is over. How it resolved and how long
   * it took is logged, without the song.
   */
  const playSong = async (
    songs: Music,
    caller: Caller,
    ref: MediaRef,
    heldBefore: string | null,
  ): Promise<PlaybackPlan> => {
    const started = performance.now();
    const song = streamedTrack(db, ref.id);
    if (song === undefined) throw new Refusal('not_found');
    if (song.duration > MOST_SONG_SECONDS) throw new Refusal('unsupported_format');
    const { mime, tier } = await songs.plan(ref.id).catch(songRefusal);
    const resolveMs = Math.round(performance.now() - started);
    const key = mediaRefKey(ref);
    const playId = randomUUID().replace(/-/g, '');
    const entries: PlanEntry[] = [{ entry: { ref }, start: 0 }];
    const owner = { userId: caller.id, deviceId: caller.deviceId };
    const before = sessions.carriedOn(caller, ref);
    const keeps = playCounts.keeping(caller.id, ref.id, song.duration, before ?? 0);
    const hearing = playCounts.hearing(caller, entries, song.duration, before !== null);
    const heard = (report: UpstreamReport) => {
      keeps(report);
      hearing.report(report);
    };
    await open.planOn(owner, async () => {
      await open.closeDevice(owner.userId, owner.deviceId);
      await open.open({
        playId,
        ...owner,
        ref: key,
        entries,
        duration: song.duration,
        idleMs: DIRECT_IDLE_MS,
        report: async (report) => heard(report),
        close: async (report) => {
          if (report !== undefined) heard(report);
          hearing.end();
        },
      });
    });
    const plan: PlaybackPlan = {
      meta: metaOf({ ...streamedCard(song), sub: song.artists.join(', ') }, 'music'),
      tracks: [{ url: `/api/media/${key}/tracks/0`, mime, duration: song.duration, offset: 0 }],
      chapters: [],
      startAt: 0,
      progressTarget: { playId },
    };
    const planned = await inSession(caller, plan, ref, heldBefore, entries);
    const totalMs = Math.round(performance.now() - started);
    app.log.info({ tier, resolveMs, totalMs }, 'a song was planned');
    return planned;
  };

  /**
   * An episode Audiobookshelf does not have yet, played from YouTube. Where the person is in it is
   * held here, and their own account is told once it has the episode.
   */
  const playAwaited = async (
    request: FastifyRequest,
    ref: MediaRef,
    video: string,
    heldBefore: string | null,
  ): Promise<PlaybackPlan> => {
    const row = indexedRow(db, ref.source, ref.id);
    if (row === undefined || row.parentId === null || row.duration === null) {
      throw new Refusal('not_found');
    }
    const caller = signedIn(request);
    const { household, userId, deviceId } = await absFor(request, ref);
    if (!options.youtube) throw new Refusal('streaming_unavailable');
    // Asked before the play starts, so a refusal is said in words and never as silence.
    const { headers, body } = await audioOf(video, 'bytes=-1');
    await body.cancel();
    const { duration } = row;
    const show = holderOf(db, row);
    const playId = randomUUID().replace(/-/g, '');
    const entries: PlanEntry[] = [{ entry: { ref }, start: 0 }];
    const hold = ({ position, listened }: UpstreamReport, at = now()) => {
      const known = renamedRef(db, ref);
      keepHeld(db, userId, known, { position, duration }, at);
      if (!household) oweHeld(db, userId, known, listened, now());
    };
    await open.planOn({ userId, deviceId }, () =>
      open.open({
        playId,
        userId,
        deviceId,
        ref: mediaRefKey(ref),
        entries,
        duration,
        idleMs: DIRECT_IDLE_MS,
        report: async (report) => {
          hold(report);
          if (report.paused) options.youtubeSync?.send(userId, ref, report.position, duration);
        },
        close: async (report, last) => {
          if (report === undefined) return;
          hold(report, last?.at);
          options.youtubeSync?.send(userId, ref, report.position, duration);
        },
      }),
    );
    playCounts.claim(caller.id, ref, now());
    const plan: PlaybackPlan = {
      meta: {
        ...metaOf({ ...rowCard(row, show), sub: show?.title ?? null }, 'spoken'),
        youtube: true,
      },
      tracks: [
        {
          url: `/api/media/${mediaRefKey(ref)}/tracks/0`,
          mime: headers['content-type'] ?? 'audio/webm',
          duration,
          offset: 0,
        },
      ],
      chapters: [],
      startAt: startOf(caller, ref) ?? 0,
      progressTarget: { playId },
    };
    return inSession(caller, plan, ref, heldBefore, entries);
  };

  /**
   * An episode that plays from its show's feed. It is measured anew as it begins, since the
   * advertisements in it, and so its length, may be others than when it was picked.
   */
  const playFromFeed = async (
    caller: Caller,
    ref: MediaRef,
    heldBefore: string | null,
  ): Promise<PlaybackPlan> => {
    const known = feedEpisode(db, ref);
    if (known === undefined) throw new Refusal('not_found');
    if (!options.feedAudio) throw new Refusal('streaming_unavailable');
    const measured = await options.feedAudio.measured(known).catch(refusalFor);
    if (measured === null) throw new Refusal('unsupported_format');
    const { mime, duration } = measured;
    rememberFeedEpisode(db, { ...known, mime, duration }, now());
    const owner = { userId: caller.id, deviceId: caller.deviceId };
    const playId = randomUUID().replace(/-/g, '');
    const entries: PlanEntry[] = [{ entry: { ref }, start: 0 }];
    const hold = ({ position }: UpstreamReport, at = now()) =>
      keepHeld(db, caller.id, ref, { position, duration }, at);
    await open.sweep();
    await open.planOn(owner, () =>
      open.open({
        playId,
        ...owner,
        ref: mediaRefKey(ref),
        entries,
        duration,
        idleMs: DIRECT_IDLE_MS,
        report: async (report) => hold(report),
        close: async (report, last) => {
          if (report !== undefined) hold(report, last?.at);
        },
      }),
    );
    const plan: PlaybackPlan = {
      meta: metaOf(feedCard(known), 'spoken'),
      tracks: [{ url: `/api/media/${mediaRefKey(ref)}/tracks/0`, mime, duration, offset: 0 }],
      chapters: [],
      startAt: Math.min(startOf(caller, ref) ?? 0, duration),
      progressTarget: { playId },
    };
    return inSession(caller, plan, ref, heldBefore, entries);
  };

  /**
   * An episode of a podcast Audiobookshelf has no file of yet, played from its show's feed and measured as it
   * begins. Where the person is in it is held here, and their own account is told once it has the episode.
   */
  const playAwaitedEpisode = async (
    request: FastifyRequest,
    ref: MediaRef,
    known: AwaitedEpisode,
    heldBefore: string | null,
  ): Promise<PlaybackPlan> => {
    const row = indexedRow(db, ref.source, ref.id);
    if (row === undefined) throw new Refusal('not_found');
    const caller = signedIn(request);
    const { household, userId, deviceId } = await absFor(request, ref);
    if (!options.feedAudio) throw new Refusal('streaming_unavailable');
    const measured = await options.feedAudio.measured(known).catch(refusalFor);
    if (measured === null) throw new Refusal('unsupported_format');
    const { mime, duration } = measured;
    awaitedEpisodeMeasured(db, ref.id, measured);
    if (row.duration === null || Math.abs(row.duration - duration) > 1) {
      showAwaited(db, known.showId, now(), emptyCounts());
    }
    const show = holderOf(db, row);
    const playId = randomUUID().replace(/-/g, '');
    const entries: PlanEntry[] = [{ entry: { ref }, start: 0 }];
    const hold = ({ position, listened }: UpstreamReport, at = now()) => {
      const named = renamedRef(db, ref);
      keepHeld(db, userId, named, { position, duration }, at);
      if (!household) oweHeld(db, userId, named, listened, now());
    };
    await open.planOn({ userId, deviceId }, () =>
      open.open({
        playId,
        userId,
        deviceId,
        ref: mediaRefKey(ref),
        entries,
        duration,
        idleMs: DIRECT_IDLE_MS,
        report: async (report) => hold(report),
        close: async (report, last) => {
          if (report !== undefined) hold(report, last?.at);
        },
      }),
    );
    playCounts.claim(caller.id, ref, now());
    const plan: PlaybackPlan = {
      meta: metaOf({ ...rowCard(row, show), sub: show?.title ?? null }, 'spoken'),
      tracks: [{ url: `/api/media/${mediaRefKey(ref)}/tracks/0`, mime, duration, offset: 0 }],
      chapters: [],
      startAt: Math.min(startOf(caller, ref) ?? 0, duration),
      progressTarget: { playId },
    };
    return inSession(caller, plan, ref, heldBefore, entries);
  };

  serve(app, play, async (request, _reply, body) => {
    const caller = signedIn(request);
    const heldBefore = open.heldBy({ userId: caller.id, deviceId: caller.deviceId });
    const kept = body.ref.source === 'ytmusic' ? keptTrack(db, body.ref.id) : null;
    if (body.ref.source === 'ytmusic' && kept === null) {
      if (music === null) throw new Refusal('not_linked');
      return playSong(music, caller, body.ref, heldBefore);
    }
    const asked = kept ?? body.ref;
    const ref = mediaRefKey(asked);
    if (asked.source === 'jellyfin') {
      if (parseMediaRefKey(ref) === null) throw new Refusal('bad_request');
      const { client, household, userId, deviceId } = await personFor(request, 'jellyfin', asked);
      const { plan, played } = await jellyfinPlan(client, caller, asked);
      // Jellyfin's own play session ids are 32 hex digits (recorded).
      const playId = randomUUID().replace(/-/g, '');
      // A household play tells Jellyfin nothing: no one's account hears of it.
      const reports = household
        ? { start: () => undefined, report: () => undefined, close: () => undefined }
        : jellyfinReports(client, played, playId, playCounts.line(userId, deviceId));
      // A kept song's track is queued as the song it was asked as.
      const entries = played.map((t): PlanEntry => ({
        entry: { ref: kept?.id === t.id ? body.ref : { source: 'jellyfin', id: t.id } },
        start: t.offset,
      }));
      const last = plan.tracks[plan.tracks.length - 1]!;
      const counted = sessions.carriedOn(caller, body.ref) !== null;
      const duration = last.offset + last.duration;
      const hearing = playCounts.hearing(caller, entries, duration, counted);
      await open.planOn({ userId, deviceId }, async () => {
        // The device's track before stops before Jellyfin hears this one started.
        await open.closeDevice(userId, deviceId);
        // Jellyfin counts a play at its start, so one counted as commands told of it has none.
        if (!counted) reports.start();
        await open.open({
          playId,
          userId,
          deviceId,
          ref,
          entries,
          duration,
          idleMs: DIRECT_IDLE_MS,
          report: async (report) => {
            reports.report(report);
            hearing.report(report);
          },
          close: async (report) => {
            reports.close(report);
            if (report !== undefined) hearing.report(report);
            hearing.end();
          },
        });
      });
      playCounts.claim(caller.id, asked, now());
      return inSession(
        caller,
        { ...plan, progressTarget: { playId } },
        body.ref,
        heldBefore,
        entries,
      );
    }
    await positions.settled(caller, body.ref);
    if (isFeedEpisode(body.ref)) return playFromFeed(caller, body.ref, heldBefore);
    const fed = awaitedEpisode(db, body.ref);
    if (fed !== undefined) return playAwaitedEpisode(request, body.ref, fed, heldBefore);
    const awaited = awaitedVideo(body.ref);
    if (awaited !== null) return playAwaited(request, body.ref, awaited, heldBefore);
    const { abs, household, userId, deviceId } = await absFor(request, body.ref);
    const show = showOf(body.ref.id);
    const device = { deviceId, clientVersion: CLIENT_VERSION };
    if (show !== null && channelOfItem(db, body.ref) !== null) {
      // Asked before the play starts, so a refusal is said in words and never as silence.
      const video = videoOf(await episodeOf(abs, show, body.ref.id));
      if (video !== null) await (await audioOf(video, 'bytes=-1')).body.cancel();
    }
    const session = await (
      show === null ? abs.play(body.ref.id, device) : abs.playEpisode(show, body.ref.id, device)
    ).catch(refusalFor);
    const there = await sessions.ownStand(caller, body.ref, 'now');
    // Auralis lets go of a place their account has a newer one than.
    if (
      !household &&
      (there?.takenAt ?? 0) > (heldOf(db, userId, body.ref)?.updatedAt ?? Infinity)
    ) {
      dropHeld(db, userId, body.ref, now());
    }
    // Auralis's own account says nothing of the person.
    const startAt =
      startOf(caller, body.ref, there) ?? (household ? 0 : (session.currentTime ?? 0));
    const meta = absMeta(db, session, body.ref, show);
    const own = session.chapters ?? [];
    // The show's page lists no chapters, so an episode's stay as its file names them.
    const plan = planFor(session, ref, meta, startAt, (length) =>
      show === null
        ? shownChapters(db, body.ref.id, { title: meta.title, duration: length, chapters: own })
        : cutTo(own, length),
    );
    if (plan === null) {
      // A failed close loses nothing.
      await abs.closeSession(session.id).catch(() => undefined);
      await open.planOn({ userId, deviceId }, () => open.closeDevice(userId, deviceId));
      throw new Refusal('unsupported_format');
    }
    const playId = plan.progressTarget.playId;
    // A book queues as its chapters; an episode, or a book without chapters, as itself.
    const entries: PlanEntry[] =
      show === null && plan.chapters.length > 0
        ? plan.chapters.map((c, chapter) => ({ entry: { ref: body.ref, chapter }, start: c.start }))
        : [{ entry: { ref: body.ref }, start: 0 }];
    const last = plan.tracks[plan.tracks.length - 1]!;
    const duration = session.duration ?? last.offset + last.duration;
    type Synced = ReturnType<typeof sync>;
    const sync = ({ position, listened }: UpstreamReport) => ({
      currentTime: position,
      timeListened: listened,
      duration,
    });
    const hold = ({ position }: UpstreamReport, at = now()) =>
      keepHeld(db, userId, body.ref, { position, duration }, at);
    const toYoutube = ({ position }: UpstreamReport) =>
      options.youtubeSync?.send(userId, body.ref, position, duration);
    /**
     * A report as Audiobookshelf is told it, with the listening it is owed; once taken, lets go of a place
     * held from no later than `reportedAt`, when its own was reached.
     */
    const owing = async (
      report: UpstreamReport,
      tell: (synced: Synced) => Promise<void>,
      reportedAt = now(),
    ) => {
      const seconds = heldOf(db, userId, body.ref)?.untold ?? 0;
      const at = now();
      // No other report takes it along meanwhile.
      if (seconds > 0) oweHeld(db, userId, body.ref, -seconds, at);
      try {
        await tell(sync({ ...report, listened: report.listened + seconds }));
      } catch (error) {
        if (seconds > 0) oweHeld(db, userId, body.ref, seconds, at);
        throw error;
      }
      heldTaken(db, userId, body.ref, reportedAt);
    };
    await open.planOn({ userId, deviceId }, () =>
      open.open({
        playId,
        userId,
        deviceId,
        ref,
        entries,
        duration,
        idleMs: plan.tracks[0]?.mime === HLS_MIME ? transcodeIdleMs : DIRECT_IDLE_MS,
        report: async (report) => {
          if (household) hold(report);
          else await owing(report, (synced) => abs.syncSession(playId, synced));
          if (report.paused) toYoutube(report);
        },
        close: async (report, last) => {
          if (household) {
            if (report !== undefined) {
              hold(report, last?.at);
              toYoutube(report);
            }
            return abs.closeSession(playId);
          }
          if (report === undefined || last === undefined) return abs.closeSession(playId);
          const { at, isTold } = last;
          await positions.closing({ id: userId }, abs, body.ref, at, async (isNewerThere) => {
            const names = !isTold && !isNewerThere;
            if (names) await owing(report, (synced) => abs.closeSession(playId, synced), at);
            else {
              // What it listened to since its last report is told by when it was.
              const { position, listened } = report;
              if (listened > 0) {
                const whose = { userId, deviceId };
                keepLate(db, whose, body.ref, { at, position, listened }, now());
              }
              await abs.closeSession(playId);
            }
            if (!isNewerThere) toYoutube(report);
            return names;
          });
        },
      }),
    );
    playCounts.claim(caller.id, body.ref, now());
    return inSession(caller, plan, body.ref, heldBefore, entries, there);
  });

  serve(app, reportProgress, async (request, _reply, body) => {
    await open.sweep();
    const caller = signedIn(request);
    const owner = { userId: caller.id, deviceId: caller.deviceId };
    const { playId, ...report } = body;
    const answer = await open.report(playId, owner, report).catch(refusalFor);
    if (answer === null) throw new Refusal('not_found');
    const held = open.planOf(playId, owner);
    if (answer.taken) keepPosition(caller, held, report);
    const endAt = stopAt(caller, held, answer.taken ? report.position : undefined);
    return endAt === undefined ? answer : { ...answer, endAt };
  });

  serve(app, closePlay, async (request, _reply, body, { params }) => {
    await open.sweep();
    const caller = signedIn(request);
    const owner = { userId: caller.id, deviceId: caller.deviceId };
    const held = open.planOf(params.playId, owner);
    const closed = await open.finish(params.playId, owner, body).catch(refusalFor);
    if (closed === null) throw new Refusal('not_found');
    if (body !== undefined && closed.taken) keepPosition(caller, held, body);
    return { ok: true };
  });

  serve(app, tellPlays, async (request, _reply, { plays }) => {
    const { id, deviceId } = signedIn(request);
    tellsPlays(db, deviceId);
    const known = plays.flatMap(({ ref, ...play }) => songPlay(db, ref, play) ?? []);
    keepToldPlays(db, id, known, now());
    return { ok: true };
  });

  serveStream(app, mediaTrack, async (request, { params, range, signal }) => {
    const ref = parseMediaRefKey(params.ref);
    if (ref === null) throw new Refusal('bad_request');
    if (ref.source === 'ytmusic') {
      const song = streamedTrack(db, ref.id);
      if (params.n !== '0' || music === null || song === undefined) {
        throw new Refusal('not_found');
      }
      if (song.duration > MOST_SONG_SECONDS) throw new Refusal('unsupported_format');
      const started = performance.now();
      const answer = await music.open(ref.id, range, signal).catch(songRefusal);
      return {
        ...answer,
        body: onFirstBytes(answer.body, () =>
          app.log.info(
            { firstByteMs: Math.round(performance.now() - started) },
            'a song’s first bytes went out',
          ),
        ),
      };
    }
    if (ref.source === 'jellyfin') {
      // A Jellyfin track is its own ref's only track. Jellyfin streams to anyone with the id, so
      // the person's own lookup decides whether they may have it.
      if (params.n !== '0') throw new Refusal('not_found');
      const { client } = await personFor(request, 'jellyfin', ref);
      const item = await client.getPlayable(ref.id).catch(refusalFor);
      if (item.Type !== 'Audio') throw new Refusal('not_found');
      return passOn(await client.openAudio(ref.id, range).catch(refusalFor));
    }
    if (isFeedEpisode(ref)) {
      const known = feedEpisode(db, ref);
      if (params.n !== '0' || known === undefined || !options.feedAudio) {
        throw new Refusal('not_found');
      }
      return options.feedAudio.open(known, range, signal).catch(refusalFor);
    }
    const fed = awaitedEpisode(db, ref);
    if (fed !== undefined) {
      const known = renamedRef(db, ref);
      const isGone = indexedRow(db, 'abs', known.id) === undefined;
      if (params.n !== '0' || !options.feedAudio || isGone) throw new Refusal('not_found');
      await absFor(request, known);
      return options.feedAudio.open(fed, range, signal).catch(refusalFor);
    }
    const awaited = awaitedVideo(ref);
    if (awaited !== null) {
      // Its player goes on with the same bytes after Audiobookshelf's own episode took its place.
      const known = renamedRef(db, ref);
      if (params.n !== '0' || !options.youtube || indexedRow(db, 'abs', known.id) === undefined) {
        throw new Refusal('not_found');
      }
      await absFor(request, known);
      return audioOf(awaited, range, signal);
    }
    const { abs } = await absFor(request, ref);
    const show = showOf(ref.id);
    if (show !== null) {
      // An episode is one file of its show, read as the index reads the show.
      if (params.n !== '0') throw new Refusal('not_found');
      const episode = await episodeOf(abs, show, ref.id);
      const video = videoOf(episode);
      if (video !== null) return audioOf(video, range, signal);
      const ino = episode?.audioFile?.ino;
      if (ino === undefined) throw new Refusal('not_found');
      return passOn(await abs.openFile({ itemId: show, ino }, range).catch(refusalFor));
    }
    const item = await abs.getItem(ref.id).catch(refusalFor);
    const track = item.media.tracks?.[Number(params.n)];
    const file = track === undefined ? null : contentUrlParts(track.contentUrl);
    if (file === null) throw new Refusal('not_found');
    return passOn(await abs.openFile(file, range).catch(refusalFor));
  });

  serveStream(app, mediaHls, async (request, { params, range, signal }) => {
    const ref = parseMediaRefKey(params.ref);
    if (ref === null) throw new Refusal('bad_request');
    const { abs, userId, deviceId } = await absFor(request, ref);
    // ABS's HLS route checks no owner: only the device that planned a transcode may reach it.
    if (open.touch(params.playId, { userId, deviceId, ref: params.ref }) === null) {
      throw new Refusal('not_found');
    }
    if (params.file === 'output.m3u8') {
      const playlist = await abs.getHlsPlaylist(params.playId).catch(refusalFor);
      const bytes = new TextEncoder().encode(playlist);
      return {
        status: 200,
        headers: { 'content-type': HLS_MIME, 'content-length': String(bytes.byteLength) },
        body: new Blob([bytes]).stream(),
      };
    }
    for (let tries = 1; ; tries += 1) {
      try {
        const opened = await abs.openHlsSegment(params.playId, params.file, range);
        // ABS labels an MPEG-TS segment `video/mp2t` by its extension; it holds only audio.
        return passOn(opened, params.file.endsWith('.ts') ? 'audio/mp2t' : undefined);
      } catch (error) {
        const notCutYet = error instanceof AdapterError && error.status === 404;
        if (!notCutYet || tries >= SEGMENT_WAIT.tries || signal.aborted) refusalFor(error);
        await wait(SEGMENT_WAIT.everyMs, signal);
        if (signal.aborted) refusalFor(error);
      }
    }
  });
}
