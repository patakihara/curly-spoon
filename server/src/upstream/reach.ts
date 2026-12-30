/**
 * Whether a person's own upstream account reaches an indexed row, and which account acts for them
 * on it. Everything indexed is the household's, so a row their own account does not reach (no
 * link, or a library their account is not granted) plays, opens and draws through Auralis's own
 * accounts: the listen-only Audiobookshelf key and Jellyfin's API key. Their own account always
 * goes first where it reaches, and an item the index does not hold is theirs alone to ask for.
 *
 * Nobody's account changes for a household play: where the person is stays in Auralis
 * (`store/heldProgress.ts`), and shows wherever a standing shows, the newer of it
 * and their own account's (`listening/place.ts`). So when their own account later gains the item, nothing is lost: the
 * next plan starts at the held position if it is the newer, the first sync their account takes
 * carries it over, and the held row goes.
 *
 * One `Reach` serves every route, so all of them see one answer of a person's own account, kept a minute, and
 * read anew where a page shows how far they are. Whatever reads their Audiobookshelf notes what they finished,
 * which it forgets once that is played again, and claims what they have begun as theirs. A token their upstream
 * refuses reaches nothing.
 */
import type { MediaRef, QueuePosition } from '@auralis/schema';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import { libraryAccessSchema, type MediaProgress } from '../adapters/audiobookshelf/schemas.js';
import { AdapterError } from '../adapters/http/fetch.js';
import type { JellyfinClient } from '../adapters/jellyfin/client.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { Kept } from './kept.js';
import { addPlayedClaims } from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { type Finished, isPlayed, keepPlayed, type PlayedMark } from '../store/played.js';
import { madeAt } from '../store/toldPlaces.js';
import type { User } from '../store/users.js';
import { isAuralisOwn } from '../libraryIndex/awaited.js';
import { getLink } from '../store/upstreamLinks.js';
import { type Upstreams, upstreamFor } from './links.js';
import type { UpstreamAccess } from './access.js';

/** Where a person stands with one book or episode: how far through, and whether finished. */
export interface Standing {
  /** From 0 to 1; null when not started, or begun but still at 0. Finished is 1. */
  progress: number | null;
  finished: boolean;
  /** When Audiobookshelf last changed it, in milliseconds since the epoch; null if never. */
  updatedAt: number | null;
}

/** Where a person is said to be in an item, and when they were. */
export interface Stand extends QueuePosition {
  finished: boolean;
  /** How much of it that is, from 0 to 1. */
  share: number;
}

/** Where a person's own Audiobookshelf has them in each item, by the episode's id or the book's. */
function standsIn(
  progress: readonly MediaProgress[],
  madeAt: (id: string, lastUpdate: number) => number,
): Map<string, Stand> {
  return new Map(
    progress.map((p) => {
      const id = p.episodeId ?? p.libraryItemId;
      const takenAt = p.lastUpdate === undefined ? 0 : madeAt(id, p.lastUpdate);
      const ms = Math.round(p.currentTime * 1000);
      return [id, { ms, takenAt, finished: p.isFinished, share: p.progress }];
    }),
  );
}

/** A book or episode the person has begun or finished on Audiobookshelf. */
export interface Heard {
  /** The book's id, or the episode's own id. */
  id: string;
  /** When Audiobookshelf last changed it, in milliseconds since the epoch; null if never. */
  updatedAt: number | null;
}

/** What the person's own Audiobookshelf `GET /api/me` says: what they may open, how far they are. */
export interface AbsAccess {
  open(libraryId: string | null): boolean;
  /** Where they are in a book by its id, or an episode by its own id; null where nothing says. */
  stand(id: string): Stand | null;
  /** The mark Auralis made on an episode, by its id, as played; undefined for none. */
  mark(id: string): PlayedMark | undefined;
  /** How they stand with it, as it shows; one marked played counts as finished (`isPlayed`). */
  standing(id: string): Standing;
  /** The books and episodes finished now, by the id their standing goes by, each with when. */
  finished: readonly Finished[];
  /**
   * Every book and episode begun, by time or share, or finished, that the person has not removed
   * from Continue Listening.
   */
  heard: readonly Heard[];
  /**
   * The books and podcasts they have begun or finished any of, removed from Continue Listening or not:
   * removing it from there does not take it out of their library.
   */
  begun: readonly string[];
  /** The podcast an episode they have progress in is of, by the episode's id; null for any other. */
  podcastOf(id: string): string | null;
  /** Whether the person removed a book or episode from Continue Listening, by its id. */
  hidden(id: string): boolean;
  /** Whether the person removed a series from Continue Series, by its id. */
  seriesHidden(seriesId: string): boolean;
}

/** What `progress` says is finished now, by the episode's id or the book's. */
const finishedIn = (progress: readonly MediaProgress[]): Finished[] =>
  progress
    .filter((p) => p.isFinished)
    .map((p) => ({ id: p.episodeId ?? p.libraryItemId, at: p.finishedAt ?? p.lastUpdate ?? 0 }));

