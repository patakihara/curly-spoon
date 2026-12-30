/**
 * A person's runs (`store/runs.ts`) as their devices play: what follows an episode by them (`rules.ts`),
 * and which one a play starts, goes on with or moves.
 *
 * Play on an episode or a book, on its own, starts a run or goes on with one. What a queue comes to by
 * itself, by Next, Back or a jump, moves the run that leads there: an episode autoplay picked is the next
 * of its run, or the first of the one it starts. An episode that was queued moves a run only when it is
 * the next of it, so one put next, a playlist's, a digest's or one a radio picked makes none. A book always has one: it is
 * its place. One come to at its start, or played from a chapter, elsewhere than its run is starts another,
 * as starting it again does. A run before the latest goes on when it is picked on the title's page
 * (`earlierListens`), and is the latest from then on; the others keep their places.
 *
 * A book heard for ten minutes in one run joins the listening list, once in it.
 *
 * Whose it is counts, not on which device: only what is queued, what played there, and which run of a title
 * it is on, is a device's own.
 */
import type {
  EpisodeOrder,
  ItemListen,
  MediaRef,
  QueuePosition,
  PodcastSort,
} from '@auralis/schema';
import {
  type EpisodeSpan,
  episodeSpans,
  indexedRow,
  type PodcastSpans,
  type StoredRow,
} from '../libraryIndex/store.js';
import { arrivals, type Stories } from '../libraryIndex/parts.js';
import type { Db } from '../store/connection.js';
import { type Sorted, sortFor } from '../library/episodeSorts.js';
import { FINISHED_WITHIN_S } from '../store/heldProgress.js';
import type { QueueEntry, SessionItem, SessionValue } from '../store/listeningSessions.js';
import { getList, joinListeningList } from '../store/lists.js';
import { type FinishedTimes, finishedTimes } from '../store/played.js';
import {
  endedOn,
  endRuns,
  keepRun,
  openRunOn,
  openRuns,
  putOnRun,
  runById,
  runHere,
  type StoredRun,
} from '../store/runs.js';
import { keptIds } from '../store/youtube.js';
import type { Stand } from '../upstream/reach.js';
import {
  ahead,
  isBehind,
  playOn,
  resume,
  type Run,
  type Podcast,
  turned,
  type Went,
} from './rules.js';
import { queued } from '../store/queueEntries.js';

/** In which order the page of a podcast has its episodes. */
export type PodcastPage = {
  sort?: PodcastSort | undefined;
  /** What a random `sort` is made of; undefined from a player that does not say. */
  seed?: number | undefined;
};

const same = (a: MediaRef, b: MediaRef) => a.source === b.source && a.id === b.id;

/** A podcast with the person's runs of it, the latest first, as `rules.ts` takes them. */
interface Known {
  podcast: Podcast;
  runs: Run[];
  stored: StoredRun[];
}

/** Whether `run` was heard to the end of what it is on, `length` seconds long. */
export const isDone = (run: StoredRun, length: number | null, finishedAt = 0): boolean =>
  finishedAt > run.heardAt || (length !== null && run.ms >= (length - FINISHED_WITHIN_S) * 1000);

/** A place this near the end, in seconds, played to it: Play then starts over, and does not go on. */
export const ENDED_WITHIN_S = 2;

/** A podcast's run as `rules.ts` takes it, the episode it is on heard to its end when `done`. */
const asRun = (run: StoredRun, done: boolean): Run => ({
  id: run.id,
  at: run.episode!,
  direction: run.direction!,
  seed: run.seed,
  unplayedOnly: run.unplayedOnly,
  startedAt: run.startedAt,
  began: run.began!,
  done,
  seen: run.seen ?? run.heardAt,
  aside: run.aside && { from: run.aside.from, since: run.aside.since },
});

/**
 * What the rules below read of the store for a person, each thing once: made anew for one answer, or for
 * a batch of commands applied in one go. `deviceId` is the device what plays is on, for one that follows it, and
 * `chapters` a book's, by its id, as far as they are known to that.
 */
export class Reads {
  private times: FinishedTimes | null = null;
  private kept: ((episode: string) => string) | null = null;
  private readonly podcasts = new Map<string, PodcastSpans>();

  constructor(
    readonly db: Db,
    readonly userId: string,
    readonly deviceId: string | null = null,
    readonly chapters: (book: string) => readonly { start: number; end: number }[] | null = () =>
      null,
  ) {}

  /** When they last finished each thing they ever did, 0 where nothing says. */
  finished(): ReadonlyMap<string, number> {
    return this.finishedTimes().last;
  }

  /** When they first finished each of those. */
  firstFinished(): ReadonlyMap<string, number> {
    return this.finishedTimes().first;
  }

  private finishedTimes(): FinishedTimes {
    this.times ??= finishedTimes(this.db, this.userId);
    return this.times;
  }

  /** What an episode is known by for good. */
  readonly keptId = (episode: string): string => {
    this.kept ??= keptIds(this.db);
    return this.kept(episode);
  };

  /** Something may have been finished since. */
  finishedMore(): void {
    this.times = null;
  }

  /** A podcast's episodes, in both orders, and their stories. */
  episodes(podcastId: string): Readonly<PodcastSpans> {
    const read = this.podcasts.get(podcastId) ?? episodeSpans(this.db, podcastId);
    this.podcasts.set(podcastId, read);
    return read;
  }
}

/**
 * `episodes`, in `order`, with the one `run` is on where it stood, by when it came out: beside any of that
 * date, after them once it was heard to its end `done`, as one of them may be it, put there anew. The parts
 * of a story stand where the order comes to the first of them, and stay together.
 */
