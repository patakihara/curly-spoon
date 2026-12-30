/**
 * YouTube channels as podcasts. A channel someone follows is read a few times a day, and each of its
 * new videos is made ready one at a time: its details asked, its audio resolved and its first bytes
 * fetched, so its feed names an exact length and Audiobookshelf's episode shows without the whole
 * file being downloaded. The rest is fetched when somebody plays it. Until Audiobookshelf has an episode
 * of it, a video shows and plays as one of Auralis's own (`libraryIndex/awaited.ts`), from the moment its channel is read.
 *
 * YouTube turns away a server that asks too much. So a turn of the job does one thing at most, and a
 * refusal rests everything here, for `FIRST_REST_MS` and twice as long after each refusal that follows,
 * up to `LONGEST_REST_MS`. While resting nothing is asked, whoever asks; `resting` says until when.
 * One audio address refused is no such refusal, since the same video often answers a moment later. A
 * second in a row, with no audio between them, rests audio alone, for `FIRST_AUDIO_REST_MS` and twice
 * as long after each that follows, up to `LONGEST_AUDIO_REST_MS`: channels are found and read meanwhile.
 * Audio that comes brings both rests back to the shortest: a page can answer while audio is refused.
 *
 * A ready video shows once the podcast stubs have listed it, which they do once an hour by themselves. So the job
 * tells them (`tell`) as soon as a followed channel has a first episode, then each time it has
 * `TELL_AT_TIMES` as many, and when no more can come for now: three times for a hundred videos. Each
 * time costs: for a minute or two nobody can start another podcast's episode that is not downloaded yet.
 */
import type { YoutubeClient } from '../adapters/youtube/client.js';
import { YoutubeBlocked } from '../adapters/youtube/client.js';
import type { YtChannel, YtUpload } from '../adapters/youtube/schemas.js';
import { ExtractorFailure } from '../adapters/ytdlp/extractor.js';
import type { Music } from '../streaming/index.js';
import { type StreamAnswer, StreamFailure } from '../streaming/streamCache.js';
import type { Db } from '../store/connection.js';
import {
  channelDue,
  channelOf,
  isEpisode,
  keepChannel,
  keepUploads,
  readAgainAt,
  readyVideos,
  videoFailed,
  videoWaits,
  videoLeftOut,
  videoReady,
  videoToReady,
} from '../store/youtube.js';
import { emptyCounts } from '../libraryIndex/store.js';
import { channelFeedUrl } from '../libraryIndex/channelFeed.js';
import { awaitedInUse, podcastAwaited } from '../libraryIndex/awaited.js';
import { channelFeed } from './feed.js';
import { type FollowedChannel, followedChannels } from '../libraryIndex/youtube.js';

/** How often a followed channel's uploads are read. */
export const READ_EVERY_MS = 6 * 3_600_000;
/** How often the job takes a turn, so a hundred videos take about 35 minutes. */
export const TURN_EVERY_MS = 20_000;
const REINDEX_EVERY_MS = 10 * 60_000;
/** How often a podcast is read again, and for how long, once the stubs were told of new episodes in it. */
const REINDEX_SOON_MS = 30_000;
const SOON_FOR_MS = 5 * 60_000;
const TELL_AT_TIMES = 10;
export const FIRST_REST_MS = 30 * 60_000;
export const LONGEST_REST_MS = 12 * 3_600_000;
export const FIRST_AUDIO_REST_MS = 60_000;
export const LONGEST_AUDIO_REST_MS = 30 * 60_000;

/** How long a channel looked at before following it is kept, and how many are. */
const LOOKED_KEPT_MS = 3_600_000;
const MOST_LOOKED = 100;

/** What the podcast stubs read of a file whose header names no MP3 length: up to 2 MiB. */
const READIED_BYTES = 2 * 1024 * 1024;
const MOST_TRIES = 4;
const FIRST_RETRY_MS = 3_600_000;
/** The longest a video YouTube refuses waits before it is asked for again. */
const LONGEST_REFUSED_MS = 7 * 86_400_000;

/** What says a video will never be an episode, and nothing of YouTube's mood. */
const NEVER = new Set([
  'gone',
  'live',
  'noLength',
  'regionBlocked',
  'membersOnly',
  'noAudio',
  'badId',
]);

/** YouTube turned this server away, and nothing is asked of it until `until`. */
export class YoutubeResting extends Error {
  constructor(readonly until: number) {
    super('YouTube is resting');
    this.name = 'YoutubeResting';
  }
}

/** There is no such channel, or no such episode in it. */
export class NoSuchVideo extends Error {}

