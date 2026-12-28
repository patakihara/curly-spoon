/**
 * Where a person is in their channels' videos, kept the same here and on their own YouTube account, once
 * they connect it. Each person's sign-in serves their own sync alone, and only the channels they follow.
 *
 * An hour after the last look, their watch history is read again and compared with where they are here
 * (Audiobookshelf, or what Auralis holds). What was last seen on each side tells which one moved: its place
 * goes to the other, a replay's too: finished before stays noted here (`store/played.ts`). Where both moved,
 * as at the first look, a finish wins, else the one here, since the history names no time of day. Marking
 * unplayed is never passed on, and nothing puts the other side back to no place. An episode is left alone
 * while it plays. A place here also goes to YouTube at once when its play
 * pauses or closes, or it is marked played (`send`), in the background: what fails there the next look
 * finds.
 *
 * YouTube is asked for one thing at a time per person. A refusal rests that person's sync as `channels.ts`
 * rests, and nothing is asked while YouTube rests for the channels. A sign-in YouTube no longer takes
 * expires, and is left alone until connected again. Logs name no video, person or cookie.
 */
import { type MediaRef, mediaRefKey } from '@auralis/schema';
import { AdapterError, type FetchLike } from '../adapters/http/fetch.js';
import { YoutubeAccountClient, YoutubeSignedOut } from '../adapters/youtube/account.js';
import { YoutubeBlocked } from '../adapters/youtube/client.js';
import { readCookies } from '../adapters/youtube/cookies.js';
import type { YtHistoryPlace, YtPlace } from '../adapters/youtube/schemas.js';
import { indexedRow } from '../libraryIndex/store.js';
import type { Positions } from '../queues/positions.js';
import type { Caller, Sessions } from '../queues/sessions.js';
import type { OpenPlays } from '../routes/openPlays.js';
import { claimsOf } from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { FINISHED_WITHIN_S, heldProgressOf } from '../store/heldProgress.js';
import { playedMarks } from '../store/lists.js';
import { keepPlayed } from '../store/played.js';
import { getUserById, type User } from '../store/users.js';
import { awaitedId, videosOf } from '../store/youtube.js';
import {
  accountExpired,
  accountSynced,
  connectAccount,
  connectedAccounts,
  cookiesOf,
  keepCookies,
  keepSeen,
  seenPlaces,
  type StoredYoutubeAccount,
  youtubeAccount,
} from '../store/youtubeAccounts.js';
import { finishEpisode } from '../upstream/finish.js';
import type { Reach } from '../upstream/reach.js';
import { renamedRef, videoOf } from './awaited.js';
import {
  type Channels,
  FIRST_REST_MS,
  LONGEST_REST_MS,
  type Rest,
  restAfter,
  YoutubeResting,
} from './channels.js';
import { channelOfItem, followedChannels } from './flag.js';

/** How often it is checked whose hour is over, so one just connected waits no longer than this. */
export const TURN_EVERY_MS = 5 * 60_000;
const LOOK_EVERY_MS = 3_600_000;
/** After longer than this without a look, more than the newest page of the history is read. */
const LONG_AWAY_MS = 24 * 3_600_000;
const MOST_PAGES = 20;
/** How many places one look sends, and how far apart: the rest wait for the next. */
const MOST_SENDS = 20;
const SEND_GAP_MS = 3_000;
/** For this long after a send, the history may still name the place before it. */
const HISTORY_LAG_MS = 10 * 60_000;
/** A video whose place YouTube did not take waits this long, twice as long each time after. */
const FIRST_RETRY_MS = 3_600_000;
const LONGEST_RETRY_MS = 7 * 86_400_000;

/** Within this many seconds two places are the same: the history names whole ones. */
const SAME_WITHIN_S = 2;
/** Nearer the start than this is no place. */
const BEGUN_S = 1;

/** The text holds no YouTube sign-in. */
export class NoYoutubeCookies extends Error {}

export interface YoutubeSyncDeps {
  db: Db;
  key: Buffer;
  fetch: FetchLike;
  channels: Pick<Channels, 'resting'>;
  reach: Reach;
  open: Pick<OpenPlays, 'isPlaying'>;
  positions: Positions;
  sessions: Pick<Sessions, 'reworkAutoplay'>;
  now: () => number;
  log: {
    info: (details: Record<string, unknown>, message: string) => void;
    warn: (details: Record<string, unknown>, message: string) => void;
  };
}

