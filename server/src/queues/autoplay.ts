/**
 * Autoplay: what a queue plays once it runs out, worked out ahead so a step never waits on an
 * upstream. `prepareAutoplay` works out each queue's picks, in order and at most `UPCOMING_PICKS`,
 * from the item they would follow (its last queued entry, else its current item, else its newest
 * play) and keeps them on the session, with music's radio run and when it ran; the engine's
 * `autoplay` is `storedAutoplay`, which only reads them, the first at a time. So what plays after a
 * long queue is known while it plays. A change to a session, a play's start and a progress report
 * work them out again only for a queue that is due (`autoplayDue`): what they follow changed, or the
 * last run is over `AUTOPLAY_STALE_MS` old. A tap that changes neither asks no upstream, and a pick is
 * never more than about two minutes stale while something plays. A pick keeps its id from run to run,
 * and none is a song or episode the queue already holds.
 *
 * The newest play your own queue follows is of your own: one played in
 * a digest's queue never moves your place, nor does an entry a jump passed over (`isOwnPlay`).
 *
 * Spoken: the coming turns of the mix that keeps the queue going (`lists/mixes.ts`), whatever autoplay's
 * switch says, and in a digest's queue those of the digest and nothing else. Else, in Auralis style, the next episodes of the show that keeps it going. Else, for an
 * episode, those the person's runs of its show go on to (`bookmarks.ts`), and for a book its next
 * chapters, then the first unfinished thing on their listening list (`lists/listening.ts`), then the first
 * unfinished book after it in its series, either book from where Play would start it. What they have finished
 * is read from Audiobookshelf as the person, and noted.
 *
 * Music: radio from music you own: Jellyfin's Instant Mix for the last track, read as the user, or through Auralis's own
 * Jellyfin key for someone with no Jellyfin account, as a household play is; skipping tracks that have
 * played or been passed over. The run is kept and played on until every track of it has played, then asked for again
 * for the track that played last. Where YouTube Music can play, its radio for that track joins the
 * mix, the two taking turns, owned first; after a song from YouTube Music, its radio alone. Either
 * failing is logged and leaves the other, and while streaming is unavailable no pick is a streamed
 * song.
 *
 * While a radio keeps music going, its songs are the picks instead, whatever the switch says and whatever the
 * queue holds last (`radioPicks`). That of an episode or a show does so in the spoken queue
 * (`podcastRadio/radio.ts`).
 *
 * An upstream that fails or times out leaves the queue with no pick for this step, logged; the
 * next pass asks again.
 *
 * Music autoplays nothing while its whole queue repeats, a radio included, nor does a queue whose switch is
 * off in the person's settings: any picks it still keeps go unread. After Clear nothing follows at all, a
 * mix's turns and a radio's songs included, until something is played or added there.
 */
import { type MediaRef, type QueueItem, type QueueType, UPCOMING_PICKS } from '@auralis/schema';
import { type AbsMe, libraryAccessSchema } from '../adapters/audiobookshelf/schemas.js';
import { INSTANT_MIX_LIMIT } from '../adapters/jellyfin/client.js';
import type { IndexItem } from '../adapters/jellyfin/schemas.js';
import { trackHeldFor } from '../music/catalogue.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { type Chapters, type Knows, listAhead, placeIn } from '../lists/listening.js';
import { mixAhead, mixGoing, type Titles } from '../lists/mixes.js';
import type { Db } from '../store/connection.js';
import type {
  AutoplayPicks,
  Going,
  QueueEntry,
  SessionPlay,
  SessionValue,
  SpokenRun,
} from '../store/listening.js';
import type { Expansion } from './engine.js';
import { queued } from './engine.js';
import { laterInSeries } from './next.js';
import { episodesAhead, Reads } from './bookmarks.js';
import { listeningList, type StoredList } from '../store/lists.js';
import { type Finished, keepPlayed } from '../store/played.js';
import { openRuns } from '../store/runs.js';
import { finishedIn } from '../upstream/reach.js';