/** A channel as it stands on YouTube, for someone who may follow it. */
export interface LookedAt {
  channel: YtChannel;
  /** Its newest videos, newest first. */
  uploads: YtUpload[];
}

export interface ChannelsDeps {
  db: Db;
  client: Pick<YoutubeClient, 'channel' | 'uploads' | 'video' | 'search' | 'named'>;
  music: Pick<Music, 'openEpisode' | 'holdsEpisode'>;
  /** Where Audiobookshelf reaches the feeds, with no trailing slash. */
  origin: string;
  /** Reads one podcast from Audiobookshelf into the library index now; absent, its hourly job does. */
  reindex?: (podcastId: string) => Promise<void>;
  /** Tells the podcast stubs that a feed lists new episodes; absent, they find them on their own time. */
  tell?: () => Promise<void>;
  now: () => number;
  log: {
    info: (details: Record<string, unknown>, message: string) => void;
    warn: (details: Record<string, unknown>, message: string) => void;
  };
}

const reasonOf = (error: unknown): string =>
  error instanceof ExtractorFailure || error instanceof StreamFailure
    ? error.reason
    : error instanceof Error
      ? error.name
      : 'unknown';

/** Whether a failure is YouTube turning the server away, not one video's own. */
const isRefusal = (error: unknown): boolean =>
  error instanceof YoutubeBlocked ||
  (error instanceof ExtractorFailure && error.reason === 'blocked');

const isAddressRefused = (error: unknown): boolean =>
  error instanceof StreamFailure && error.reason === 'refused';

export interface Rest {
  until: number;
  length: number;
}

/** The rest after `last`: the shortest, or twice as long up to the longest. */
export const restAfter = (last: Rest | null, first: number, longest: number, now: number): Rest => {
  const length = last === null ? first : Math.min(last.length * 2, longest);
  return { until: now + length, length };
};

export class Channels {
  /** The last rest, over or not; null once audio has come since. */
  private rest: Rest | null = null;

  /** The same for audio alone. */
  private audioRest: Rest | null = null;

  /** How often YouTube refused while each video still to be ready was asked for. */
  private readonly refusals = new Map<string, number>();

  private readonly looked = new Map<string, { at: number; found: LookedAt }>();

  /** Whether the last audio asked for was refused at its address. */
  private addressRefused = false;

  /** When each podcast was last read into the index from here. */
  private readonly reindexed = new Map<string, number>();

  /** Per followed channel, how many episodes the stubs were last told of, and when. */
  private told = new Map<string, { episodes: number; at: number }>();

  constructor(private readonly deps: ChannelsDeps) {}

  /** Until when nothing is asked of YouTube; null when it may be asked. */
  resting(): number | null {
    return this.rest !== null && this.rest.until > this.deps.now() ? this.rest.until : null;
  }

  /** The same for a video's audio, which rests alone when only its addresses are refused. */
  audioResting(): number | null {
    const audio = this.audioRest?.until ?? 0;
    const until = Math.max(audio > this.deps.now() ? audio : 0, this.resting() ?? 0);
    return until === 0 ? null : until;
  }

  feedUrl(channelId: string): string {
    return channelFeedUrl(this.deps.origin, channelId);
  }

  /** The channels YouTube finds for these words, or the one a pasted address names. */
  async search(q: string, pasted: boolean, signal: AbortSignal): Promise<YtChannel[]> {
    if (!pasted) return this.ask(() => this.deps.client.search(q, signal));
    const channel = await this.ask(() => this.deps.client.named(q, signal));
    return channel === null ? [] : [channel];
  }

  /** A channel and its newest videos, to look at before following it; null when there is none. */
  async look(channelId: string, signal?: AbortSignal): Promise<LookedAt | null> {
    const kept = this.looked.get(channelId);
    if (kept !== undefined && this.deps.now() - kept.at < LOOKED_KEPT_MS) return kept.found;
    const { client } = this.deps;
    const channel = await this.ask(() => client.channel(channelId, signal));
    if (channel === null) return null;
    const found = { channel, uploads: await this.ask(() => client.uploads(channelId, signal)) };
    this.looked.delete(channelId);
    this.looked.set(channelId, { at: this.deps.now(), found });
    const oldest = this.looked.keys().next().value;
    if (this.looked.size > MOST_LOOKED && oldest !== undefined) this.looked.delete(oldest);
    return found;
  }

