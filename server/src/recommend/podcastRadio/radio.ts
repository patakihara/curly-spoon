/**
 * The radio of an episode or a podcast: episodes of podcasts its listeners also like, by Apple Podcasts, one of
 * each in turn, the best match first. Once each of those was picked from, the podcasts like them take turns with further
 * episodes of the ones used so far, so it goes on without end and stays near where it began.
 *
 * What a podcast gives is an episode the person has not finished, nor been given by this radio: the first such
 * of a serial podcast, the newest of any other. Of a podcast they follow it is the library's own. Of any other,
 * in the household or not, it plays straight from the podcast's feed (`store/feedEpisodes.ts`), since
 * Audiobookshelf counts whoever plays its episode among the podcast's followers.
 *
 * A seed Apple has no such podcasts for, as a YouTube channel or a private feed, gives way to the podcasts the person
 * follows, the most listened to first, and podcasts like those by turns. A channel nobody added is never named.
 *
 * A pick asks at most `AT_ONCE` feeds, so the first are known within seconds; `next` is asked again for the
 * rest (`Sessions.prepare`). What Apple says is kept in Browse's pool for a week, and a feed read a few hours.
 */
import { type MediaRef, mediaRefKey, parseMediaRefKey } from '@auralis/schema';
import { z } from 'zod';
import { type EpisodesFeed, readEpisodes } from '../../adapters/feed/episodes.js';
import type { FeedFetch } from '../../adapters/http/publicFetch.js';
import { ASK_AGAIN_MS } from '../job.js';
import type { PodcastSource } from '../sources.js';
import { storiesOf, together } from '../../libraryIndex/parts.js';
import { episodesInOrder, indexedRow, topLevelOf } from '../../libraryIndex/store.js';
import type { SpokenRadio } from '../../queues/autoplay.js';
import { feedKey, heldPodcast } from '../../library/heldPodcasts.js';
import {
  askedAt,
  type Candidate,
  candidatesOf,
  seedsOf,
  writeCandidates,
} from '../../store/browse.js';
import { claimsOf } from '../../store/claims.js';
import type { Db } from '../../store/connection.js';
import {
  feedEpisode,
  feedEpisodeId,
  feedPodcastId,
  isFeedEpisode,
  rememberFeedEpisode,
} from '../../store/feedEpisodes.js';
import type { RadioPodcast, SpokenRun } from '../../store/listeningSessions.js';
import { finishedTimes } from '../../store/played.js';
import type { FeedAudio } from '../../adapters/feed/audio.js';

/** The most podcasts one pick reads, side by side. */
const AT_ONCE = 4;
/** How long Apple may take, every step of the asking together. */
const APPLE_MS = 12_000;
const FEED_MS = 10_000;
const FEED_KEPT_MS = 3 * 60 * 60_000;
const MOST_FEEDS = 60;
/** How many episodes of one podcast are tried before the radio goes on to the next. */
const TRIES = 3;
/** How many of the podcasts like one already used join, so none leads the radio off by itself. */
const MOST_LIKE_ONE = 8;
/** How many podcasts Apple is asked about, one after another, in search of a new one. */
const MOST_ASKED = 3;
/** The followed podcasts a radio starts from where Apple does not know its seed. */
const MOST_FOLLOWED = 12;
const MOST_FOLLOWED_ASKED = 3;
/** A podcast comes again only after this many others, where there are as many. */
const APART = 5;
const MOST_GIVEN = 2_000;
/** How long the podcasts read beside the first that had something may still take. */
const LATE_MS = 700;

/** A podcast Apple named, as the pool keeps it (`ItunesPodcast`). */
const Named = z.object({
  itunesId: z.string(),
  title: z.string(),
  feedUrl: z.string(),
  art: z.string().nullable(),
});

export interface RadioDeps {
  db: Db;
  source: PodcastSource;
  /** Reads a feed through the guard. */
  feed: FeedFetch;
  audio: FeedAudio;
  now: () => number;
  log: { warn(detail: object, message: string): void };
}