export interface AutoplayDeps {
  /** The library index. */
  db: Db;
  /** Whose session it is: a show goes on by their runs of it. */
  userId: string;
  /** The engine's index lookup, for a book's chapters. */
  expand(ref: MediaRef): Expansion | null;
  /** Reads the chapters of these books, for `books` and `expand`. */
  read(books: readonly MediaRef[]): Promise<void>;
  books: Chapters;
  /** How the titles of a mix stand for the person now, the chapters of its books read by then; never fails. */
  titles(mix: StoredList): Promise<Titles>;
  /** Audiobookshelf as the user, for what they have finished. */
  abs: { getMe(): Promise<AbsMe> };
  /** When they were where Audiobookshelf's progress on a book, of `lastUpdate`, has them. */
  madeAt(book: MediaRef, lastUpdate: number): number;
  /** Auralis has an Audiobookshelf account of its own, which plays what the person's does not reach. */
  household?: boolean;
  /** Jellyfin as the user, or Auralis's own for someone with no account, for Instant Mix. */
  jellyfin: { getInstantMix(itemId: string, limit: number): Promise<IndexItem[]> };
  log: { warn(detail: object, message: string): void };
  now(): number;
  newId(): string;
  /** YouTube Music's radio, when the server has it. */
  ytmusic?: AutoplayRadio;
  /** What the radio of an episode or a show plays, when the server has one. */
  spokenRadio?: SpokenRadio;
}

export interface SpokenRadio {
  /**
   * The next episodes of the radio of `seed`, at most `most`, and its run from now on, which is `run` so
   * far. None is among those `held` has, nor those `played`; once all it can reach was given it comes round
   * again, and only what was played since then is left out. It may find only some of them, soon; asked again
   * it finds more.
   */
  next(asked: {
    userId: string;
    seed: MediaRef;
    run: SpokenRun | null;
    held: ReadonlySet<string>;
    /** What this device has played, and when. */
    played: readonly { key: string; at: number }[];
    most: number;
    /** What the person finished on Audiobookshelf. */
    finished: () => Promise<readonly Finished[]>;
  }): Promise<{ episodes: MediaRef[]; run: SpokenRun | null }>;
}

export interface AutoplayRadio {
  /** Whether a streamed song can play now. */
  available(): boolean;
  /** The radio after a song, the song itself left out; one the household holds as Jellyfin's. */
  radio(id: string): Promise<MediaRef[]>;
  /** The song that is this Jellyfin track, when YouTube Music has it. */
  seedFor(jellyfinId: string): Promise<string | null>;
}

/** How old the last autoplay run may get before a progress report runs it again. */
export const AUTOPLAY_STALE_MS = 2 * 60_000;

/** True when autoplay has never run for the session, or last ran over two minutes before `now`. */
export function autoplayStale(session: SessionValue, now: number): boolean {
  return session.autoplayAt === null || now - session.autoplayAt > AUTOPLAY_STALE_MS;
}

const QUEUES: readonly QueueType[] = ['music', 'spoken'];

const key = (ref: MediaRef) => `${ref.source}:${ref.id}`;

const entryOf = (item: QueueEntry): QueueEntry => ({
  ref: item.ref,
  ...(item.chapter === undefined ? {} : { chapter: item.chapter }),
});

const sameEntry = (a: QueueEntry, b: QueueEntry) =>
  key(a.ref) === key(b.ref) && (a.chapter ?? null) === (b.chapter ?? null);

/** Whether `going`, what keeps the spoken queue going, does so whatever its autoplay switch says. */
export const goesByItself = (going: Going | null): boolean =>
  going?.kind === 'list' || going?.kind === 'radio';

/**
 * Whether `queue` never runs on into autoplay: a cleared one; one switched off, unless a mix, a digest or a
 * radio, which a person started, keeps it going; and music while it all repeats.
 */
export const autoplaysNothing = (queue: QueueType, s: SessionValue): boolean =>
  s.queues[queue].cleared === true ||
  (queue === 'music'
    ? s.repeat === 'queue' || (!s.autoplayOn.music && s.queues.music.going?.kind !== 'radio')
    : !s.autoplayOn.spoken && !goesByItself(s.queues.spoken.going));

/**
 * Whether `play` is your own: any play but one of a digest's, one a radio picked, or one passed over. A digest
 * marks what it plays played, but neither moves your place in a show; Up next and autoplay find that place by these.
 */
export const isOwnPlay = (play: SessionPlay): boolean =>
  play.list === undefined && play.radio !== true && play.skipped !== true;

