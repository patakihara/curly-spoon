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
 * The newest play a queue follows is of your own: one played in
 * a digest's queue never moves your place, nor does an entry a jump passed over (`ownPlays`).
 *
 * Spoken: the next chapter of the book, then the first unfinished book after it in its series;
 * for an episode, the first episode after it in the order the person chose for its show, else the
 * show's own (older to newer for serial shows, newer to older for episodic and unknown ones), that
 * is neither finished nor played in this session; nothing when none is left after it. Finished means finished on Audiobookshelf,
 * read as the user.
 *
 * Music: the rest of the album the queue plays from, by disc and position, then radio from music
 * you own: Jellyfin's Instant Mix for the last track, read as the user, or through Auralis's own
 * Jellyfin key for someone with no Jellyfin account, as a household play is; skipping tracks that have
 * played or been passed over. The run is kept and played on until every track of it has played, then asked for again
 * for the track that played last. Where YouTube Music can play, its radio for that track joins the
 * mix, the two taking turns, owned first; after a song from YouTube Music, its radio alone. Either
 * failing is logged and leaves the other, and while streaming is unavailable no pick is a streamed
 * song.
 *
 * An upstream that fails or times out leaves the queue with no pick for this step, logged; the
 * next pass asks again.
 *
 * A digest's queue autoplays nothing: it already holds all of the digest's episodes, so when it
 * runs out it stops, with nothing to wait for. Nor does music while its whole queue repeats, nor a
 * queue whose switch is off in the person's settings: any picks it still keeps go unread.
 */