function withGone(
  episodes: readonly string[],
  dates: ReadonlyMap<string, number | null>,
  stories: Stories,
  order: EpisodeOrder,
  run: Pick<Run, 'at' | 'done'>,
  published: number,
): string[] {
  const isTwin = (id: string) => dates.get(id) === published;
  const placed = (id: string): number | null => {
    const its = (stories.get(id) ?? [id]).flatMap((part) => dates.get(part) ?? []);
    if (its.length === 0) return null;
    return order === 'oldest' ? Math.min(...its) : Math.max(...its);
  };
  const twin = run.done ? episodes.findLastIndex(isTwin) + 1 : episodes.findIndex(isTwin);
  const at = episodes.some(isTwin)
    ? twin
    : episodes.findIndex((id) => {
        const date = placed(id);
        return date === null || (order === 'oldest' ? date > published : date < published);
      });
  return episodes.toSpliced(at === -1 ? episodes.length : at, 0, run.at);
}

/** The order of a page that says `sort` and `seed`, where the person's own is `kept`. */
const pageOf = (sort: PodcastPage['sort'], seed: number | undefined, kept: Sorted): Sorted => {
  if (sort === undefined) return kept;
  if (sort !== 'random') return { sort, seed: null };
  return seed === undefined ? kept : { sort, seed };
};

/**
 * What is known of a podcast for a person, on the device `s` is of; none of `without` is ever picked. An
 * episode a run is on that the podcast no longer has keeps its place among the others, and is never picked.
 * Null for a podcast the index lacks.
 */
function known(
  reads: Reads,
  podcastId: string,
  s: SessionValue | null,
  { without, unknown, sort, seed }: Beyond & Pick<PodcastPage, 'sort' | 'seed'> = {},
): Known | null {
  const { db, userId } = reads;
  const row = indexedRow(db, 'abs', podcastId);
  if (row?.kind !== 'podcast') return null;
  const spans = reads.episodes(podcastId);
  const lengths = new Map(spans.oldest.map(({ id, duration }) => [id, duration]));
  const finished = reads.finished();
  const spoken = s?.queues.spoken;
  const held = spoken === undefined ? [] : [spoken.current, ...queued(spoken)];
  const stored = openRuns(db, userId, podcastId);
  const runs = stored.map((run) =>
    asRun(run, isDone(run, lengths.get(run.episode!) ?? null, finished.get(run.episode!))),
  );
  let [oldest, newest] = [spans.oldest, spans.newest].map((all) => all.map(({ id }) => id)) as [
    string[],
    string[],
  ];
  const dates = new Map(spans.oldest.map(({ id, publishedAt }) => [id, publishedAt]));
  const gone = new Set<string>();
  const places = runs.flatMap((run, n) => {
    const { published, aside } = stored[n]!;
    const on = { at: run.at, done: run.done, published };
    return aside === null ? [on] : [on, { at: aside.from, done: true, published: aside.published }];
  });
  for (const { published, ...run } of places) {
    if (lengths.has(run.at) || gone.has(run.at) || published === null) continue;
    gone.add(run.at);
    oldest = withGone(oldest, dates, spans.stories, 'oldest', run, published);
    newest = withGone(newest, dates, spans.stories, 'newest', run, published);
    dates.set(run.at, published);
  }
  const podcast: Podcast = {
    oldest,
    newest,
    stories: spans.stories,
    arrived: arrivals(spans.oldest.filter(({ id }) => unknown?.has(id) !== true)),
    keptId: reads.keptId,
    ...pageOf(sort, seed, sortFor(db, userId, row)),
    finished,
    firstFinished: reads.firstFinished(),
    passed: new Map(
      (s?.history ?? [])
        .filter((h) => h.queue === 'spoken' && h.skipped !== true)
        .map((h) => [h.ref.id, h.playedAt]),
    ),
    held: new Set([
      ...held.flatMap((item) => item?.ref.id ?? []),
      ...gone,
      ...(unknown ?? []),
      ...(without === undefined ? [] : spans.oldest.filter(without).map(({ id }) => id)),
    ]),
  };
  return { stored, runs: sort === undefined ? runs : turned(runs, podcast), podcast };
}

/** Whether a mix of the person's own runs, so no digest, keeps the spoken queue of `s` going and has `title`. */
const isMixed = ({ db, userId }: Reads, s: SessionValue, title: string): boolean => {
  const { going } = s.queues.spoken;
  const list = going?.kind === 'list' ? getList(db, userId, going.list) : null;
  return list?.kind === 'mix' && list.items.some(({ id }) => id === title);
};

/**
 * The runs of the podcast `id`, the latest first, but of those on one episode the one this device is on, as
 * what it tells of that episode is of that listen.
 */
function hereFirst({ db, deviceId }: Reads, id: string, { runs, stored }: Known): Run[] {
  const here = runHere(db, deviceId, id, stored);
  const own = runs.find((run) => run.id === here?.id);
  if (own === undefined) return runs;
  const at = runs.findIndex((run) => run.at === own.at);
  return runs.filter((run) => run !== own).toSpliced(at, 0, own);
}

/** What a reader knows beyond the store. */
export interface Beyond {
  without?: (episode: EpisodeSpan) => boolean;
  /** Episodes taken as not there yet: they came while something else was picked already. */
  unknown?: ReadonlySet<string>;
}