/** The newest play on `queue`: of your own, or while a digest's stands in for it or a radio plays, any. */
function newestPlay(s: SessionValue, queue: QueueType): SessionPlay | undefined {
  const isDigest =
    queue === 'spoken' && (s.spokenDigest !== null || s.queues.spoken.going?.kind === 'radio');
  return s.history.findLast(
    (play) => play.queue === queue && (isDigest ? play.skipped !== true : isOwnPlay(play)),
  );
}

/**
 * The entry autoplay on `queue` follows: the last one queued, else its current item, else its newest
 * play. One waiting to be called over plays before those, so it is that only with neither. Null when the
 * queue has never held or played any.
 */
export function followed(s: SessionValue, queue: QueueType): QueueEntry | null {
  const q = s.queues[queue];
  const line = queued(q);
  const item =
    line.findLast(({ called }) => !called) ?? q.current ?? line.at(-1) ?? newestPlay(s, queue);
  return item === undefined ? null : entryOf(item);
}

/** The queues whose picks no longer follow in `after` what they followed in `before`. */
export const followedMoved = (before: SessionValue, after: SessionValue): QueueType[] =>
  QUEUES.filter((queue) => {
    const [was, is] = [followed(before, queue), followed(after, queue)];
    return was === null || is === null ? was !== is : !sameEntry(was, is);
  });

/**
 * The queues whose picks are to be worked out now: both once the last run is stale, else each that
 * keeps none for the entry it follows, as when the last try failed.
 */
export function autoplayDue(s: SessionValue, now: number): readonly QueueType[] {
  if (autoplayStale(s, now)) return QUEUES;
  return QUEUES.filter((queue) => {
    const after = autoplaysNothing(queue, s) ? null : followed(s, queue);
    const kept = s.autoplay[queue];
    return after !== null && (kept === null || !sameEntry(kept.after, after));
  });
}

/**
 * Works out the autoplay picks of `queues` and keeps them on the session, with music's radio run
 * and, when it worked out every queue's, when it ran.
 */
export async function prepareAutoplay(
  session: SessionValue,
  deps: AutoplayDeps,
  queues: readonly QueueType[] = QUEUES,
): Promise<SessionValue> {
  const s = structuredClone(session);
  // Always worked out afresh, even for the same item: another device may have finished an
  // episode or book since. Both queues read their upstreams at once, so a hang costs one timeout.
  await Promise.all(
    queues.map(async (queue) => {
      const after = autoplaysNothing(queue, s) ? null : followed(s, queue);
      if (after === null) {
        s.autoplay[queue] = null;
        return;
      }
      try {
        const next =
          queue === 'music' ? await musicPicks(s, after, deps) : await spokenPicks(s, after, deps);
        s.autoplay[queue] = { after, picks: asPicks(next, session.autoplay[queue], deps) };
      } catch (err) {
        deps.log.warn({ err, queue }, `autoplay has nothing for the ${queue} queue this time`);
        s.autoplay[queue] = null;
      }
    }),
  );
  if (QUEUES.every((queue) => queues.includes(queue))) s.autoplayAt = deps.now();
  return s;
}

/** `entries` as picks: one kept before keeps its id, so a player's list still names it. */
export function asPicks(
  entries: readonly QueueEntry[],
  before: AutoplayPicks | null,
  deps: Pick<AutoplayDeps, 'newId'>,
): QueueItem[] {
  const ids = [...(before?.picks ?? [])];
  return entries.slice(0, UPCOMING_PICKS).map((entry) => {
    const at = ids.findIndex((pick) => sameEntry(pick, entry));
    const [kept] = at === -1 ? [] : ids.splice(at, 1);
    return { itemId: kept?.itemId ?? deps.newId(), ...entryOf(entry) };
  });
}

/**
 * The engine's autoplay: the first pick kept for `queue`, when they were worked out for the entry
 * that just `ended` there (with none, its newest play). Never reads an upstream.
 */
export function storedAutoplay(
  queue: QueueType,
  session: SessionValue,
  ended: QueueEntry | null = null,
): QueueItem | null {
  if (autoplaysNothing(queue, session) || !autoplayKept(queue, session, ended)) return null;
  return session.autoplay[queue]?.picks[0] ?? null;
}