/** How a person stands with what they are at `stand` in, as it shows. */
export function standingOf(stand: Stand | null): Standing {
  if (stand === null) return { progress: null, finished: false, updatedAt: null };
  const { finished, takenAt } = stand;
  const share = finished ? 1 : Math.min(1, stand.share);
  return { progress: share > 0 ? share : null, finished, updatedAt: takenAt || null };
}

/** `access` with each standing as its stands and marks have it. */
export const withStanding = (access: Omit<AbsAccess, 'standing'>): AbsAccess => ({
  ...access,
  standing: (id) => {
    const standing = standingOf(access.stand(id));
    return { ...standing, finished: isPlayed(standing, access.mark(id)) };
  },
});

/** `madeAt` is when they were where a progress of `lastUpdate` has them (`store/toldPlaces.ts`). */
async function absAccess(
  abs: AbsClient,
  madeAt: (id: string, lastUpdate: number) => number,
): Promise<AbsAccess> {
  const me = await abs.getMe();
  const access = libraryAccessSchema.safeParse(me);
  if (!access.success) {
    throw new AdapterError('parse', 'GET /api/me', 'it does not say what the person may open');
  }
  const { permissions, librariesAccessible } = access.data;
  const stands = standsIn(me.mediaProgress, madeAt);
  const podcasts = new Map(
    me.mediaProgress.flatMap((p) => (p.episodeId ? [[p.episodeId, p.libraryItemId]] : [])),
  );
  const hiddenIds = new Set(
    me.mediaProgress
      .filter((p) => p.hideFromContinueListening === true)
      .map((p) => p.episodeId ?? p.libraryItemId),
  );
  const hiddenSeries = new Set(me.seriesHideFromContinueListening ?? []);
  const begun = me.mediaProgress.filter((p) => p.isFinished || p.progress > 0 || p.currentTime > 0);
  return withStanding({
    open: (libraryId) =>
      permissions.accessAllLibraries ||
      (libraryId !== null && librariesAccessible.includes(libraryId)),
    stand: (id) => stands.get(id) ?? null,
    mark: () => undefined,
    finished: finishedIn(me.mediaProgress),
    heard: begun
      .filter((p) => p.hideFromContinueListening !== true)
      .map((p) => p.episodeId ?? p.libraryItemId)
      .map((id) => ({ id, updatedAt: stands.get(id)!.takenAt || null })),
    begun: [...new Set(begun.map((p) => p.libraryItemId))],
    podcastOf: (id) => podcasts.get(id) ?? null,
    hidden: (id) => hiddenIds.has(id),
    seriesHidden: (seriesId) => hiddenSeries.has(seriesId),
  });
}

/** What the account of someone with none says. */
export const noAccount: AbsAccess = withStanding({
  open: () => false,
  stand: () => null,
  mark: () => undefined,
  finished: [],
  heard: [],
  begun: [],
  podcastOf: () => null,
  hidden: () => false,
  seriesHidden: () => false,
});

/** The ids of the Jellyfin libraries the person sees, hidden from their home screen or not. */
async function jellyfinViews(jellyfin: JellyfinClient): Promise<Set<string>> {
  return new Set((await jellyfin.getUserViews()).map((view) => view.Id));
}

/** Whether a failed check of a person's own account means it reaches nothing: its token is refused. */
const refused = (error: unknown) =>
  error instanceof AdapterError && (error.status === 401 || error.status === 403);

/** Which account acts for a person: their own, or Auralis's. */
export interface ActingAs<C> {
  client: C;
  household: boolean;
}

/** The library a row sits in: its own, or for an episode or a track, its podcast's or album's. */
function libraryOf(db: Db, row: StoredRow): string | null {
  const top = row.parentId === null ? row : indexedRow(db, row.source, row.parentId);
  return (top ?? row).libraryId;
}

/** How long an answer of a person's own account is kept. */
const KEPT_MS = 60_000;

/**
 * How old an answer may be: read `now`, or kept for up to a `minute`. On a `tap` one that failed within
 * the minute stands too, so none waits again on an upstream that is down.
 */
export type Age = 'now' | 'minute' | 'tap';

/** Who reaches what, and what each person's own accounts say of them. */
export class Reach {
  private readonly kept: Kept<unknown>;

  constructor(
    private readonly db: Db,
    private readonly upstreams: UpstreamAccess | null,
    private readonly now: () => number,
  ) {
    this.kept = new Kept(KEPT_MS, now);
  }

  /** The person's own clients. */
  own(user: User): Upstreams {
    const { db, upstreams } = this;
    return upstreams === null
      ? { abs: null, jellyfin: null }
      : upstreamFor({ db, ...upstreams }, user);
  }

  /** Whether they have an account on `source` that Auralis's link to does not work now: it says nothing of them. */
  isCutOff(user: User, source: keyof Upstreams): boolean {
    const state = getLink(this.db, user.id, source)?.state;
    return this.upstreams !== null && (state === 'stale' || state === 'error');
  }