/** One asking of `next`: whose, and what is not to be picked. */
interface Asking {
  userId: string;
  /** What the seed's own podcast goes by. */
  seeds: ReadonlySet<string>;
  given: Set<string>;
  finished: Set<string>;
}

const key = mediaRefKey;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown');

/** `work`, or a failure once `ms` have gone by. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('it did not answer in time')), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What each of `works` came to, once all have, or `LATE_MS` after the first that found something: one still
 * at work then is undefined.
 */
async function soonest<T>(works: readonly Promise<T | null>[]): Promise<(T | null | undefined)[]> {
  const found: (T | null | undefined)[] = works.map(() => undefined);
  const first = works.map(async (work, n) => {
    found[n] = await work;
    if (found[n] === null) throw new Error('nothing');
  });
  const all = Promise.all(works);
  await Promise.any(first).catch(() => undefined);
  await within(all, LATE_MS).catch(() => undefined);
  return [...found];
}

/** By turns one of each of `lists`, until all are through. */
const byTurns = <T>(lists: readonly (readonly T[])[]): T[] =>
  Array.from({ length: Math.max(0, ...lists.map((list) => list.length)) }, (_, n) =>
    lists.flatMap((list) => (n < list.length ? [list[n]!] : [])),
  ).flat();

export class PodcastRadio implements SpokenRadio {
  /** Feeds read lately, by address; one that could not be read as null. */
  private readonly feeds = new Map<string, { at: number; read: Promise<EpisodesFeed | null> }>();

  /** What Apple is being asked, by the seed's key in the pool. */
  private readonly asking = new Map<string, Promise<Candidate[]>>();

  constructor(private readonly deps: RadioDeps) {}

  async next({
    userId,
    seed,
    run: before,
    held,
    played,
    most,
    finished,
  }: Parameters<SpokenRadio['next']>[0]): ReturnType<SpokenRadio['next']> {
    const { db } = this.deps;
    const seeds = this.keysOf(seed);
    const run: SpokenRun =
      before === null ? await this.begin(userId, seed, seeds) : structuredClone(before);
    const since = run.since ?? 0;
    const passed = new Set([
      ...held,
      ...played.flatMap(({ key, at }) => (at < since ? [] : [key])),
    ]);
    run.ahead = run.ahead.filter((ref) => !passed.has(key(ref)) && this.plays(ref));
    if (run.ahead.length < most) {
      const own = run.podcasts.some((podcast) => podcast.own !== null)
        ? await this.known(finished)
        : [];
      const asked: Asking = {
        userId,
        seeds,
        given: new Set([...passed, key(seed), ...run.given.map(key)]),
        finished: new Set([...finishedTimes(db, userId).last.keys(), ...own]),
      };
      if (!(await this.add(run, asked, most)) && run.ahead.length === 0 && run.given.length > 0) {
        // Everything it can reach was given: it all comes round again, but for what is queued and the last few.
        run.given = run.given.slice(Math.ceil(run.given.length / 2));
        run.since = this.deps.now();
        for (const podcast of run.podcasts) [podcast.given, podcast.isDone] = [0, false];
        const again = { ...asked, given: new Set([...held, ...run.given.map(key)]) };
        await this.add(run, { ...again, finished: new Set() }, most);
      }
    }
    run.given = run.given.slice(-MOST_GIVEN);
    // One that names nothing is begun anew the next time.
    return run.ahead.length === 0
      ? { episodes: [], run: null }
      : { episodes: run.ahead.slice(0, most), run };
  }

  /** What the person finished on their own Audiobookshelf; none while it does not answer. */
  private async known(finished: Parameters<SpokenRadio['next']>[0]['finished']): Promise<string[]> {
    try {
      return (await finished()).map(({ id }) => id);
    } catch {
      return [];
    }
  }

  private plays(ref: MediaRef): boolean {
    const { db } = this.deps;
    return isFeedEpisode(ref)
      ? feedEpisode(db, ref) !== undefined
      : indexedRow(db, ref.source, ref.id) !== undefined;
  }