/**
 * True when the session keeps picks for `queue` worked out for the entry that just `ended` there
 * (with none, its newest play), even ones saying nothing follows, or `queue` autoplays nothing;
 * false when they are yet to be worked out.
 */
export function autoplayKept(
  queue: QueueType,
  session: SessionValue,
  ended: QueueEntry | null = null,
): boolean {
  if (autoplaysNothing(queue, session)) return true;
  const kept = session.autoplay[queue];
  const last = ended ?? newestPlay(session, queue);
  return kept !== null && last !== undefined && sameEntry(kept.after, last);
}

/**
 * What plays once `queue` runs out, in order, as the session keeps it: the picks worked out for the
 * entry the queue follows now; none when it keeps none for that entry, or nothing follows it. Never
 * reads an upstream.
 */
export function pendingPicks(queue: QueueType, session: SessionValue): readonly QueueItem[] {
  if (autoplaysNothing(queue, session)) return [];
  const kept = session.autoplay[queue];
  const after = followed(session, queue);
  return kept !== null && after !== null && sameEntry(kept.after, after) ? kept.picks : [];
}

/** The items `queue` holds: its current one and those queued. */
const held = (s: SessionValue, queue: QueueType): string[] =>
  [s.queues[queue].current, ...queued(s.queues[queue])].flatMap((item) =>
    item === null ? [] : [key(item.ref)],
  );

/**
 * What follows by the mix that keeps going, else by the show that does, or the show's runs; else the
 * book's rest, the listening list, or the next book of its series.
 */
async function spokenPicks(
  s: SessionValue,
  after: QueueEntry,
  deps: AutoplayDeps,
): Promise<QueueEntry[]> {
  const { db, userId } = deps;
  const { going: by } = s.queues.spoken;
  if (by?.kind === 'radio') return spokenRadioPicks(s, by.ref, after, deps);
  const going = mixGoing(new Reads(db, userId), s);
  const titles = going === null ? null : await deps.titles(going);
  // Read again, as reading its titles brings In Progress up to date.
  const reads = new Reads(db, userId);
  const mix = mixGoing(reads, s);
  const turns =
    mix === null || titles === null
      ? []
      : mixAhead(reads, s, mix, UPCOMING_PICKS, deps.now(), titles);
  // With nothing left in a mix, only what the switch allows follows, and after a digest nothing.
  if (turns.length > 0 || s.spokenDigest !== null || !s.autoplayOn.spoken) return turns;
  const row = indexedRow(db, after.ref.source, after.ref.id);
  const goes = s.queueStyle === 'auralis' && s.queues.spoken.going?.kind === 'show';
  // An episode its server no longer has may still be where a run of its show is.
  const isGone = row === undefined && after.ref.source === 'abs';
  if (row?.kind === 'episode' || isGone || goes) {
    const { mediaProgress } = await deps.abs.getMe();
    // Noted, so that a run moved by the pick later goes the way it was picked.
    keepPlayed(db, userId, 'abs', finishedIn(mediaProgress));
    const ahead = episodesAhead(new Reads(db, userId), s, after.ref, UPCOMING_PICKS, deps.now());
    if (ahead !== null) {
      return ahead.steps.map(({ episode }) => ({ ref: { source: 'abs', id: episode } }));
    }
  }
  const chapters = deps.expand(after.ref)?.entries ?? [];
  const at = chapters.findIndex((e) => sameEntry(e, after));
  const rest = at === -1 ? [] : chapters.slice(at + 1);
  if (rest.length > 0) return rest;
  if (row?.kind !== 'book') return [];
  return (await listPicks(s, after.ref, deps)) ?? nextBook(row, deps);
}

/** The next episodes of the radio of `seed`: none in the queue, or played on this device since. */
async function spokenRadioPicks(
  s: SessionValue,
  seed: MediaRef,
  after: QueueEntry,
  { spokenRadio, userId, abs }: AutoplayDeps,
): Promise<QueueEntry[]> {
  if (spokenRadio === undefined) return [];
  const { episodes, run } = await spokenRadio.next({
    userId,
    seed,
    run: s.spokenRadio,
    held: new Set([key(after.ref), ...held(s, 'spoken')]),
    played: s.history.map(({ ref, playedAt }) => ({ key: key(ref), at: playedAt })),
    most: UPCOMING_PICKS,
    finished: async () => finishedIn((await abs.getMe()).mediaProgress),
  });
  s.spokenRadio = run;
  return episodes.map((ref) => ({ ref }));
}