/**
 * The next `most` episodes that play by themselves after `after` on the device `s` is of, with the runs
 * as each plays: those of the podcast its queue keeps going with, else of the podcast `after` is of, or was
 * while its server had it. Null when no episode follows.
 */
export function episodesAhead(
  reads: Reads,
  s: SessionValue | null,
  after: MediaRef,
  most: number,
  now: number,
  beyond: Beyond = {},
): { podcast: string; steps: Went[] } | null {
  const { db, userId } = reads;
  const row = indexedRow(db, after.source, after.id);
  const spoken = s?.queues.spoken;
  const isGone = row === undefined && after.source === 'abs';
  const own = isGone
    ? (openRunOn(db, userId, after.id)?.title ?? null)
    : row?.kind === 'episode'
      ? row.parentId
      : null;
  const item = [...(spoken === undefined ? [] : queued(spoken)), spoken?.current].findLast(
    (one) => one != null && same(one.ref, after),
  );
  const played = item ?? s?.history.findLast(({ ref }) => same(ref, after));
  const going = s?.queueStyle === 'auralis' ? s.queues.spoken.going : null;
  const goes = going?.kind === 'podcast' ? going.ref.id : null;
  for (const podcast of new Set([goes, own])) {
    const of = podcast === null ? null : known(reads, podcast, s, beyond);
    if (of === null) continue;
    const runs = hereFirst(reads, podcast!, of);
    // One queued starts its run as it is put there: what is marked played meanwhile is passed over. A digest's
    // turn has no run of the person's, and what follows it is no relisten though it is finished by then.
    const first = played?.list === undefined ? undefined : of.podcast.firstFinished.get(after.id);
    const since = first === undefined ? item?.addedAt : Math.min(now, first - 1);
    const steps = ahead(runs, podcast === own ? after.id : null, of.podcast, most, now, {
      keepsGoing: podcast === goes,
      ...(since === undefined ? {} : { since }),
    });
    if (steps.length > 0) return { podcast: podcast!, steps };
  }
  return null;
}

/**
 * The next `most` episodes of a podcast on the listening list, as its latest run plays on, on the device `s`
 * is of: the one it is on while that is unfinished, then its next. None for one with nothing to play.
 */
export function podcastAhead(
  reads: Reads,
  s: SessionValue | null,
  podcastId: string,
  most: number,
  now: number,
  beyond: Beyond = {},
): Went[] {
  const of = known(reads, podcastId, s, beyond);
  return of === null ? [] : ahead(of.runs, null, of.podcast, most, now, { resumes: true });
}

/**
 * The episode Play on a podcast plays on the device `s` is of, on a page sorted as `page` says, else as the
 * person has it; null for a podcast with none, or no podcast.
 */
export function podcastPlays(
  reads: Reads,
  s: SessionValue,
  podcast: MediaRef,
  now: number,
  { sort, seed }: PodcastPage = {},
): MediaRef | null {
  const of = podcast.source === 'abs' ? known(reads, podcast.id, unheld(s), { sort, seed }) : null;
  const went = of === null ? null : resume(of.runs, of.podcast, now);
  return went === null ? null : { source: 'abs', id: went.episode };
}

/** `s` with nothing in its spoken queue: Play may name what waits there. */
export const unheld = (s: SessionValue): SessionValue => ({
  ...s,
  queues: {
    ...s.queues,
    spoken: { ...s.queues.spoken, current: null, user: [], context: null, line: [] },
  },
});

/**
 * How what plays now came to: Play on an item, on its podcast, from a place in it, or on several at once,
 * which makes no run; the listen a person picked, a run by its id or a `new` one; else the queue moved to it.
 */
export type Came = 'play' | 'podcast' | 'from' | 'several' | 'moved' | { listen: string };

/** Where it plays, when the session does not say yet. */
export interface Spot {
  chapter: number | null;
  ms: number;
}

/**
 * Notes in the person's runs that the device went from `before` to `after` at `at`.
 * `page` says how the podcast's page it was played on is sorted. True when a run changed.
 */
export function followPlay(
  reads: Reads,
  before: SessionValue,
  after: SessionValue,
  came: Came,
  at: number,
  spot?: Spot,
  page: PodcastPage = {},
): boolean {
  const { db } = reads;
  const { current: item, position } = after.queues.spoken;
  if (after.active !== 'spoken' || item === null) return false;
  if (item.list !== undefined || item.radio !== undefined) return false;
  const row = indexedRow(db, item.ref.source, item.ref.id);
  if (came === 'several') {
    // It plays from the latest's place, whichever this device was on.
    if (row?.kind === 'book' && reads.deviceId !== null) {
      putOnRun(db, reads.deviceId, row.id, null);
    }
    return false;
  }
  const { spoken: left } = before.queues;
  const ms = spot?.ms ?? position?.ms ?? null;
  if (row?.kind === 'book') {
    const chapter = spot === undefined ? (item.chapter ?? null) : spot.chapter;
    const groups = [left.current, item].map((one) => cameIn(after, one));
    return followBook(reads, row, left.current, { chapter, ms: ms ?? 0 }, came, at, {
      isPlaced: ms !== null,
      atStart: (chapter ?? 0) === 0 && item.replayOf === undefined,
      crosses: groups[0] !== groups[1] && !groups.includes(undefined),
    });
  }
  if (row?.kind !== 'episode' || row.parentId === null) return false;
  if (came === 'moved' && left.current !== null && same(left.current.ref, item.ref)) {
    return false;
  }
  const { sort, seed } = page;
  const isPicked = typeof came === 'object';
  const isAnew = came === 'podcast' || isPicked;
  const of = known(reads, row.parentId, isAnew ? unheld(before) : before, { sort, seed });
  if (of === null) return false;
  if (isPicked) {
    const run = runById(db, reads.userId, came.listen);
    if (run === null) return false;
    const others = of.stored.filter(({ id }) => id !== run.id);
    const went = goesOn(reads, of, run);
    // With nothing left its way, it plays where it is.
    const here = { ...asRun(run, false), at: row.id };
    const stays = { episode: row.id, runs: [here], ended: [] };
    const found = went?.episode === row.id ? went : stays;
    keep(reads, row, { went: found, stored: [run, ...others] }, ms, at);
    return true;
  }
  if (came === 'moved') {
    const found = movedTo(reads, before, after, row, of, at);
    if (found === null) return false;
    keep(reads, row, found, ms, at);
    return true;
  }
  const length = row.duration ?? Infinity;
  const isSamePlay =
    left.current?.itemId === item.itemId &&
    after.history.length === before.history.length &&
    ms !== null &&
    ms > 0 &&
    ms < (length - ENDED_WITHIN_S) * 1000;
  const shown = came === 'podcast' ? resume(of.runs, of.podcast, at) : null;
  const went =
    shown?.episode === row.id
      ? shown
      : playOn(of.runs, row.id, of.podcast, at, { goesOn: isSamePlay });
  // The one gone on with may be a run before the latest.
  if (sort !== undefined) went.runs = turned(went.runs, of.podcast);
  keep(reads, row, { went, stored: of.stored }, ms, at);
  return true;
}