/** Keeps a browser's cookies as a person's YouTube account, once YouTube says they are signed in. */
export async function connectYoutube(
  { db, key, fetch, now }: Pick<YoutubeSyncDeps, 'db' | 'key' | 'fetch' | 'now'>,
  userId: string,
  text: string,
  signal?: AbortSignal,
): Promise<void> {
  const cookies = readCookies(text, now());
  if (cookies === null) throw new NoYoutubeCookies('no YouTube sign-in in the text');
  const client = new YoutubeAccountClient({
    fetch,
    cookies,
    now,
    ...(signal === undefined ? {} : { signal }),
  });
  const accountId = await client.signedIn();
  connectAccount(db, key, userId, { cookies: client.cookies, accountId }, now());
}

/** A place as both sides are compared by; null for none. Near enough the end is finished. */
function placeOf(position: number, duration: number, finished: boolean): YtPlace | null {
  if (finished || (duration > 0 && position >= duration - FINISHED_WITHIN_S)) {
    return { position: 0, finished: true };
  }
  return position < BEGUN_S ? null : { position, finished: false };
}

const isSame = (a: YtPlace | null, b: YtPlace | null): boolean =>
  a === null || b === null
    ? a === b
    : a.finished === b.finished &&
      (a.finished || Math.abs(a.position - b.position) <= SAME_WITHIN_S);

/** The least share the history shows, whatever less was watched. */
const LEAST_SHARE = 10;

/**
 * Where the history says a person is, when last seen at `last`. A row with only a share is no move while
 * that place fits it, and the least share, which fits any place near the start, never is one.
 */
function readPlace(read: YtHistoryPlace, last: YtPlace | null): YtPlace | null {
  const { position, share } = read;
  if (share === undefined) return read;
  if (share <= LEAST_SHARE) return last;
  const onePercent = position / share;
  const isWhereItWas =
    last !== null && !last.finished && Math.abs(last.position - position) <= onePercent;
  return isWhereItWas ? last : { position, finished: false };
}

/** What went wrong, saying nothing of what was asked. */
const reasonOf = (error: unknown): string =>
  error instanceof AdapterError
    ? `${error.call}: ${error.status ?? error.kind}`
    : error instanceof Error
      ? error.name
      : 'unknown';

/** A place here, and when it was made. */
interface OwnPlace {
  place: YtPlace | null;
  at: number;
}

interface Asked {
  client: YoutubeAccountClient;
  account: StoredYoutubeAccount;
  /** Whether the person's connection is still the one being worked on. */
  isCurrent: () => boolean;
}

export class YoutubeSync {
  private readonly stopping = new AbortController();
  /** What is being done for each person; the next waits for it. */
  private readonly turns = new Map<string, Promise<void>>();
  private readonly rests = new Map<string, Rest>();
  /** When each connection was last looked at, whether or not that went well. */
  private readonly looked = new Map<string, { connectedAt: number; at: number }>();
  /** Each person's places still to be sent, by video: the latest of each. */
  private readonly waiting = new Map<string, Map<string, YtPlace>>();
  /** By person and video, when a place YouTube did not take may be sent again. */
  private readonly refused = new Map<string, { until: number; length: number }>();

  /** By person and video, when a place was last sent. */
  private readonly sent = new Map<string, number>();

  constructor(private readonly deps: YoutubeSyncDeps) {}

  /** Connects a person's account with a browser's cookies, once YouTube says they are signed in. */
  async connect(userId: string, text: string): Promise<void> {
    const until = this.resting(userId);
    if (until !== null) throw new YoutubeResting(until);
    try {
      await connectYoutube(this.deps, userId, text, this.stopping.signal);
    } catch (error) {
      if (error instanceof YoutubeBlocked) throw new YoutubeResting(this.rest(userId));
      throw error;
    }
    this.rests.delete(userId);
  }

  /** Looks at each connected account whose hour is over. */
  async turn(): Promise<void> {
    const { db, now } = this.deps;
    const due = connectedAccounts(db).filter(({ userId, connectedAt, lastSyncedAt }) => {
      const looked = this.looked.get(userId);
      const tried = looked?.connectedAt === connectedAt ? looked.at : 0;
      return now() - Math.max(lastSyncedAt ?? 0, tried) >= LOOK_EVERY_MS;
    });
    await Promise.all(
      due.map(({ userId, connectedAt }) =>
        this.inTurn(userId, async () => {
          if (this.resting(userId) !== null) return;
          this.looked.set(userId, { connectedAt, at: now() });
          const user = getUserById(db, userId);
          if (user !== null) await this.asking(userId, (asked) => this.look(user, asked));
        }),
      ),
    );
  }