/** What the person's own account says of them, and what else Auralis's plays for them. */
function knownOf(me: AbsMe, { household, madeAt, books }: AutoplayDeps): Knows {
  const access = libraryAccessSchema.safeParse(me).data;
  return {
    plays: ({ libraryId }) =>
      household === true ||
      access === undefined ||
      access.permissions.accessAllLibraries ||
      access.librariesAccessible.includes(libraryId ?? ''),
    books,
    stands: ({ source, id }) => {
      const own = me.mediaProgress.find((p) => (p.episodeId ?? p.libraryItemId) === id);
      if (own === undefined) return null;
      const { currentTime, lastUpdate = 0, isFinished } = own;
      const takenAt = madeAt({ source, id }, lastUpdate);
      return { ms: Math.round(currentTime * 1000), takenAt, finished: isFinished };
    },
  };
}

/** What the person's listening list plays after the book `ended`; null when nothing on it is left. */
async function listPicks(
  s: SessionValue,
  ended: MediaRef,
  deps: AutoplayDeps,
): Promise<QueueEntry[] | null> {
  const { db, userId } = deps;
  const list = listeningList(db, userId);
  if (list === null) return null;
  // One a Next only moved on in is at the start of a chapter.
  await deps.read(list.items.filter(({ id }) => openRuns(db, userId, id)[0]?.ms === 0));
  const me = await deps.abs.getMe();
  const finished = finishedIn(me.mediaProgress);
  const reads = new Reads(db, userId, finished);
  const listed = listAhead(reads, s, ended, UPCOMING_PICKS, deps.now(), knownOf(me, deps));
  if (listed === null) return null;
  // Noted, so that a run moved by the pick later goes the way it was picked.
  keepPlayed(db, userId, 'abs', finished);
  if ('episodes' in listed) return listed.episodes.map((id) => ({ ref: { source: 'abs', id } }));
  const ref: MediaRef = { source: listed.book.source, id: listed.book.id };
  await deps.read([ref]);
  return entriesFrom(ref, listed.ms, deps);
}

/** A book's entries from the one `ms` from its start on. */
const entriesFrom = (book: MediaRef, ms: number, { expand, books }: AutoplayDeps): QueueEntry[] =>
  (expand(book)?.entries ?? []).slice(books.at(book, ms).index);

/**
 * `session` with autoplay's picks for its spoken queue, when they are chapters, `entry` among them
 * under its own id, and yet to be worked out: a player that was offline moved on to one in the same
 * batch as the change they follow. A book's own chapters need no upstream; which book follows its
 * last one does, and there the player's word for it is taken. Null when that is not how it plays.
 */
export function bookPicked(
  session: SessionValue,
  entry: QueueItem,
  deps: Pick<AutoplayDeps, 'expand' | 'newId'>,
): SessionValue | null {
  const after = followed(session, 'spoken');
  const kept = session.autoplay.spoken;
  if (autoplaysNothing('spoken', session) || after === null) return null;
  if (kept !== null && sameEntry(kept.after, after)) return null;
  const chaptersOf = (ref: MediaRef) => {
    const item = deps.expand(ref);
    return item?.kind === 'book' ? item.entries : [];
  };
  const chapters = chaptersOf(after.ref);
  const at = chapters.findIndex((e) => sameEntry(e, after));
  if (at === -1) return null;
  const rest = chapters.slice(at + 1);
  const next = chaptersOf(entry.ref);
  // Another book plays from where the person was in it.
  const from = Math.max(
    0,
    next.findIndex((e) => sameEntry(e, entry)),
  );
  const picks = (rest.length > 0 ? rest : next.slice(from))
    .slice(0, UPCOMING_PICKS)
    .map((e) => ({ itemId: sameEntry(e, entry) ? entry.itemId : deps.newId(), ...entryOf(e) }));
  if (!picks.some(({ itemId }) => itemId === entry.itemId)) return null;
  return { ...session, autoplay: { ...session.autoplay, spoken: { after, picks } } };
}