  /** Adds an episode of each of the next podcasts; false when none had any. */
  private async add(run: SpokenRun, asked: Asking, most: number): Promise<boolean> {
    for (;;) {
      const podcasts: RadioPodcast[] = [];
      while (podcasts.length < Math.min(AT_ONCE, most - run.ahead.length)) {
        const podcast = await this.nextPodcast(run, asked, podcasts);
        if (podcast === null) break;
        podcast.given += 1;
        podcasts.push(podcast);
      }
      if (podcasts.length === 0) return false;
      const found = await soonest(
        podcasts.map((podcast) =>
          this.episodeOf(podcast, asked).catch((err: unknown) => {
            this.deps.log.warn({ err: reasonOf(err) }, 'a radio could not read a podcast');
            return null;
          }),
        ),
      );
      let any = false;
      for (const [n, ref] of found.entries()) {
        if (ref === undefined) {
          // Too late for now, it has its turn first the next time.
          podcasts[n]!.given -= 1;
          continue;
        }
        if (ref === null) {
          podcasts[n]!.isDone = true;
          continue;
        }
        any = true;
        run.ahead.push(ref);
        run.given.push(ref);
        asked.given.add(key(ref));
      }
      if (any) return true;
    }
  }

  /**
   * Whose turn it is, none of `taken`: a podcast like the seed not used yet; then by turns one that is like
   * those used, and the one used least. Null when there is no podcast left.
   */
  private async nextPodcast(
    run: SpokenRun,
    asked: Asking,
    taken: readonly RadioPodcast[],
  ): Promise<RadioPodcast | null> {
    const open = () =>
      run.podcasts.filter((podcast) => !podcast.isDone && !taken.includes(podcast));
    const near = open().find(({ given, isNear }) => isNear && given === 0);
    if (near !== undefined) return near;
    const fresh = async () =>
      open().find(({ given }) => given === 0) ?? (await this.wider(run, asked, taken));
    const used = () => {
      const lately = new Set(taken.map((podcast) => podcast.key));
      const last = run.given.slice(-APART).map((ref) => this.podcastKeyOf(ref));
      const all = open().filter(({ given }) => given > 0);
      const apart = all.filter(
        (podcast) => !lately.has(podcast.key) && !last.includes(podcast.key),
      );
      const from = apart.length > 0 ? apart : all;
      return from.sort((a, b) => a.given - b.given)[0] ?? null;
    };
    const turns = run.podcasts.reduce((sum, { given }) => sum + given, 0);
    return turns % 2 === 0 ? ((await fresh()) ?? used()) : (used() ?? (await fresh()));
  }

  /** What the podcast of an episode it gave goes by. */
  private podcastKeyOf(ref: MediaRef): string | null {
    const { db } = this.deps;
    const known = feedEpisode(db, ref);
    return known === undefined ? key(topLevelOf(db, ref)) : feedKey(known.feedUrl);
  }

  /** The first of the podcasts like the next used one Apple was not asked about; they join behind the others. */
  private async wider(
    run: SpokenRun,
    { userId, seeds }: Asking,
    taken: readonly RadioPodcast[],
  ): Promise<RadioPodcast | null> {
    for (let n = 0; n < MOST_ASKED; n += 1) {
      const from = run.podcasts.find(
        (podcast) => podcast.given > 0 && !podcast.isAsked && !taken.includes(podcast),
      );
      if (from === undefined) return null;
      from.isAsked = true;
      const like = await this.like(from).catch((err: unknown) => {
        this.deps.log.warn({ err: reasonOf(err) }, 'a radio could not ask for podcasts like one');
        return [];
      });
      const known = new Set([...seeds, ...run.podcasts.map((podcast) => podcast.key)]);
      const fresh = this.podcasts(userId, like, false).filter((podcast) => !known.has(podcast.key));
      run.podcasts.push(...fresh.slice(0, MOST_LIKE_ONE));
      if (fresh.length > 0) return fresh[0]!;
    }
    return null;
  }

  /** What the podcast of `seed` goes by: its feed, and in the library its own id. */
  private keysOf(seed: MediaRef): Set<string> {
    const { db } = this.deps;
    const top = topLevelOf(db, seed);
    const url =
      feedEpisode(db, seed)?.feedUrl ?? indexedRow(db, top.source, top.id)?.ids['feed_url'];
    return new Set([key(top), ...(feedKey(url ?? '') === null ? [] : [feedKey(url ?? '')!])]);
  }