/** The group an entry came with, one Back brought back that of its first play; undefined for none. */
const cameIn = ({ history }: SessionValue, item: SessionItem | null): string | undefined =>
  item?.replayOf === undefined
    ? item?.group
    : history.find(({ seq }) => seq === item.replayOf)?.group;

/** The chapter `ms` into a book is in, by its place among `chapters`; null for a book of none. */
export const chapterIn = (chapters: readonly { start: number }[], ms: number): number | null =>
  chapters.length === 0
    ? null
    : Math.max(
        0,
        chapters.findLastIndex(({ start }) => Math.floor(start * 1000) <= ms),
      );

/** Where a book's run is, from the start of the book: the start of a chapter it is only on. */
const placeOf = (
  { ms, chapter, span }: StoredRun,
  chapters: readonly { start: number }[] | null,
) => (ms > 0 ? ms : Math.ceil(((chapters?.[chapter ?? 0] ?? span)?.start ?? 0) * 1000));

/**
 * What going on with `run` of the podcast `of` plays: the episode it is on while it did not hear that to
 * the end itself, whatever other runs did since, else its next. Null with nothing left its way.
 */
function goesOn(reads: Reads, of: Known, run: StoredRun): Went | null {
  const length = reads.episodes(run.title).oldest.find(({ id }) => id === run.episode)?.duration;
  // It goes on from its own place, whatever came out since.
  const podcast = { ...of.podcast, arrived: new Map<string, number>() };
  const went = resume([asRun(run, isDone(run, length ?? null))], podcast, run.heardAt);
  return went?.runs[0]!.id === run.id ? went : null;
}

/** How long, in seconds, a listen is heard before it is one to go back to. */
const LISTEN_COUNTS_S = 60;

/** The most earlier listens a page lists. */
const LISTENS_SHOWN = 10;

/**
 * Whether anyone would look for `run` again. One of a podcast with nothing counted may be from before
 * listening was (migration 57), and then its place says so.
 */
const isHeard = ({ kind, listened, ms }: StoredRun): boolean =>
  listened >= LISTEN_COUNTS_S ||
  (kind === 'podcast' && listened === 0 && ms >= LISTEN_COUNTS_S * 1000);

/**
 * The person's listens of a book or a podcast before the latest, the one heard last first, each at what
 * going on with it plays. None heard for less than a minute, or with nothing left to play, and of a
 * podcast's on one episode the last alone. `chapters` are the book's, as shown.
 */
export function earlierListens(
  reads: Reads,
  title: StoredRow,
  chapters: readonly { title: string; start: number }[] = [],
): ItemListen[] {
  const { db, userId } = reads;
  const [latest, ...earlier] = openRuns(db, userId, title.id).filter(
    (run, n) => n === 0 || isHeard(run),
  );
  if (latest === undefined || earlier.length === 0) return [];
  if (title.kind === 'book') {
    return earlier
      .filter((run) => !isDone(run, title.duration))
      .slice(0, LISTENS_SHOWN)
      .map((run) => {
        const ms = placeOf(run, chapters);
        const chapter = chapterIn(chapters, ms);
        return {
          id: run.id,
          ref: { source: 'abs', id: title.id },
          ...(chapter === null ? {} : { chapter }),
          title: chapter === null ? null : chapters[chapter]!.title,
          position: ms / 1000,
          duration: title.duration,
          heardAt: run.heardAt,
        };
      });
  }
  const of = known(reads, title.id, null);
  if (of === null) return [];
  const on = new Set([latest.episode]);
  const listens = earlier.flatMap((run): ItemListen[] => {
    const went = goesOn(reads, of, run);
    const row = went === null ? undefined : indexedRow(db, 'abs', went.episode);
    if (row === undefined || on.has(row.id)) return [];
    on.add(row.id);
    return [
      {
        id: run.id,
        ref: { source: 'abs', id: row.id },
        title: row.title,
        position: row.id === run.episode ? run.ms / 1000 : 0,
        duration: row.duration,
        heardAt: run.heardAt,
      },
    ];
  });
  return listens.slice(0, LISTENS_SHOWN);
}