  /**
   * Sends where a person is in an episode to YouTube in the background, if it is a video of a channel of
   * theirs and their account is connected; never fails.
   */
  send(userId: string, ref: MediaRef, position: number, duration: number): void {
    const { db, log } = this.deps;
    try {
      if (this.stopping.signal.aborted) return;
      if (youtubeAccount(db, userId)?.state !== 'connected') return;
      const video = videoOf(db, ref);
      const place = placeOf(position, duration, false);
      const channel = video === null ? null : channelOfItem(db, renamedRef(db, ref));
      if (video === null || place === null || channel === null) return;
      if (!this.channelsOf(userId).some(({ id }) => id === channel)) return;
      const waiting = this.waiting.get(userId) ?? new Map<string, YtPlace>();
      waiting.set(video, place);
      if (this.waiting.has(userId)) return;
      this.waiting.set(userId, waiting);
      void this.inTurn(userId, () => this.sendWaiting(userId, waiting));
    } catch (error) {
      log.warn({ reason: reasonOf(error) }, 'a place could not be sent to YouTube');
    }
  }

  /** Stops asking YouTube, and waits for what is under way. */
  async stop(): Promise<void> {
    this.stopping.abort();
    this.waiting.clear();
    await Promise.all(this.turns.values());
  }

  /** The channels a person has added, and when: the shows they hold a claim on, whatever else they see. */
  private channelsOf(userId: string): { id: string; at: number }[] {
    const { db } = this.deps;
    const shows = new Map(
      claimsOf(db, userId).flatMap(({ ref, at }) => (ref.source === 'abs' ? [[ref.id, at]] : [])),
    );
    return followedChannels(db).flatMap(({ showId, channelId }) => {
      const at = shows.get(showId);
      return at === undefined ? [] : [{ id: channelId, at }];
    });
  }

  /** Sends a place, and keeps it as last seen on both sides. */
  private async place({ client, account }: Asked, video: string, place: YtPlace): Promise<void> {
    const { db, now } = this.deps;
    await client.place(video, place);
    this.sent.set(`${account.userId} ${video}`, now());
    keepSeen(db, account, video, { youtube: place, own: place });
  }

  /** Whether a place was sent so lately that the history may not name it yet. */
  private isJustSent(userId: string, video: string): boolean {
    return this.deps.now() - (this.sent.get(`${userId} ${video}`) ?? 0) < HISTORY_LAG_MS;
  }

  /** Does `work` once what is being done for the person is; a failure is only logged. */
  private inTurn(userId: string, work: () => Promise<void>): Promise<void> {
    const before = this.turns.get(userId) ?? Promise.resolve();
    const mine: Promise<void> = before
      .then(async () => {
        if (!this.stopping.signal.aborted) await work();
      })
      .catch((error: unknown) => {
        if (this.stopping.signal.aborted) return;
        this.deps.log.warn({ reason: reasonOf(error) }, 'a YouTube account could not be synced');
      })
      .finally(() => {
        if (this.turns.get(userId) === mine) this.turns.delete(userId);
      });
    this.turns.set(userId, mine);
    return mine;
  }

  private resting(userId: string): number | null {
    const until = Math.max(this.rests.get(userId)?.until ?? 0, this.deps.channels.resting() ?? 0);
    return until > this.deps.now() ? until : null;
  }

  /** Rests a person's sync after a refusal, and answers until when. */
  private rest(userId: string): number {
    const { now, log } = this.deps;
    const last = this.rests.get(userId) ?? null;
    const rest = restAfter(last, FIRST_REST_MS, LONGEST_REST_MS, now());
    this.rests.set(userId, rest);
    log.warn(
      { minutes: rest.length / 60_000 },
      'YouTube turned a person’s sync away, so it asks nothing for a while',
    );
    return rest.until;
  }

  /** Does `work` as the person on YouTube, if their account is connected and nothing rests. */
  private async asking(userId: string, work: (asked: Asked) => Promise<void>): Promise<void> {
    const { db, key, fetch, now, log } = this.deps;
    const account = youtubeAccount(db, userId);
    if (account?.state !== 'connected' || this.resting(userId) !== null) return;
    const cookies = cookiesOf(db, key, userId);
    if (cookies === null) return;
    const { signal } = this.stopping;
    const client = new YoutubeAccountClient({ fetch, cookies, now, signal });
    const isCurrent = () =>
      !signal.aborted && youtubeAccount(db, userId)?.connectedAt === account.connectedAt;
    try {
      await work({ client, account, isCurrent });
      this.rests.delete(userId);
    } catch (error) {
      if (error instanceof YoutubeSignedOut) {
        accountExpired(db, account);
        log.info({}, 'YouTube no longer takes a person’s sign-in, so their sync stops');
        // What a signed-out answer sets is no sign-in.
        return;
      }
      if (client.cookies !== cookies) keepCookies(db, key, account, client.cookies);
      if (!(error instanceof YoutubeBlocked)) throw error;
      this.rest(userId);
      return;
    }
    if (client.cookies !== cookies) keepCookies(db, key, account, client.cookies);
  }