  /** A run at its start: the podcasts like `seed`, else those the person follows with podcasts like them. */
  private async begin(
    userId: string,
    seed: MediaRef,
    seeds: ReadonlySet<string>,
  ): Promise<SpokenRun> {
    const { db, log } = this.deps;
    const own = feedEpisode(db, seed);
    const top = topLevelOf(db, seed);
    let near: RadioPodcast[] = [];
    try {
      const found =
        own === undefined
          ? await this.similar(key(top), () => this.deps.source.itunesIdOf(top))
          : await this.like({ own: null, itunesId: own.itunesId });
      near = this.podcasts(userId, found, true);
    } catch (err) {
      log.warn({ err: reasonOf(err) }, 'a radio could not ask for podcasts like its seed');
    }
    near = near.filter((podcast) => !seeds.has(podcast.key));
    if (near.length === 0) {
      near = (await this.followed(userId)).filter((podcast) => !seeds.has(podcast.key));
    }
    return { ahead: [], given: [], podcasts: near };
  }

  /** The podcasts a person follows, the most listened to first, by turns with podcasts like those Apple knows. */
  private async followed(userId: string): Promise<RadioPodcast[]> {
    const { db, log } = this.deps;
    const claimed = claimsOf(db, userId)
      .reverse()
      .map(({ ref }) => ref);
    const heard = seedsOf(db, userId, 'podcasts').flatMap(
      ({ seed }) => parseMediaRefKey(seed) ?? [],
    );
    const mine = new Set(claimed.map(key));
    const refs = [...heard.filter((ref) => mine.has(key(ref))), ...claimed];
    const own = [...new Map(refs.map((ref) => [key(ref), ref])).values()]
      .flatMap((ref) => this.ownPodcast(ref) ?? [])
      .slice(0, MOST_FOLLOWED);
    const like: RadioPodcast[][] = [];
    for (const podcast of own) {
      if (like.length >= MOST_FOLLOWED_ASKED) break;
      try {
        const found = this.podcasts(userId, await this.like(podcast), true);
        if (found.length > 0) like.push(found);
        podcast.isAsked = true;
      } catch (err) {
        log.warn({ err: reasonOf(err) }, 'a radio could not ask for podcasts like a followed one');
        break;
      }
    }
    const all = byTurns([own, byTurns(like)]);
    return [...new Map(all.map((podcast) => [podcast.key, podcast])).values()];
  }

  /** A podcast the person follows, as the radio goes to it; null for no podcast of the library's. */
  private ownPodcast(ref: MediaRef): RadioPodcast | null {
    const row = indexedRow(this.deps.db, ref.source, ref.id);
    if (row?.kind !== 'podcast') return null;
    return {
      key: key(ref),
      feedUrl: null,
      itunesId: row.ids['itunes_id'] ?? null,
      title: row.title,
      art: null,
      own: { source: ref.source, id: ref.id },
      isNear: true,
      given: 0,
      isAsked: false,
      isDone: false,
    };
  }

  /** What Apple named, as the radio goes to it, each once: one the person follows is the library's own. */
  private podcasts(userId: string, found: readonly Candidate[], isNear: boolean): RadioPodcast[] {
    const { db } = this.deps;
    const mine = new Set(claimsOf(db, userId).map(({ ref }) => key(ref)));
    const podcasts = found.flatMap(({ item }): RadioPodcast[] => {
      const named = Named.safeParse(item);
      if (!named.success) return [];
      const { itunesId, title, feedUrl, art } = named.data;
      const feed = feedKey(feedUrl);
      if (feed === null) return [];
      const own = heldPodcast(db, { itunesId, feedUrl });
      const followed = own !== null && mine.has(key(own)) ? this.ownPodcast(own) : null;
      if (followed !== null) return [{ ...followed, itunesId, isNear }];
      const standing = { isNear, given: 0, isAsked: false, isDone: false };
      return [{ key: feed, feedUrl, itunesId, title, art, own: null, ...standing }];
    });
    return [...new Map(podcasts.map((podcast) => [podcast.key, podcast])).values()];
  }