/** What a listen of a title plays on a device, and whether that is what it is on there already. */
export interface Picked {
  ref: MediaRef;
  ms: number;
  isOn: boolean;
}

/**
 * What the listen `id` of a book or a podcast plays: from its own place, whatever others have been to since,
 * or from the start of a book for a `new` one. `chapters` are the book's. Null for a listen that is not
 * the person's or not of that title, and a new one of a podcast, which begins with Play on an episode.
 */
export function listenPlays(
  reads: Reads,
  s: SessionValue,
  title: MediaRef,
  id: string,
  chapters: readonly { start: number }[] | null,
): Picked | null {
  const { db, userId, deviceId } = reads;
  const row = title.source === 'abs' ? indexedRow(db, 'abs', title.id) : undefined;
  if (id === 'new') return row?.kind === 'book' ? { ref: title, ms: 0, isOn: false } : null;
  const run = row === undefined ? null : runById(db, userId, id);
  if (run === null || run.title !== title.id) return null;
  const isOn = runHere(db, deviceId, title.id, [run]) !== undefined;
  if (run.kind === 'book') {
    return { ref: title, ms: isDone(run, row!.duration) ? 0 : placeOf(run, chapters), isOn };
  }
  const of = known(reads, title.id, unheld(s));
  const went = of && goesOn(reads, of, run);
  const episode = went?.episode ?? run.episode!;
  const ms = went !== null && episode === run.episode ? run.ms : 0;
  return { ref: { source: 'abs', id: episode }, ms, isOn };
}

/**
 * When a listen of `title` was picked on a device whose clock had it `at`: right after what was heard of
 * the title last, where that is only later as clocks differ.
 */
export function pickedAt({ db, userId }: Reads, title: MediaRef, at: number): number {
  const [latest] = openRuns(db, userId, title.id);
  return latest !== undefined && latest.heardAt >= at && isHereStill(latest, at)
    ? latest.heardAt + 1
    : at;
}

/**
 * Another listen of a book takes over at `at`: the latest is brought to where the person was `told` to be
 * since, as after listening in another app, or is that place alone where it was only ever heard there. With
 * that it counts as a listen to go back to, however little of it was heard here.
 */
export function leaveListen(
  { db, userId }: Reads,
  title: MediaRef,
  told: (QueuePosition & { finished: boolean }) | null,
  chapters: readonly { start: number }[] | null,
  at: number,
): void {
  const row = title.source === 'abs' ? indexedRow(db, 'abs', title.id) : undefined;
  if (row?.kind !== 'book') return;
  const [run] = openRuns(db, userId, row.id);
  const isNewer = told !== null && told.takenAt < at && told.takenAt > (run?.heardAt ?? 0);
  const place = isNewer
    ? {
        ms: told.finished ? Math.round((row.duration ?? 0) * 1000) : told.ms,
        heardAt: told.takenAt,
      }
    : run && { ms: placeOf(run, chapters), heardAt: run.heardAt };
  if (place === undefined || place.ms < LISTEN_COUNTS_S * 1000 || place.heardAt >= at) return;
  keepRun(db, userId, {
    ...(run ?? {
      id: null,
      kind: 'book',
      title: row.id,
      episode: null,
      published: null,
      began: null,
      direction: null,
      seed: null,
      unplayedOnly: false,
      listed: false,
      startedAt: place.heardAt,
      endedAt: null,
    }),
    ...place,
    chapter: chapters === null ? (run?.chapter ?? null) : chapterIn(chapters, place.ms),
    span: null,
    listened: Math.max(run?.listened ?? 0, LISTEN_COUNTS_S),
  });
}

/** The runs after a move, and those the store holds. */
interface Found {
  went: Went;
  stored: readonly StoredRun[];
}

/**
 * The runs once `s` went on to `episode` by itself, by Next, by Back or by a jump; null when that moves
 * none: it was queued, and is where no run is and none goes next.
 */
function movedTo(
  reads: Reads,
  s: SessionValue,
  after: SessionValue,
  episode: StoredRow,
  of: Known,
  at: number,
): Found | null {
  const { podcast, stored } = of;
  const runs = hereFirst(reads, episode.parentId!, of);
  const { current: left } = s.queues.spoken;
  const picks = s.autoplay.spoken;
  const item = after.queues.spoken.current!;
  const onto = (run: Run): Found => ({
    went: {
      episode: episode.id,
      runs: [{ ...run, at: episode.id }, ...runs.filter((other) => other !== run)],
      ended: [],
    },
    stored,
  });
  const line = queued(s.queues.spoken);
  const was = line.find(({ itemId }) => itemId === item.itemId);
  const isQueued = was !== undefined || line.some(({ ref }) => same(ref, item.ref));
  if (!isQueued && item.replayOf === undefined) {
    // Autoplay's: the runs go on as they did when it was picked, over those a jump passed. One after a
    // book is of a podcast on the listening list, and a mix's goes by its own podcast's runs alone.
    const from = isMixed(reads, after, episode.parentId!)
      ? undefined
      : (picks?.after.ref ?? left?.ref);
    const most = 1 + (picks?.picks.length ?? 0);
    const stepsTo = (beyond?: Beyond): Went[] => {
      const found = from === undefined ? null : episodesAhead(reads, s, from, most, at, beyond);
      const steps = found?.steps ?? podcastAhead(reads, s, episode.parentId!, most, at, beyond);
      return steps.slice(0, 1 + steps.findIndex((step) => step.episode === episode.id));
    };
    // What came since those were picked was not passed over.
    const isPicked = (id: string) => picks === null || picks.picks.some(({ ref }) => ref.id === id);
    const steps = stepsTo();
    const unknown = new Set(steps.flatMap((step) => (isPicked(step.episode) ? [] : step.episode)));
    unknown.delete(episode.id);
    const went = (unknown.size === 0 ? steps : stepsTo({ unknown })).at(-1);
    if (went !== undefined) return { went, stored };
  }
  const there = runs.find((run) => run.at === episode.id);
  if (there !== undefined) return onto(there);
  const leaves = runs.find((run) => run.at === left?.ref.id);
  if (item.replayOf !== undefined || was?.walk !== undefined) {
    // Back to where a run ended as another went on, that one is taken up again.
    const played = s.history.find(({ seq }) => seq === item.replayOf);
    const ended =
      played === undefined ? null : endedOn(reads.db, reads.userId, episode.id, played.playedAt);
    if (ended !== null) {
      return { ...onto(asRun(ended, false)), stored: [...stored, ended] };
    }
    return leaves === undefined ? null : onto(leaves);
  }
  if (isQueued) {
    const went = playOn(runs, episode.id, podcast, at);
    return went.runs[0]!.id === null ? null : { went, stored };
  }
  return leaves === undefined
    ? { went: playOn(runs, episode.id, podcast, at), stored }
    : onto(leaves);
}