  /**
   * Readies a channel to be subscribed to: its details and uploads read and its newest video made ready, so its
   * feed has an episode. Its feed's address, or null when there is no such channel, or it has no
   * video to play.
   */
  async open(channelId: string): Promise<string | null> {
    if (channelOf(this.deps.db, channelId) === null) {
      const channel = await this.ask(() => this.deps.client.channel(channelId));
      if (channel === null) return null;
      keepChannel(this.deps.db, channel);
    }
    if (readyVideos(this.deps.db, channelId).length === 0) {
      // Asked again after a rest, it reads the uploads again only when they are due, or it knows none.
      const due = channelDue(this.deps.db, [channelId], this.deps.now()) !== null;
      if (due || videoToReady(this.deps.db, [channelId], Number.MAX_SAFE_INTEGER) === null) {
        await this.read(channelId);
      }
      // One video that will not play says nothing of the next.
      for (let n = 0; n < 5 && readyVideos(this.deps.db, channelId).length === 0; n += 1) {
        if ((await this.readyOne([channelId])) === null) break;
      }
    }
    return readyVideos(this.deps.db, channelId).length === 0 ? null : this.feedUrl(channelId);
  }

  /** A kept channel's picture. */
  picture(channelId: string): string | null {
    return channelOf(this.deps.db, channelId)?.art ?? null;
  }

  /** One turn of the job: a channel read, or a video made ready, or nothing. */
  async turn(): Promise<void> {
    const podcasts = followedChannels(this.deps.db);
    await this.tellNew(podcasts);
    await this.reindexBehind(podcasts);
    if (this.resting() !== null) return;
    const followed = podcasts.map(({ channelId }) => channelId);
    try {
      const due = channelDue(this.deps.db, followed, this.deps.now());
      if (due !== null) await this.read(due);
      const channelId = due ?? (await this.readyOne(followed));
      const podcast = podcasts.find((one) => one.channelId === channelId);
      if (podcast !== undefined) {
        podcastAwaited(this.deps.db, podcast.podcastId, this.deps.now(), emptyCounts());
      }
    } catch (error) {
      if (!(error instanceof YoutubeResting)) throw error;
    }
  }

  /** Tells the stubs once for all channels that have enough new episodes to be worth a run. */
  private async tellNew(podcasts: readonly FollowedChannel[]): Promise<void> {
    const { db, now, tell, log } = this.deps;
    if (tell === undefined) return;
    const before = this.told;
    this.told = new Map();
    let worthIt = false;
    for (const { channelId, podcastId, indexed } of podcasts) {
      // After a restart, what the index holds is what the stubs have listed.
      const last = before.get(channelId) ?? { episodes: indexed, at: -Infinity };
      const episodes = readyVideos(db, channelId).length;
      const enough =
        episodes > last.episodes &&
        (episodes >= last.episodes * TELL_AT_TIMES ||
          this.resting() !== null ||
          videoToReady(db, [channelId], now()) === null);
      this.told.set(channelId, enough ? { episodes, at: now() } : last);
      if (!enough) continue;
      worthIt = true;
      this.reindexed.set(podcastId, now());
    }
    if (!worthIt) return;
    await tell().catch((error: unknown) =>
      log.warn({ reason: reasonOf(error) }, 'the podcast stubs could not be told of new episodes'),
    );
  }

  /**
   * Podcasts Audiobookshelf may have found new episodes of since the index was last written: those with
   * fewer episodes indexed than their feed lists, one podcast a turn, each at most every ten minutes, or
   * more often just after the stubs were told of it.
   */
  private async reindexBehind(podcasts: readonly FollowedChannel[]): Promise<void> {
    const { db, now, reindex } = this.deps;
    const every = (channelId: string) =>
      now() - (this.told.get(channelId)?.at ?? -Infinity) < SOON_FOR_MS
        ? REINDEX_SOON_MS
        : REINDEX_EVERY_MS;
    const podcast = podcasts.find(
      ({ channelId, podcastId, indexed }) =>
        now() - (this.reindexed.get(podcastId) ?? -Infinity) >= every(channelId) &&
        indexed < readyVideos(db, channelId).length,
    );
    if (reindex === undefined || podcast === undefined) return;
    this.reindexed.set(podcast.podcastId, now());
    await reindex(podcast.podcastId).catch((error: unknown) =>
      this.deps.log.warn(
        { reason: reasonOf(error) },
        'a channel’s podcast could not be read again',
      ),
    );
  }

  /** A kept channel's feed; null for any other. */
  feed(channelId: string): string | null {
    const channel = channelOf(this.deps.db, channelId);
    return channel === null
      ? null
      : channelFeed(this.deps.origin, channel, readyVideos(this.deps.db, channelId));
  }