  /** The podcasts like one of the radio's. */
  private like({ own, itunesId }: Pick<RadioPodcast, 'own' | 'itunesId'>): Promise<Candidate[]> {
    if (own === null) {
      return itunesId === null
        ? Promise.resolve([])
        : this.similar(`applepodcasts:${itunesId}`, () => Promise.resolve(itunesId));
    }
    return this.similar(key(own), async () => itunesId ?? this.deps.source.itunesIdOf(own));
  }

  /** What the pool holds for `seed` while that is late enough, else what Apple says now, which it then holds. */
  private similar(seed: string, idOf: () => Promise<string | null>): Promise<Candidate[]> {
    const { db, source, now } = this.deps;
    const at = askedAt(db, 'podcasts', seed);
    if (at !== null && now() - at < ASK_AGAIN_MS) {
      return Promise.resolve(candidatesOf(db, 'podcasts', seed));
    }
    let asked = this.asking.get(seed);
    if (asked === undefined) {
      const ask = async () => {
        const id = await idOf();
        const found = id === null ? [] : await source.alsoLike(id);
        writeCandidates(db, 'podcasts', seed, found, now());
        return found;
      };
      asked = ask().finally(() => this.asking.delete(seed));
      this.asking.set(seed, asked);
      asked.catch(() => undefined);
    }
    return within(asked, APPLE_MS).catch((err: unknown) => {
      if (at === null) throw err;
      return candidatesOf(db, 'podcasts', seed);
    });
  }

  /** The episode a podcast gives now; null for none left, or none that plays. */
  private async episodeOf(
    podcast: RadioPodcast,
    { given, finished }: Asking,
  ): Promise<MediaRef | null> {
    const { db, audio, now } = this.deps;
    const isLeft = (id: string) => !given.has(key({ source: 'abs', id })) && !finished.has(id);
    if (podcast.own !== null) {
      const row = episodesInOrder(db, podcast.own.id).find(({ id }) => isLeft(id));
      return row === undefined ? null : { source: 'abs', id: row.id };
    }
    const feed = podcast.feedUrl === null ? null : await this.read(podcast.feedUrl);
    if (feed === null) return null;
    const episodes = feed.episodes.map((episode) => ({
      ...episode,
      id: feedEpisodeId(podcast.key, episode.guid),
    }));
    const left = together(episodes, storiesOf(episodes), ({ id }) => id).filter(({ id }) =>
      isLeft(id),
    );
    for (const { id, mime: said, ...episode } of left.slice(0, TRIES)) {
      const { audioUrl, duration } = episode;
      const measured = await audio
        .measured({ audioUrl, duration, mime: said })
        .catch((err: unknown) => {
          this.deps.log.warn({ err: reasonOf(err) }, 'a radio passed over an episode');
          return null;
        });
      if (measured === null) continue;
      rememberFeedEpisode(
        db,
        {
          ...episode,
          ...measured,
          id,
          podcastId: feedPodcastId(podcast.key),
          podcastTitle: podcast.title,
          feedUrl: podcast.feedUrl!,
          itunesId: podcast.itunesId,
          artUrl: podcast.art ?? feed.art,
        },
        now(),
      );
      return { source: 'abs', id };
    }
    return null;
  }

  private read(url: string): Promise<EpisodesFeed | null> {
    const { feed, now, log } = this.deps;
    const kept = this.feeds.get(url);
    if (kept !== undefined && now() - kept.at < FEED_KEPT_MS) return kept.read;
    const read = readEpisodes(feed, url, FEED_MS).catch((err: unknown) => {
      log.warn({ err: reasonOf(err) }, 'a radio could not read a feed');
      return null;
    });
    this.feeds.delete(url);
    this.feeds.set(url, { at: now(), read });
    const oldest = this.feeds.keys().next().value;
    if (this.feeds.size > MOST_FEEDS && oldest !== undefined) this.feeds.delete(oldest);
    return read;
  }
}