async function nextBook(book: StoredRow, deps: AutoplayDeps): Promise<QueueEntry[]> {
  const { db, userId } = deps;
  let known: Promise<{ reads: Reads; knows: Knows }> | undefined;
  const placeOf = async (b: StoredRow) => {
    known ??= deps.abs.getMe().then((me) => ({
      reads: new Reads(db, userId, finishedIn(me.mediaProgress)),
      knows: knownOf(me, deps),
    }));
    const { reads, knows } = await known;
    return placeIn(reads, b, knows);
  };
  const refOf = ({ source, id }: StoredRow): MediaRef => ({ source, id });
  // A book with no chapters to play counts as done too, so the series rolls on past it.
  const next = await laterInSeries(
    db,
    book,
    async (b) => (await placeOf(b)) === null || (deps.expand(refOf(b))?.entries ?? []).length === 0,
  );
  return next === null ? [] : entriesFrom(refOf(next), (await placeOf(next)) ?? 0, deps);
}

async function musicPicks(
  s: SessionValue,
  after: QueueEntry,
  deps: AutoplayDeps,
): Promise<QueueEntry[]> {
  const { going } = s.queues.music;
  if (going?.kind === 'radio') return radioPicks(s, going.ref, after, deps);
  const run = s.radio;
  const onRadio =
    run !== null &&
    (key(run.seed) === key(after.ref) || run.tracks.some((t) => key(t) === key(after.ref)));
  // Decision (M1.queue): a song a jump passed over is not offered again: jumping to autoplay's
  // third pick would otherwise be followed by its first two.
  const heard = new Set([key(after.ref), ...s.history.map((h) => key(h.ref)), ...held(s, 'music')]);
  const streaming = deps.ytmusic?.available() === true;
  const playable = (t: MediaRef) => t.source !== 'ytmusic' || streaming;
  const entries = (refs: readonly MediaRef[]) =>
    refs
      .filter((t, at) => !heard.has(key(t)) && refs.findIndex((u) => key(u) === key(t)) === at)
      .map((ref) => ({ ref }));
  const left = onRadio ? entries(run.tracks.filter(playable)) : [];
  if (left.length > 0) return left;
  let tracks: MediaRef[];
  if (after.ref.source === 'ytmusic') {
    if (!streaming) return [];
    tracks = await deps.ytmusic!.radio(after.ref.id);
  } else if (after.ref.source === 'jellyfin') {
    tracks = await joinedRadio(after.ref, streaming, deps);
  } else {
    return [];
  }
  const next = entries(tracks);
  // A run with nothing left to play is not kept, so the next pass asks again.
  s.radio = next.length === 0 ? null : { seed: after.ref, tracks };
  return next;
}

/**
 * The songs the radio of `seed` goes on with once all that music holds has played. Its run plays to its
 * end, then one is asked for after the last of its songs that played, else after `seed`, for songs not heard
 * yet. With none, those they name come round again, the one heard longest ago first, and what was picked of
 * them stays picked until it has played. None only when no source names a song, and it throws when none
 * answered.
 */
async function radioPicks(
  s: SessionValue,
  seed: MediaRef,
  after: QueueEntry,
  deps: AutoplayDeps,
): Promise<QueueEntry[]> {
  const streaming = deps.ytmusic?.available() === true;
  const waits = new Set([key(after.ref), ...held(s, 'music')]);
  const playable = (t: MediaRef) => (t.source !== 'ytmusic' || streaming) && !waits.has(key(t));
  /** When each song was last heard, or passed over. */
  const heard = new Map(s.history.map(({ ref, seq }) => [key(ref), seq]));
  const isNew = (t: MediaRef) => playable(t) && !heard.has(key(t));
  const entries = (refs: readonly MediaRef[]) => refs.map((ref) => ({ ref }));
  const left = (s.radio?.tracks ?? []).filter(isNew);
  if (left.length > 0) return entries(left);

  const last = lastOfRadio(s) ?? { ref: seed, seq: -1 };
  // Heard again since, as on an album played in between, one has had its turn.
  const round = (s.autoplay.music?.picks ?? []).filter(
    ({ ref }) => playable(ref) && (heard.get(key(ref)) ?? -1) < last.seq,
  );
  if (round.length > 0) return round;

  const named = new Map<string, MediaRef>();
  let failed: unknown;
  for (const from of key(last.ref) === key(seed) ? [seed] : [last.ref, seed]) {
    try {
      const tracks = await joinedRadio(from, streaming, deps);
      const fresh = tracks.filter(isNew);
      if (fresh.length > 0) {
        s.radio = { seed: from, tracks: fresh };
        return entries(fresh);
      }
      for (const track of tracks) named.set(key(track), track);
    } catch (err) {
      deps.log.warn({ err, from }, 'a radio had no answer for one of its songs');
      failed = err;
    }
  }
  if (named.size === 0) {
    if (failed !== undefined) throw failed;
    return [];
  }
  named.set(key(seed), seed);
  const again = [...named.values()]
    .filter(playable)
    .sort((a, b) => (heard.get(key(a)) ?? -1) - (heard.get(key(b)) ?? -1));
  if (again.length > 0) s.radio = { seed: last.ref, tracks: again };
  return entries(again);
}