  /** Whether a failure is the whole account's, not one video's. */
  private isAccounts(error: unknown): boolean {
    return (
      error instanceof YoutubeSignedOut ||
      error instanceof YoutubeBlocked ||
      this.stopping.signal.aborted
    );
  }

  private async sendWaiting(userId: string, waiting: Map<string, YtPlace>): Promise<void> {
    const { db } = this.deps;
    try {
      for (const [video, place] of waiting) {
        waiting.delete(video);
        const seen = seenPlaces(db, userId).get(video);
        if (seen !== undefined && isSame(seen.youtube, place) && isSame(seen.own, place)) continue;
        await this.asking(userId, async (asked) => {
          const { client, account, isCurrent } = asked;
          // Read first: a video finished there since the last look is for the next look to take.
          const read = this.isJustSent(userId, video)
            ? undefined
            : (await client.history(new Set([video]), 1)).get(video);
          const last = seen?.youtube ?? null;
          const youtube = read === undefined ? last : readPlace(read, last);
          if (!isCurrent()) return;
          if (isSame(youtube, place)) {
            return keepSeen(db, account, video, { youtube, own: place });
          }
          if (youtube?.finished === true && !isSame(youtube, last)) return;
          await this.place(asked, video, place);
        });
      }
    } finally {
      if (this.waiting.get(userId) === waiting) this.waiting.delete(userId);
    }
  }

  /**
   * Where a person is here in each episode, by its id: the newest of what says so. Null where nothing does
   * while their Audiobookshelf account turns them away.
   */
  private async ownPlaces(
    user: User,
  ): Promise<(ref: MediaRef, duration: number) => OwnPlace | null> {
    const { db, reach } = this.deps;
    let isTurnedAway = false;
    const me = await reach
      .own(user)
      .abs?.getMe()
      .catch((error: unknown) => {
        isTurnedAway =
          error instanceof AdapterError && (error.status === 401 || error.status === 403);
        if (!isTurnedAway) throw error;
        return undefined;
      });
    const told = new Map(me?.mediaProgress.map((p) => [p.episodeId ?? p.libraryItemId, p]));
    const held = heldProgressOf(db, user.id, 'abs');
    const marks = playedMarks(db, user.id);
    return (ref, duration) => {
      let own: OwnPlace = { place: null, at: 0 };
      const abs = told.get(ref.id);
      if (abs !== undefined) {
        const place = placeOf(abs.currentTime, abs.duration || duration, abs.isFinished);
        own = { place, at: abs.lastUpdate ?? 0 };
      }
      const here = held.get(ref.id);
      if (here !== undefined && here.updatedAt >= own.at) {
        const place = placeOf(here.position, here.duration || duration, here.finished);
        own = { place, at: here.updatedAt };
      }
      // A mark Audiobookshelf has not taken yet shows nowhere else.
      const mark = marks.get(mediaRefKey(ref));
      if (mark !== undefined && !mark.confirmed && mark.at >= own.at) {
        own = { place: { position: 0, finished: true }, at: mark.at };
      }
      return isTurnedAway && own.at === 0 ? null : own;
    };
  }