  /** Auralis's own client for `source`, where its key is set. */
  household<S extends keyof Upstreams>(source: S): Upstreams[S] | null {
    return this.upstreams?.household?.[source] ?? null;
  }

  /** `read`, or what it said when it was asked last, as `age` allows; null for a refused token. */
  private async asked<T>(key: string, age: Age, read: () => Promise<T>): Promise<T | null> {
    try {
      const answer =
        age === 'now'
          ? this.kept.anew(key, read)
          : this.kept.get(key, read, { retries: age === 'minute' });
      return (await answer) as T;
    } catch (error) {
      if (refused(error)) return null;
      throw error;
    }
  }

  private madeAt(user: User) {
    return (id: string, lastUpdate: number) => madeAt(this.db, user.id, id, lastUpdate);
  }

  /** What their own Audiobookshelf says, or null with no link or a refused token. */
  async ownAbs(user: User, age: Age = 'minute'): Promise<AbsAccess | null> {
    const abs = this.own(user).abs;
    if (abs === null) return null;
    return this.asked(`${user.id}:abs`, age, async () => {
      const access = await absAccess(abs, this.madeAt(user));
      keepPlayed(this.db, user.id, 'abs', access.finished);
      const begun = access.begun.map((id): MediaRef => ({ source: 'abs', id }));
      addPlayedClaims(this.db, user.id, begun, this.now());
      return access;
    });
  }

  /** What that said last, however long ago, asking nothing; undefined where it has not since the server started. */
  lastAbs(user: User): AbsAccess | undefined {
    return this.kept.last(`${user.id}:abs`) as AbsAccess | undefined;
  }

  /**
   * Where their own Audiobookshelf has them in one book or episode; null when it says nothing, and for
   * anything else. It asks of that item alone, so it says no more of them than that.
   */
  async ownStand(user: User, ref: MediaRef, age: Age = 'minute'): Promise<Stand | null> {
    const abs = this.own(user).abs;
    if (ref.source !== 'abs' || abs === null || isAuralisOwn(ref)) return null;
    return this.asked(`${user.id}:abs:${ref.id}`, age, async () => {
      const row = indexedRow(this.db, ref.source, ref.id);
      const progress =
        row?.kind === 'episode' && row.parentId !== null
          ? await abs.findMyEpisodeProgress(row.parentId, ref.id)
          : await abs.findMyProgress(ref.id);
      if (progress === null) return null;
      keepPlayed(this.db, user.id, 'abs', finishedIn([progress]));
      return standsIn([progress], this.madeAt(user)).get(ref.id) ?? null;
    });
  }

  /** The libraries their own Jellyfin shows, or null with no link or a refused token. */
  async ownViews(user: User, age: Age = 'minute'): Promise<Set<string> | null> {
    const jellyfin = this.own(user).jellyfin;
    if (jellyfin === null) return null;
    return this.asked(`${user.id}:jellyfin`, age, () => jellyfinViews(jellyfin));
  }

  /** Whether the person's own account reaches an indexed row. A failed check throws. */
  async reaches(user: User, row: StoredRow, age?: Age): Promise<boolean> {
    const library = libraryOf(this.db, row);
    if (row.source === 'jellyfin') {
      const views = await this.ownViews(user, age);
      return views !== null && library !== null && views.has(library);
    }
    return (await this.ownAbs(user, age))?.open(library) ?? false;
  }

  /**
   * Who acts for the person on an indexed row: their own account where it reaches, else Auralis's;
   * null when neither can. A failed check of their own account throws.
   */
  async pick<S extends keyof Upstreams>(
    user: User,
    source: S,
    row: StoredRow,
    age?: Age,
  ): Promise<ActingAs<NonNullable<Upstreams[S]>> | null> {
    return this.acting(source, user, await this.reaches(user, row, age));
  }

  /**
   * Who acts on an Audiobookshelf row, as `pick` says, with what the person's own account said, so
   * a caller that wants both asks it once. Their own is null with no link or a refused token.
   */
  async pickAbs(
    user: User,
    row: StoredRow,
    age?: Age,
  ): Promise<{ acting: ActingAs<AbsClient> | null; own: AbsAccess | null }> {
    const own = await this.ownAbs(user, age);
    const reached = own?.open(libraryOf(this.db, row)) ?? false;
    return { acting: this.acting('abs', user, reached), own };
  }

  private acting<S extends keyof Upstreams>(
    source: S,
    user: User,
    reached: boolean,
  ): ActingAs<NonNullable<Upstreams[S]>> | null {
    const own = reached ? this.own(user)[source] : null;
    if (own !== null) return { client: own as NonNullable<Upstreams[S]>, household: false };
    const household = this.household(source);
    return household === null
      ? null
      : { client: household as NonNullable<Upstreams[S]>, household: true };
  }
}