/**
 * The person is done with `episode` of a podcast, however much of it they heard, and something else plays on
 * the device `s` is of: their latest run, while it is on that episode, moves on to its next. With none it
 * stays, heard to the end, and goes on once there is one; so does one going to older ones, whose next is
 * what comes out until then.
 */
export function endEpisode(reads: Reads, s: SessionValue, episode: StoredRow, at: number): void {
  const { db } = reads;
  const { spoken } = s.queues;
  // What plays now may be that next one.
  const without = { ...s, queues: { ...s.queues, spoken: { ...spoken, current: null } } };
  const of = known(reads, episode.parentId!, without);
  const [run] = of?.runs ?? [];
  if (of === null || run?.at !== episode.id || !isHereStill(of.stored[0]!, at)) return;
  const [went] = ahead([{ ...run, done: true }], null, of.podcast, 1, at);
  const waits = run.direction === 'older' && run.seed === null && episode.duration !== null;
  const isIts = !waits && went?.runs[0]!.id === run.id;
  const next = isIts ? indexedRow(db, 'abs', went.episode) : undefined;
  if (next !== undefined) keep(reads, next, { went: went!, stored: of.stored }, 0, at);
  else endHere(reads, of.stored[0]!, episode.duration, at);
}

/**
 * As `endEpisode`, of a chapter of a book, or of a book of none. `starts` is where each chapter does, in
 * seconds; null while they cannot be read, and then another is taken to follow.
 */
export function endChapter(
  reads: Reads,
  book: StoredRow,
  chapter: number | null,
  starts: readonly number[] | null,
  at: number,
): void {
  const { db, userId } = reads;
  const [run] = openRuns(db, userId, book.id);
  if (run === undefined || run.chapter !== chapter || !isHereStill(run, at)) return;
  const next = chapter === null ? undefined : starts === null ? run.ms / 1000 : starts[chapter + 1];
  if (next === undefined) return endHere(reads, run, book.duration, at);
  const heardAt = Math.max(run.heardAt, at);
  const ms = Math.ceil(next * 1000);
  keepRun(db, userId, { ...run, chapter: chapter! + 1, span: null, ms, heardAt });
}

/** How far a device's clock may be behind the server's, which dates what its plays report. */
const CLOCKS_DIFFER_MS = 5_000;

/** Whether a run was heard no later than `at`: past that, it was on another device, and stays there. */
const isHereStill = (run: StoredRun, at: number): boolean => run.heardAt <= at + CLOCKS_DIFFER_MS;

/** Puts `run` at the end of what it is on, `length` seconds long; one of no known length ends. */
function endHere({ db, userId }: Reads, run: StoredRun, length: number | null, at: number): void {
  if (length === null) endRuns(db, userId, [run.id], at);
  else {
    const ms = Math.round(length * 1000);
    keepRun(db, userId, { ...run, ms, heardAt: Math.max(run.heardAt, at) });
  }
}

/**
 * Where the person was left in an entry autoplay plays. In a chapter, the place of their latest run of the
 * book, while that is on it. In an episode, that of a run before the latest of its podcast, which takes over: the
 * run's own place, at `now` when the latest has been through the episode since, so its place there does not
 * stand. Null for an entry no such run is on, and one played from its start.
 */
export function placeLeft(
  reads: Reads,
  s: SessionValue,
  { ref: { source, id }, chapter }: QueueEntry,
  now: number,
): QueuePosition | null {
  const { db, userId } = reads;
  const row = source === 'abs' ? indexedRow(db, source, id) : undefined;
  if (row?.kind === 'book') {
    const [run] = openRuns(db, userId, id);
    // Heard since on another device, it is where that says.
    const isHere = run !== undefined && run.ms > 0 && run.heardAt <= now;
    return isHere &&
      run.chapter === (chapter ?? null) &&
      !isDone(run, row.duration, reads.finished().get(id))
      ? { ms: run.ms, takenAt: run.heardAt }
      : null;
  }
  if (row?.kind !== 'episode' || row.parentId === null) return null;
  const at = openRuns(db, userId, row.parentId).findIndex(({ episode }) => episode === id);
  const of = at < 1 ? null : known(reads, row.parentId, s);
  if (of === null || of.runs[at]!.done) return null;
  const { ms, heardAt } = of.stored[at]!;
  const isPassed = of.runs.slice(0, at).some((run) => isBehind(run, id, of.podcast));
  if (isPassed) return { ms, takenAt: now };
  // One it was only just started in says nothing of where the person was before.
  return ms === 0 ? null : { ms, takenAt: heardAt };
}