/**
 * The last song of the radio's run that played, or plays, and when; null for none yet. One that came with
 * an album or a list is that one's.
 */
function lastOfRadio({
  queues,
  history,
  radio,
}: SessionValue): { ref: MediaRef; seq: number } | null {
  if (radio === null) return null;
  const its = new Set([radio.seed, ...radio.tracks].map(key));
  const isIts = ({ ref, group }: QueueEntry & { group?: string }) =>
    group === undefined && its.has(key(ref));
  const { current } = queues.music;
  if (current !== null && isIts(current)) return { ref: current.ref, seq: Infinity };
  return history.findLast((play) => play.skipped !== true && isIts(play)) ?? null;
}

/**
 * Instant Mix through Auralis's own Jellyfin key, kept to the tracks the library index holds: only
 * those play for someone with no Jellyfin account, as every household play does.
 */
export function indexedMix(jellyfin: AutoplayDeps['jellyfin'], db: Db): AutoplayDeps['jellyfin'] {
  return {
    getInstantMix: async (itemId, limit) =>
      (await jellyfin.getInstantMix(itemId, limit)).filter(
        (t) => indexedRow(db, 'jellyfin', t.Id) !== undefined,
      ),
  };
}

/**
 * Instant Mix and YouTube Music's radio for a song, taking turns, owned first and each once. The
 * latter alone for a song from there the household is not known to hold.
 */
async function joinedRadio(
  song: MediaRef,
  streaming: boolean,
  deps: AutoplayDeps,
): Promise<MediaRef[]> {
  const track = song.source === 'ytmusic' ? trackHeldFor(deps.db, song.id) : song.id;
  if (track === null) return streaming ? radioFor(song, deps.ytmusic!) : [];
  const [mix, radio] = await Promise.allSettled([
    deps.jellyfin.getInstantMix(track, INSTANT_MIX_LIMIT),
    streaming ? radioFor(song, deps.ytmusic!) : [],
  ]);
  if (radio.status === 'rejected') {
    deps.log.warn({ err: radio.reason as unknown }, 'radio from YouTube Music failed');
  }
  const streamed = radio.status === 'fulfilled' ? radio.value : [];
  if (mix.status === 'rejected') {
    if (streamed.length === 0) throw mix.reason;
    deps.log.warn({ err: mix.reason as unknown }, 'Instant Mix failed');
  }
  const owned =
    mix.status === 'fulfilled'
      ? mix.value
          // Instant Mix begins with the song asked for, which here plays from YouTube Music.
          .filter((t) => song.source === 'jellyfin' || t.Id !== track)
          .map((t): MediaRef => ({ source: 'jellyfin', id: t.Id }))
      : [];
  const seen = new Set<string>();
  const joined: MediaRef[] = [];
  for (let at = 0; at < Math.max(owned.length, streamed.length); at += 1) {
    for (const ref of [owned[at], streamed[at]]) {
      if (ref === undefined || seen.has(key(ref))) continue;
      seen.add(key(ref));
      joined.push(ref);
    }
  }
  return joined;
}

async function radioFor(song: MediaRef, ytmusic: AutoplayRadio): Promise<MediaRef[]> {
  const seed = song.source === 'ytmusic' ? song.id : await ytmusic.seedFor(song.id);
  return seed === null ? [] : ytmusic.radio(seed);
}