  /** Reads both sides, and tells each what only the other has moved to. */
  private async look(user: User, asked: Asked): Promise<void> {
    const { db, open, sessions, now, log } = this.deps;
    const { client, account, isCurrent } = asked;
    const startedAt = now();
    const channels = this.channelsOf(user.id);
    const videos = new Map(
      videosOf(
        db,
        channels.map(({ id }) => id),
      ).map(({ id, duration }) => [id, duration]),
    );
    const lastAt = account.lastSyncedAt ?? 0;
    // A channel added since the last look has its older videos looked for too.
    const isDeep = startedAt - lastAt > LONG_AWAY_MS || channels.some(({ at }) => at >= lastAt);
    const history = await client.history(new Set(videos.keys()), isDeep ? MOST_PAGES : 1);
    const readAt = now();
    const ownOf = await this.ownPlaces(user);
    if (!isCurrent()) return;

    const seen = seenPlaces(db, user.id);
    const refOf = (video: string) => renamedRef(db, { source: 'abs', id: awaitedId(video) });
    const isPlaying = (video: string) =>
      [refOf(video).id, awaitedId(video)].some((id) =>
        open.isPlaying(user.id, mediaRefKey({ source: 'abs', id })),
      );
    const takes: { video: string; youtube: YtPlace; own: OwnPlace }[] = [];
    const sends: { video: string; own: YtPlace; at: number }[] = [];
    // The last watched come first, and are taken last, so they stay the newest here too.
    const order = [...new Set([...history.keys(), ...videos.keys()])].reverse();
    for (const video of order) {
      if (isPlaying(video)) continue;
      const duration = videos.get(video)!;
      const last = seen.get(video) ?? { youtube: null, own: null };
      const read = history.get(video);
      // One the history does not name, or may name late, is where it was.
      const there =
        read === undefined || this.isJustSent(user.id, video)
          ? last.youtube
          : readPlace(read, last.youtube);
      const youtube = there && placeOf(there.position, duration, there.finished);
      const here = ownOf(refOf(video), duration);
      if (here === null) continue;
      const { place: own, at } = here;
      const isMovedHere = !isSame(own, last.own);
      const isMovedThere = !isSame(youtube, last.youtube);
      if (!isMovedHere && !isMovedThere) continue;
      // Of two that moved, one that is finished wins, else the one here.
      const isTheirs = isMovedThere && (!isMovedHere || youtube?.finished === true);
      if (isSame(youtube, own)) keepSeen(db, account, video, { youtube, own });
      else if (isTheirs && youtube !== null) takes.push({ video, youtube, own: here });
      else if (!isTheirs && own !== null) sends.push({ video, own, at });
      else keepSeen(db, account, video, { youtube, own });
    }

    let failed = 0;
    let finished = false;
    for (const { video, youtube, own } of takes) {
      if (!isCurrent()) return;
      if (isPlaying(video)) continue;
      try {
        // Audiobookshelf forgets a finish once the episode is somewhere else.
        if (own.place?.finished === true) {
          keepPlayed(db, user.id, 'abs', [{ id: refOf(video).id, at: own.at }]);
        }
        if (!(await this.take(user, refOf(video), youtube, readAt))) continue;
        finished ||= youtube.finished;
        keepSeen(db, account, video, { youtube, own: youtube });
      } catch {
        failed += 1;
      }
    }
    if (finished) sessions.reworkAutoplay(user);

    const sendable = sends
      .filter(({ video }) => (this.refused.get(`${user.id} ${video}`)?.until ?? 0) <= now())
      .sort((a, b) => a.at - b.at)
      .slice(0, MOST_SENDS);
    for (const { video, own } of sendable) {
      await this.wait(SEND_GAP_MS);
      if (!isCurrent()) return;
      if (isPlaying(video)) continue;
      const key = `${user.id} ${video}`;
      try {
        await this.place(asked, video, own);
        this.refused.delete(key);
      } catch (error) {
        if (this.isAccounts(error)) throw error;
        failed += 1;
        const before = this.refused.get(key)?.length ?? FIRST_RETRY_MS / 2;
        const length = Math.min(before * 2, LONGEST_RETRY_MS);
        this.refused.set(key, { until: now() + length, length });
      }
    }
    accountSynced(db, account, startedAt);
    if (failed > 0) log.warn({ failed }, 'some places could not be synced with YouTube');
  }

  /**
   * Puts a person where they are on YouTube in an episode, as of `at`; false when it is not here to be,
   * or somewhere newer is held.
   */
  private async take(user: User, ref: MediaRef, place: YtPlace, at: number): Promise<boolean> {
    const { db, reach, positions, now } = this.deps;
    const row = indexedRow(db, ref.source, ref.id);
    if (row === undefined || row.parentId === null) return false;
    const { parentId } = row;
    const acting = await reach.pick(user, 'abs', row);
    if (acting === null) return false;
    const caller: Caller = { ...user, deviceId: 'youtube-sync' };
    await positions.settled(caller, ref);
    if (place.finished) {
      await finishEpisode(db, user.id, { ...row, parentId }, acting, now);
      return true;
    }
    const told = {
      entry: { ref },
      ms: Math.round(place.position * 1000),
      listened: 0,
      paused: true,
      at,
      counted: null,
    };
    if (!positions.hold(caller, told)) return false;
    positions.tell(caller, [told]);
    await positions.settled(caller, ref);
    return true;
  }

  private wait(ms: number): Promise<void> {
    const { signal } = this.stopping;
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      }
      signal.addEventListener('abort', done);
    });
  }
}