  /** An episode's audio, whole or a range of it; one held whole plays while YouTube is resting too. */
  async audio(videoId: string, range?: string, signal?: AbortSignal): Promise<StreamAnswer> {
    if (!isEpisode(this.deps.db, videoId)) throw new NoSuchVideo();
    const { music } = this.deps;
    if (music.holdsEpisode(videoId)) return music.openEpisode(videoId, range, signal);
    const until = this.audioResting();
    if (until !== null) throw new YoutubeResting(until);
    let answer: StreamAnswer;
    try {
      answer = await this.ask(() => music.openEpisode(videoId, range, signal));
    } catch (error) {
      if (!isAddressRefused(error)) throw error;
      if (!this.addressRefused) {
        this.addressRefused = true;
        throw error;
      }
      this.audioRest = restAfter(
        this.audioRest,
        FIRST_AUDIO_REST_MS,
        LONGEST_AUDIO_REST_MS,
        this.deps.now(),
      );
      this.deps.log.warn(
        { reason: reasonOf(error), minutes: this.audioRest.length / 60_000 },
        'YouTube refused two videos’ audio in a row, so no audio is asked of it for a while',
      );
      throw new YoutubeResting(this.audioRest.until);
    }
    this.rest = null;
    this.audioRest = null;
    this.addressRefused = false;
    return answer;
  }

  private async read(channelId: string): Promise<void> {
    const { db, now, log } = this.deps;
    try {
      const uploads = await this.ask(() => this.deps.client.uploads(channelId));
      const fresh = keepUploads(db, channelId, uploads);
      if (fresh > 0) log.info({ fresh }, 'a YouTube channel has new videos');
    } finally {
      readAgainAt(db, channelId, now() + READ_EVERY_MS);
    }
  }

  /** Makes the next waiting video ready, and answers its channel; null when none waits. */
  private async readyOne(channelIds: readonly string[]): Promise<string | null> {
    const { db, now, log } = this.deps;
    const next = videoToReady(db, channelIds, now());
    if (next === null) return null;
    // A rest already on says nothing of this video, so it keeps its place in line.
    const until = this.audioResting();
    if (until !== null) throw new YoutubeResting(until);
    try {
      const video = await this.ask(() => this.deps.client.video(next.id));
      if (video === null || video.live) {
        videoLeftOut(db, next.id);
        return next.channelId;
      }
      const { headers, body } = await this.audio(next.id, `bytes=0-${READIED_BYTES - 1}`);
      for await (const chunk of body) void chunk;
      const size = Number(/\/(\d+)$/.exec(headers['content-range'] ?? '')?.[1]);
      const mime = headers['content-type'];
      if (!(size > 0) || mime === undefined) throw new Error('an answer with no size');
      videoReady(db, video, { mime, size });
      this.refusals.delete(next.id);
    } catch (error) {
      if (error instanceof YoutubeResting) {
        // It may be this video that is refused, and each refusal rests all of YouTube: it waits twice
        // as long each time.
        const refused = this.refusals.get(next.id) ?? 0;
        this.refusals.set(next.id, refused + 1);
        const wait = Math.min(FIRST_RETRY_MS * 2 ** refused, LONGEST_REFUSED_MS);
        videoWaits(db, next.id, error.until + wait);
        throw error;
      }
      const reason = reasonOf(error);
      const given = next.tries + 1 >= MOST_TRIES;
      // One somebody is in the middle of, or keeps on a list or in a queue, is not taken from them: it may well play.
      if (NEVER.has(reason) || (given && !awaitedInUse(db, next.id))) videoLeftOut(db, next.id);
      else videoFailed(db, next.id, now() + FIRST_RETRY_MS * 2 ** Math.min(next.tries, MOST_TRIES));
      log.warn({ reason }, 'a YouTube video could not be made an episode');
    }
    return next.channelId;
  }

  /** Asks YouTube, unless it is resting; a refusal starts a rest. */
  private async ask<T>(work: () => Promise<T>): Promise<T> {
    const until = this.resting();
    if (until !== null) throw new YoutubeResting(until);
    try {
      return await work();
    } catch (error) {
      if (!isRefusal(error)) throw error;
      this.rest = restAfter(this.rest, FIRST_REST_MS, LONGEST_REST_MS, this.deps.now());
      this.deps.log.warn(
        { reason: reasonOf(error), minutes: this.rest.length / 60_000 },
        'YouTube turned the server away, so nothing is asked of it for a while',
      );
      throw new YoutubeResting(this.rest.until);
    }
  }
}