import { type MediaRef, type QueueItem, type QueueType, UPCOMING_PICKS } from '@auralis/schema';
import type { AbsMe } from '../adapters/audiobookshelf/schemas.js';
import { INSTANT_MIX_LIMIT } from '../adapters/jellyfin/client.js';
import type { IndexItem } from '../adapters/jellyfin/schemas.js';
import { albumTracks, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import type { AutoplayPicks, QueueEntry, SessionPlay, SessionValue } from '../store/listening.js';
import type { Expansion } from './engine.js';
import { queued } from './engine.js';
import { episodesAfter, laterInSeries } from './next.js';

export interface AutoplayDeps {
  /** The library index. */
  db: Db;
  /** Whose session it is: a show goes on in the order they chose for it. */
  userId: string;
  /** The engine's index lookup, for a book's chapters. */
  expand(ref: MediaRef): Expansion | null;
  /** Audiobookshelf as the user, for what they have finished. */
  abs: { getMe(): Promise<AbsMe> };
  /** Jellyfin as the user, or Auralis's own for someone with no account, for Instant Mix. */
  jellyfin: { getInstantMix(itemId: string, limit: number): Promise<IndexItem[]> };
  log: { warn(detail: object, message: string): void };
  now(): number;
  newId(): string;
  /** YouTube Music's radio, when the server has it. */
  ytmusic?: AutoplayRadio;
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

/**
 * Whether `queue` never runs on into autoplay: one switched off, a digest's queue, and music while it
 * all repeats.
 */
export const autoplaysNothing = (queue: QueueType, s: SessionValue): boolean =>
  !s.autoplayOn[queue] || (queue === 'spoken' ? s.spokenDigest !== null : s.repeat === 'queue');

/** Whether `play` is your own: any play but one made in a digest's queue, or one passed over. */
export const isOwnPlay = (play: SessionPlay): boolean =>
  play.list === undefined && play.skipped !== true;

/**
 * The session's plays that are your own, in history order: every play but those in a digest's
 * queue and the entries a jump passed over. A digest marks what it plays played, but never moves your place in a show; Up next and
 * autoplay find that place here.
 */
export const ownPlays = (s: SessionValue): SessionPlay[] => s.history.filter(isOwnPlay);

/** The newest of your own plays on `queue`. */
const newestPlay = (s: SessionValue, queue: QueueType): SessionPlay | undefined =>
  ownPlays(s).reduce<SessionPlay | undefined>(
    (newest, h) => (h.queue === queue && (newest === undefined || h.seq > newest.seq) ? h : newest),
    undefined,
  );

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
        s.autoplay[queue] = { after, picks: named(next, session.autoplay[queue], deps) };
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
function named(
  entries: readonly QueueEntry[],
  before: AutoplayPicks | null,
  deps: AutoplayDeps,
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

/** What the user has finished on Audiobookshelf: books by id, episodes by show and episode id. */
async function finishedSet(deps: AutoplayDeps): Promise<Set<string>> {
  const me = await deps.abs.getMe();
  return new Set(
    me.mediaProgress
      .filter((p) => p.isFinished)
      .map((p) => (p.episodeId == null ? p.libraryItemId : `${p.libraryItemId}/${p.episodeId}`)),
  );
}

/** The rest of the book, else the next book's chapters; for an episode, its show's next ones. */
async function spokenPicks(
  s: SessionValue,
  after: QueueEntry,
  deps: AutoplayDeps,
): Promise<QueueEntry[]> {
  const row = indexedRow(deps.db, after.ref.source, after.ref.id);
  if (row?.kind === 'episode') return nextEpisodes(s, row, deps);

  const chapters = deps.expand(after.ref)?.entries ?? [];
  const at = chapters.findIndex((e) => sameEntry(e, after));
  const rest = at === -1 ? [] : chapters.slice(at + 1);
  if (rest.length > 0) return rest;
  return row?.kind === 'book' ? nextBook(row, deps) : [];
}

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
  const picks = (rest.length > 0 ? rest : chaptersOf(entry.ref))
    .slice(0, UPCOMING_PICKS)
    .map((e) => ({ itemId: sameEntry(e, entry) ? entry.itemId : deps.newId(), ...entryOf(e) }));
  if (!picks.some(({ itemId }) => itemId === entry.itemId)) return null;
  return { ...session, autoplay: { ...session.autoplay, spoken: { after, picks } } };
}

/** `finishedSet`, read from Audiobookshelf only once something first asks it. */
function finishedOnce(deps: AutoplayDeps): () => Promise<Set<string>> {
  let finished: Promise<Set<string>> | undefined;
  return () => (finished ??= finishedSet(deps));
}

async function nextEpisodes(
  s: SessionValue,
  episode: StoredRow,
  deps: AutoplayDeps,
): Promise<QueueEntry[]> {
  // Played or queued here counts as done, even before Audiobookshelf says it is finished; passed
  // over does not.
  const played = new Set([
    ...s.history.filter((h) => !h.skipped).map((h) => key(h.ref)),
    ...held(s, 'spoken'),
  ]);
  const finished = finishedOnce(deps);
  const next = await episodesAfter(
    deps.db,
    deps.userId,
    episode,
    async (e) =>
      (await finished()).has(`${e.parentId}/${e.id}`) ||
      played.has(key({ source: 'abs', id: e.id })),
    UPCOMING_PICKS,
  );
  return next.map((e) => ({ ref: { source: 'abs', id: e.id } }));
}

async function nextBook(book: StoredRow, deps: AutoplayDeps): Promise<QueueEntry[]> {
  const finished = finishedOnce(deps);
  const chapters = (b: StoredRow) => deps.expand({ source: b.source, id: b.id })?.entries ?? [];
  // A book with no chapters to play counts as done too, so the series rolls on past it.
  const next = await laterInSeries(
    deps.db,
    book,
    async (b) => (await finished()).has(b.id) || chapters(b).length === 0,
  );
  return next === null ? [] : chapters(next);
}

/**
 * The tracks after `after` on the album the music queue plays from, but for those it holds already or
 * has been through since it began, as a shuffled album has; none at its end.
 */
function albumRest(s: SessionValue, after: QueueEntry, deps: AutoplayDeps): QueueEntry[] {
  const from = s.queues.music.context?.from;
  if (from?.kind !== 'album' || from.ref.source !== 'jellyfin') return [];
  const tracks = albumTracks(deps.db, from.ref.id);
  const at = tracks.findIndex((t) => t.id === after.ref.id);
  const rest = at === -1 ? [] : tracks.slice(at + 1);
  const been = new Set([
    ...held(s, 'music'),
    ...s.history.filter((h) => h.queue === 'music' && h.seq >= s.musicFrom).map((h) => key(h.ref)),
  ]);
  return rest
    .map((t): QueueEntry => ({ ref: { source: 'jellyfin', id: t.id } }))
    .filter(({ ref }) => !been.has(key(ref)));
}

async function musicPicks(
  s: SessionValue,
  after: QueueEntry,
  deps: AutoplayDeps,
): Promise<QueueEntry[]> {
  const run = s.radio;
  const onRadio =
    run !== null &&
    (key(run.seed) === key(after.ref) || run.tracks.some((t) => key(t) === key(after.ref)));
  // A run asked for ahead, after a song that never played, does not take an album over.
  const begun = onRadio && s.history.some((h) => key(h.ref) === key(run.seed));
  if (!begun) {
    const rest = albumRest(s, after, deps);
    if (rest.length > 0) return rest;
  }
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
    tracks = await joinedRadio(after.ref.id, streaming, deps);
  } else {
    return [];
  }
  const next = entries(tracks);
  // A run with nothing left to play is not kept, so the next pass asks again.
  s.radio = next.length === 0 ? null : { seed: after.ref, tracks };
  return next;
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

/** Instant Mix and YouTube Music's radio for a Jellyfin track, taking turns, owned first and each once. */
async function joinedRadio(
  id: string,
  streaming: boolean,
  deps: AutoplayDeps,
): Promise<MediaRef[]> {
  const [mix, radio] = await Promise.allSettled([
    deps.jellyfin.getInstantMix(id, INSTANT_MIX_LIMIT),
    streaming ? radioFor(id, deps.ytmusic!) : Promise.resolve([]),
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
      ? mix.value.map((t): MediaRef => ({ source: 'jellyfin', id: t.Id }))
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

async function radioFor(id: string, ytmusic: AutoplayRadio): Promise<MediaRef[]> {
  const seed = await ytmusic.seedFor(id);
  return seed === null ? [] : ytmusic.radio(seed);
}