/**
 * Where their latest run has the person in a book, which may have moved on past what any player told of. Null
 * with no run, or one that names no place; `yields` to a place in the chapter it is only on, and not in yet.
 */
export function placeInRun(
  reads: Reads,
  bookId: string,
  chapters: readonly { start: number }[] | null,
): (Stand & { yields: (to: number) => boolean }) | null {
  const [run] = openRuns(reads.db, reads.userId, bookId);
  const book = run?.kind === 'book' ? indexedRow(reads.db, 'abs', bookId) : undefined;
  if (run === undefined || book === undefined) return null;
  const isInIt = (at: number) =>
    chapters !== null
      ? chapterIn(chapters, at) === run.chapter
      : run.span !== null &&
        at >= Math.floor(run.span.start * 1000) &&
        at < Math.floor(run.span.end * 1000);
  const yields = (to: number) => run.ms === 0 && isInIt(to);
  const ms = placeOf(run, chapters);
  if (ms === 0) return null;
  const isFinished = isDone(run, book.duration, reads.finished().get(book.id));
  const share = book.duration === null ? 0 : ms / 1000 / book.duration;
  return { ms, takenAt: run.heardAt, finished: isFinished, share, yields };
}

/** Keeps the run that went on, now on `episode` at `ms`, which this device is on, and ends those that ended. */
function keep(
  { db, userId, deviceId }: Reads,
  episode: StoredRow,
  { went, stored }: Found,
  ms: number | null,
  at: number,
): void {
  const [run] = went.runs;
  const was = stored.find(({ id }) => id === run!.id);
  const stays = was?.episode === episode.id && !run!.done;
  // One heard further on another device since stays there.
  const place = stays && at < was.heardAt ? was.ms : ms;
  const kept = keepRun(db, userId, {
    id: run!.id,
    kind: 'podcast',
    title: episode.parentId!,
    episode: episode.id,
    published: episode.publishedAt,
    began: run!.began,
    seen: run!.seen,
    aside: asideOf(db, run!.aside, was),
    chapter: null,
    ms: place ?? (stays ? was.ms : 0),
    direction: run!.direction,
    seed: run!.seed,
    unplayedOnly: run!.unplayedOnly,
    listened: was?.listened ?? 0,
    listed: false,
    startedAt: run!.startedAt,
    heardAt: latestOf(stored, run!.id, was, at),
    endedAt: null,
  });
  if (deviceId !== null) putOnRun(db, deviceId, episode.parentId!, kept);
  endRuns(db, userId, went.ended, at);
}

/** Where a run goes on down from, with when that came out, should its server no longer have it. */
function asideOf(db: Db, aside: Run['aside'], was: StoredRun | undefined): StoredRun['aside'] {
  if (aside === null) return null;
  const held = [
    { from: was?.episode, published: was?.published },
    { from: was?.aside?.from, published: was?.aside?.published },
  ].find(({ from }) => from === aside.from);
  const published = held?.published ?? indexedRow(db, 'abs', aside.from)?.publishedAt ?? null;
  return { ...aside, published };
}

/** When a run heard at `at` was last heard: past every other, unless one was heard later than that. */
function latestOf(
  stored: readonly StoredRun[],
  id: string | null,
  was: StoredRun | undefined,
  at: number,
): number {
  const others = Math.max(0, ...stored.filter((run) => run.id !== id).map((run) => run.heardAt));
  return Math.max(was?.heardAt ?? 0, at === others ? at + 1 : at);
}

/**
 * Keeps the book's run what plays now goes on with, or starts. One that `crosses` goes between two plays of
 * the book, by Back or Forward again, as between two listens of it.
 */
function followBook(
  reads: Reads,
  book: StoredRow,
  left: QueueEntry | null,
  { chapter, ms }: Spot,
  came: Came,
  at: number,
  { atStart, crosses, isPlaced }: { atStart: boolean; crosses: boolean; isPlaced: boolean },
): boolean {
  const { db, userId, deviceId } = reads;
  const stored = openRuns(db, userId, book.id);
  const [latest] = stored;
  /** What a Play goes on with: the latest run, or as it was then for one told late, from offline. */
  const last =
    latest === undefined || isHereStill(latest, at)
      ? latest
      : (runAt(
          stored,
          runHere(db, deviceId, book.id, stored),
          { chapter, ms: isPlaced ? ms : null },
          at,
        ) ?? latest);
  const inIt = left !== null && left.ref.source === book.source && left.ref.id === book.id;
  if (came === 'moved' && inIt && !crosses && (left.chapter ?? null) === chapter) return false;
  const done = last !== undefined && isDone(last, book.duration, reads.finished().get(book.id));
  /** Whether what plays now goes on with that run. */
  const goes = (run: StoredRun): boolean => {
    if (done) return false;
    // From its start again, though the run was past it: it was finished elsewhere.
    if (came === 'play' || came === 'podcast') return ms > 0 || run.ms === 0;
    // Moved on to from something else, past its start, it is the rest of what was playing.
    return run.chapter === chapter || (came === 'moved' && !atStart);
  };
  const goesWith = (): StoredRun | undefined => {
    if (typeof came === 'object') return runById(db, userId, came.listen) ?? undefined;
    if (came === 'moved' && inIt) {
      const here = runHere(db, deviceId, book.id, stored) ?? latest;
      if (crosses) return stored.find((run) => run !== here && run.chapter === chapter) ?? here;
      // Not on from where it was, but where another device has the latest: it takes that up.
      const follows = here?.chapter != null && here.chapter + 1 === chapter;
      return !follows && latest?.chapter === chapter ? latest : here;
    }
    return last !== undefined && goes(last) ? last : undefined;
  };
  const run = goesWith();
  const kept = keepRun(db, userId, {
    id: run?.id ?? null,
    kind: 'book',
    title: book.id,
    episode: null,
    published: null,
    began: null,
    // One heard further on another device since stays there.
    ...(run !== undefined && at < run.heardAt
      ? { chapter: run.chapter, span: run.span, ms: run.ms }
      : { chapter, span: reads.chapters(book.id)?.[chapter ?? -1] ?? null, ms }),
    direction: null,
    seed: null,
    unplayedOnly: false,
    listened: run?.listened ?? 0,
    listed: run?.listed ?? false,
    // A device that was away may tell late that it began the run first.
    startedAt: Math.min(run?.startedAt ?? at, at),
    heardAt: latestOf(stored, run?.id ?? null, run, at),
    endedAt: null,
  });
  if (deviceId !== null) putOnRun(db, deviceId, book.id, kept);
  if (done && run === undefined && at >= last.heardAt) endRuns(db, userId, [last.id], at);
  return true;
}

/** How long, in seconds, a book is heard in one run before it joins the listening list. */
export const LISTED_AFTER_S = 10 * 60;

/** How far listening may run ahead of the time there was for it, in seconds: clocks and trips differ. */
const LISTENED_SLACK_S = 2;

/**
 * Which of `runs`, the latest first, a device plays on in that is `from` a place: the one it is on, `here`,
 * unless it is nearer to where the latest is, which it then took up as another device left it. `at` a time
 * before others were heard, that is one begun by then and heard since, else the one last heard by then.
 */
function runAt(
  runs: readonly StoredRun[],
  here: StoredRun | undefined,
  from: { chapter: number | null; ms: number | null },
  at: number,
): StoredRun | undefined {
  const heardByThen = runs.find((run) => isHereStill(run, at));
  const heardSince = runs.find((run) => !isHereStill(run, at) && run.startedAt <= at);
  const latest = heardSince ?? heardByThen;
  const on = here ?? heardByThen ?? heardSince ?? runs[0];
  if (on === undefined || latest === undefined) return on;
  const off = ({ kind, chapter, ms }: StoredRun) =>
    // Only just moved on to its chapter, it says no place in the book; neither may the play.
    from.ms === null || (kind === 'book' && ms === 0 && chapter !== null && chapter > 0)
      ? chapter === from.chapter
        ? 0
        : Infinity
      : Math.abs(ms - from.ms);
  return off(latest) < off(on) ? latest : on;
}

/** Where a person was in an entry, `at` a time, and what they listened to up to then. */
export interface Hearing {
  entry: QueueEntry;
  ms: number;
  /** Seconds listened since the device told of it last. */
  listened: number;
  at: number;
  /** When the device told of it last, and when it began it, as far as is known. */
  since: readonly (number | null | undefined)[];
}

/**
 * Notes that a person was at a place in an entry, and what they listened to: in the run on that episode,
 * or of that book, their device is on, else the latest such, as `runAt` has it. What was heard before the
 * run was last heard adds only its seconds, and never more than there was time for. A book heard long enough
 * joins the listening list. True when that, or a book now finished or no longer so, changes what may follow
 * on any of their devices.
 */
export function hearRun(
  db: Db,
  { id: userId, deviceId }: { id: string; deviceId: string },
  { entry, ms, listened, at, since }: Hearing,
  now: number,
): boolean {
  if (entry.ref.source !== 'abs') return false;
  const row = indexedRow(db, 'abs', entry.ref.id);
  const title = row?.kind === 'episode' ? row.parentId : (row?.id ?? null);
  if (title === null) return false;
  const runs = openRuns(db, userId, title).filter(
    ({ kind, episode }) => kind === 'book' || episode === entry.ref.id,
  );
  const here = runHere(db, deviceId, title, runs);
  const from = { chapter: entry.chapter ?? null, ms: ms - listened * 1000 };
  const run = runAt(runs, here, from, at);
  if (run === undefined) return false;
  if (run !== here) putOnRun(db, deviceId, title, run.id);
  const isBook = run.kind === 'book';
  const span = run.chapter === from.chapter ? run.span : null;
  const place =
    at < run.heardAt ? {} : { ms, heardAt: at, ...(isBook ? { chapter: from.chapter, span } : {}) };
  const known = [...since, run.heardAt, run.startedAt];
  const last = Math.max(...known.filter((t) => t != null && t <= at).map(Number));
  const time = Number.isFinite(last) ? (at - last) / 1000 : 0;
  const total = run.listened + Math.max(0, Math.min(listened, time + LISTENED_SLACK_S));
  const joins =
    isBook &&
    !run.listed &&
    total >= LISTED_AFTER_S &&
    joinListeningList(db, userId, entry.ref, now);
  const heard = { ...run, ...place, listened: total, listed: run.listed || joins };
  keepRun(db, userId, heard);
  const length = row!.duration;
  return joins || (isBook && isDone(run, length) !== isDone(heard, length));
}
