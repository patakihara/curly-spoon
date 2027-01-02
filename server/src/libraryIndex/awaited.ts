/**
 * A podcast's episodes before Audiobookshelf has them, so one just followed shows whole, and plays, at once.
 *
 * Of a podcast's own feed each is an indexed episode of its show under an id of Auralis's own (`awaited-<hash>`,
 * `store/awaitedEpisodes.ts`), and plays straight from the address the feed gives. Of a YouTube channel it is a
 * video.
 *
 * A channel's videos as episodes before Audiobookshelf has them, so a channel just followed shows
 * whole, and plays, at once. Each is an indexed episode of the channel's show under an id of its own
 * (`youtube-<video>`), and plays straight from YouTube. A video read only from the channel's list has
 * its title and length; its date and notes come as it is made ready (`youtube/channels.ts`), and until then it
 * is ordered as YouTube lists it, after the dated ones. One newer than every dated one is left out
 * until it has its date, so a new upload never shows as the oldest.
 *
 * Audiobookshelf's own episode takes its place once the index reads it: everything Auralis holds of the
 * one moves to the other (`store/refs.ts`), where the person is in it included, which their own
 * account is then told (`listening/positions.ts`). It waits while somebody plays it, `PLAYING_MS` after
 * the last place told, since a player given another address in the middle would stop. An app may still
 * name the old id: `renamedRef` says what it has become. When Audiobookshelf has the episode no more, or
 * has it under another id, what is held moves again. A place Audiobookshelf was already told is no
 * longer held here, so that one goes with its episode.
 */
import type { MediaRef } from '@auralis/schema';
import { type IndexRow, type IndexTree, nameKey } from './rows.js';
import { applyTree, type IndexCounts, indexedChildren, indexedRow } from './store.js';
import type { Db } from '../store/connection.js';
import {
  type AwaitedEpisode,
  awaitedEpisode,
  awaitedEpisodeArrived,
  awaitedEpisodeId,
  awaitedEpisodesOf,
  isAwaitedEpisode,
  keepAwaitedEpisode,
} from '../store/awaitedEpisodes.js';
import { isFeedEpisode } from '../store/feedEpisodes.js';
import { isInUse } from '../store/inUse.js';
import { type RefMove, moveRefs } from '../store/refs.js';
import {
  arrivedAs,
  awaitedId,
  descriptionOf,
  type ListedVideo,
  listedVideos,
  videoArrived,
  videoArrivedAs,
} from '../store/youtube.js';
import { channelOfFeed, videoOfAudio } from './channelFeed.js';
import { notesOf } from '../text/xml.js';

/** How long a play straight from a file or YouTube is held with nothing asked of it. */
export const DIRECT_IDLE_MS = 60 * 60_000;

/**
 * How long after a place was last told of an episode it counts as being played: until its play, which
 * knows it by the old id, is sure to be closed.
 */
export const PLAYING_MS = DIRECT_IDLE_MS + 5 * 60_000;

/** What a video's audio is, most often, before YouTube has said. */
const USUAL_MIME = 'audio/webm';

const AWAITED_ID = /^youtube-([\w-]{11})$/;
const GUID = /^youtube:([\w-]{11})$/;

/** The video an episode Audiobookshelf does not have yet is; null for any other item. */
export const awaitedVideo = (ref: MediaRef): string | null =>
  ref.source === 'abs' ? (AWAITED_ID.exec(ref.id)?.[1] ?? null) : null;

/** Whether `ref` names an episode by the id it has, or had, before Audiobookshelf has it. */
const isAwaited = (ref: MediaRef): boolean => awaitedVideo(ref) !== null || isAwaitedEpisode(ref);

/**
 * Whether Auralis alone has this episode, as Audiobookshelf has none of it: a channel's not there yet, or
 * one that plays from its show's feed. Nothing done with it is told there.
 */
export const isAuralisOwn = (ref: MediaRef): boolean => isAwaited(ref) || isFeedEpisode(ref);

/** The video an episode is, Audiobookshelf's own or one it does not have yet; null for any other item. */
export const videoOf = (db: Db, ref: MediaRef): string | null =>
  awaitedVideo(ref) ?? (ref.source === 'abs' ? videoArrivedAs(db, ref.id) : null);

/**
 * A YouTube episode's notes, as HTML, from its video: Audiobookshelf finds these episodes as files, and
 * knows none. Null while there are none, and for an episode that is no video.
 */
export function videoNotes(db: Db, ref: MediaRef): string | null {
  const video = videoOf(db, ref);
  return video === null ? null : notesOf(descriptionOf(db, video)) || null;
}

/** What `ref` is known as now: Audiobookshelf's own episode, once that took an awaited one's place. */
export function renamedRef(db: Db, ref: MediaRef): MediaRef {
  const video = awaitedVideo(ref);
  const id = video === null ? (awaitedEpisode(db, ref)?.arrivedAs ?? null) : arrivedAs(db, video);
  return id === null ? ref : { source: 'abs', id };
}

const AWAITED_KEY = /^abs:(?:youtube-[\w-]{11}|awaited-[0-9a-f]{32})$/;

/** What a request sent, with every awaited episode it names by an old id named as `renamedRef` does. */
export function renameRefs(db: Db, sent: unknown): unknown {
  if (typeof sent === 'string') {
    if (!AWAITED_KEY.test(sent)) return sent;
    const { source, id } = renamedRef(db, { source: 'abs', id: sent.slice('abs:'.length) });
    return `${source}:${id}`;
  }
  if (Array.isArray(sent)) return sent.map((one) => renameRefs(db, one));
  if (sent === null || typeof sent !== 'object' || Buffer.isBuffer(sent)) return sent;
  const { source, id } = sent as { source?: unknown; id?: unknown };
  if (source === 'abs' && typeof id === 'string') {
    return { ...sent, id: renamedRef(db, { source, id }).id };
  }
  return Object.fromEntries(Object.entries(sent).map(([name, one]) => [name, renameRefs(db, one)]));
}

/**
 * How far an episode's length may be from its video's, in seconds: YouTube lists whole seconds, and
 * a file's own length differs a little.
 */
const LENGTH_OFF_S = 3;

/**
 * Which of a show's episodes is which video: by the address or the guid its feed gave it. One that has
 * neither stays the video it was; else it is the one video of its title and length, and no video at
 * all where another would fit as well, since what is held of the one then moves to the other.
 */
function arrivals(
  episodes: readonly IndexRow[],
  videos: readonly ListedVideo[],
): Map<string, string> {
  const found = new Map<string, string>();
  const known = new Map(videos.map((video) => [video.arrivedAs, video.id]));
  const unnamed: IndexRow[] = [];
  for (const episode of episodes) {
    const { id, ids } = episode;
    const video =
      videoOfAudio(ids.enclosure_url ?? '')?.videoId ?? GUID.exec(ids.guid ?? '')?.[1] ?? null;
    if (video === null) unnamed.push(episode);
    else if (!found.has(video) || known.get(id) === video) found.set(video, id);
  }
  const fresh = unnamed.filter(({ id }) => {
    const video = known.get(id);
    if (video === undefined || found.has(video)) return true;
    found.set(video, id);
    return false;
  });
  if (fresh.length === 0) return found;
  const fits = (episode: IndexRow, video: ListedVideo) =>
    episode.duration !== null &&
    Math.abs(video.duration - episode.duration) <= LENGTH_OFF_S &&
    nameKey(episode.title) !== '' &&
    nameKey(episode.title) === nameKey(video.title);
  const left = videos.filter(({ id }) => !found.has(id));
  for (const episode of fresh) {
    const [video, ...others] = left.filter((one) => fits(episode, one));
    if (video === undefined || others.length > 0) continue;
    if (fresh.some((other) => other !== episode && fits(other, video))) continue;
    found.set(video.id, episode.id);
  }
  return found;
}

function awaitedRow(show: IndexRow, video: ListedVideo): IndexRow {
  return {
    source: 'abs',
    id: awaitedId(video.id),
    kind: 'episode',
    parentId: show.id,
    libraryId: show.libraryId,
    title: video.title,
    creators: show.creators,
    series: [],
    genres: show.genres,
    // Undated ones keep YouTube's order, in which a later place is an older video.
    position: video.publishedAt === null ? -video.place : null,
    disc: null,
    duration: video.duration,
    year: null,
    publishedAt: video.publishedAt,
    upstreamVersion: null,
    ids: { guid: `youtube:${video.id}` },
    episodeOrder: null,
    hasArt: false,
    hasLyrics: false,
    files: [{ mime: video.mime ?? USUAL_MIME, duration: video.duration }],
  };
}

/** Whether somebody has a place in an awaited episode, has it on a list, or is to hear it. */
const isAwaitedInUse = (db: Db, id: string): boolean =>
  isInUse(db, [id], ['placed', 'listed', 'queued', 'going', 'picked', 'onRadio']);

/** The same of a video's. */
export const awaitedInUse = (db: Db, videoId: string): boolean =>
  isAwaitedInUse(db, awaitedId(videoId));

/** Whether anybody told where they are in this item within `PLAYING_MS`. */
const isPlayed = (db: Db, id: string, now: number): boolean =>
  db
    .prepare(
      `SELECT 1 FROM held_progress WHERE source = 'abs' AND item_id = ? AND updated_at > ? LIMIT 1`,
    )
    .get(id, now - PLAYING_MS) !== undefined;

/**
 * Makes the moves as if all at once. An episode that turns out to be another video's gives up what is
 * held of the first before it takes the second's: that waits under an id of its own meanwhile, since
 * two episodes may well trade places.
 */
function moveAll(db: Db, moves: readonly RefMove[]): void {
  const taken = new Set(moves.map(({ to }) => to.id));
  const aside: RefMove[] = [];
  const rest = moves.map((move): RefMove => {
    if (!taken.has(move.from.id)) return move;
    const waiting: MediaRef = { source: 'abs', id: `moving-${move.from.id}` };
    aside.push({ from: move.from, to: waiting });
    return { from: waiting, to: move.to };
  });
  if (aside.length > 0) moveRefs(db, aside);
  moveRefs(db, rest);
}

/** An episode that is or was awaited: its id then, and the Audiobookshelf episode it was `known` as and `is`. */
interface Awaited {
  id: string;
  known: string | null;
  is: string | null;
}

/** What a show awaits: its episodes, and the rows of those to show, `held` naming those still being played. */
interface Awaiting {
  episodes: Awaited[];
  note(id: string, episode: string | null): void;
  rows(held: ReadonlySet<string>): IndexRow[];
}

function awaitedOfChannel(db: Db, { top, children }: IndexTree, channelId: string): Awaiting {
  const videos = listedVideos(db, channelId);
  const arrived = arrivals(children, videos);
  const newestDated = Math.min(...videos.flatMap((v) => (v.publishedAt === null ? [] : [v.place])));
  const videoIds = new Map(videos.map(({ id }) => [awaitedId(id), id]));
  return {
    episodes: videos.map(({ id, arrivedAs: known }) => ({
      id: awaitedId(id),
      known,
      is: arrived.get(id) ?? null,
    })),
    note: (id, episode) => videoArrived(db, videoIds.get(id)!, episode),
    rows: (held) =>
      videos
        .filter(
          ({ id, publishedAt, place }) =>
            (held.has(awaitedId(id)) || !arrived.has(id)) &&
            (publishedAt !== null || place > newestDated),
        )
        .map((video) => awaitedRow(top, video)),
  };
}

/** An episode as its show's feed gives it. */
export type FedEpisode = Pick<
  AwaitedEpisode,
  'guid' | 'title' | 'description' | 'publishedAt' | 'duration' | 'audioUrl' | 'mime'
>;

/** A paid show's advertisement for itself, which gets no file (`[TEASER] …`). */
const TEASER = /[[(]\s*teaser\s*[\])]/i;

/** How long an episode with no file is shown, where its show has files: the stubs leave out some on purpose. */
const AWAITED_FOR_MS = 24 * 60 * 60_000;

/**
 * Keeps the episodes of a feed that Audiobookshelf has no file of yet: all of a show it has none of, else
 * those out since the newest it has, as an older one was left out on purpose.
 */
function keepFed(db: Db, { top, children }: IndexTree, fed: readonly FedEpisode[], now: number) {
  const known = new Map(awaitedEpisodesOf(db, top.id).map((one) => [one.id, one]));
  const newest = Math.max(...children.map(({ publishedAt }) => publishedAt ?? -Infinity));
  const names = new Set(children.map(({ title }) => nameKey(title)));
  for (const episode of fed) {
    const id = awaitedEpisodeId(top.id, episode.guid);
    const before = known.get(id);
    const isNew =
      !TEASER.test(episode.title) &&
      (children.length === 0 ||
        ((episode.publishedAt ?? -Infinity) > newest && !names.has(nameKey(episode.title))));
    if (before === undefined ? !isNew : before.arrivedAs !== null) continue;
    keepAwaitedEpisode(db, { ...episode, id, showId: top.id, seenAt: before?.seenAt ?? now });
  }
}

/**
 * Which of a show's episodes each awaited one is: the one it was, else the one of its guid or its audio's
 * address, else the one of its title, where no other awaited one and no other episode has that.
 */
function arrivalsFed(
  children: readonly IndexRow[],
  awaited: readonly AwaitedEpisode[],
): Map<string, string> {
  const found = new Map<string, string>();
  const left = new Map(children.map((child) => [child.id, child]));
  const match = (fits: (one: AwaitedEpisode) => IndexRow | undefined) => {
    for (const one of awaited) {
      const child = found.has(one.id) ? undefined : fits(one);
      if (child === undefined || !left.delete(child.id)) continue;
      found.set(one.id, child.id);
    }
  };
  const by = (keyOf: (child: IndexRow) => string | undefined) =>
    new Map([...left.values()].map((child) => [keyOf(child) ?? '', child]));
  match(({ arrivedAs: known }) => (known === null ? undefined : left.get(known)));
  const guids = by(({ ids }) => ids.guid);
  match(({ guid }) => guids.get(guid));
  const addresses = by(({ ids }) => ids.enclosure_url);
  match(({ audioUrl }) => addresses.get(audioUrl));
  const count = (titles: string[]) => {
    const times = new Map<string, number>();
    for (const title of titles) times.set(nameKey(title), (times.get(nameKey(title)) ?? 0) + 1);
    return times;
  };
  const there = count([...left.values()].map(({ title }) => title));
  const here = count(awaited.filter(({ id }) => !found.has(id)).map(({ title }) => title));
  const names = by(({ title }) => nameKey(title));
  match(({ title }) => {
    const name = nameKey(title);
    const isOne = name !== '' && there.get(name) === 1 && here.get(name) === 1;
    return isOne ? names.get(name) : undefined;
  });
  return found;
}

function fedRow(show: IndexRow, episode: AwaitedEpisode): IndexRow {
  const { id, title, duration, publishedAt, guid, audioUrl, mime } = episode;
  return {
    source: 'abs',
    id,
    kind: 'episode',
    parentId: show.id,
    libraryId: show.libraryId,
    title,
    creators: show.creators,
    series: [],
    genres: show.genres,
    position: null,
    disc: null,
    duration,
    year: null,
    publishedAt,
    upstreamVersion: null,
    ids: { guid, enclosure_url: audioUrl },
    episodeOrder: null,
    hasArt: false,
    hasLyrics: false,
    files: [{ mime, duration }],
  };
}

function awaitedOfFeed(db: Db, { top, children }: IndexTree, now: number): Awaiting {
  const awaited = awaitedEpisodesOf(db, top.id);
  const arrived = arrivalsFed(children, awaited);
  const isShown = ({ id, seenAt }: AwaitedEpisode) =>
    children.length === 0 || now - seenAt < AWAITED_FOR_MS || isAwaitedInUse(db, id);
  return {
    episodes: awaited.map(({ id, arrivedAs: known }) => ({
      id,
      known,
      is: arrived.get(id) ?? null,
    })),
    note: (id, episode) => awaitedEpisodeArrived(db, id, episode),
    rows: (held) =>
      awaited
        .filter((one) => held.has(one.id) || (!arrived.has(one.id) && isShown(one)))
        .map((one) => fedRow(top, one)),
  };
}

/**
 * Writes an Audiobookshelf item as `applyTree` does. A podcast also gets the episodes Audiobookshelf has
 * none of yet, of its feed (`fed`, where that was just read) or of its channel, and an episode
 * it has now takes the awaited one's place.
 */
export function applyAbsTree(
  db: Db,
  tree: IndexTree,
  now: number,
  counts: IndexCounts,
  fed?: readonly FedEpisode[],
): void {
  if (tree.top.kind !== 'show') return applyTree(db, tree, now, counts);
  db.transaction(() => {
    const channelId = channelOfFeed(tree.top.ids.feed_url ?? '');
    if (channelId === null && fed !== undefined) keepFed(db, tree, fed, now);
    const awaiting =
      channelId === null ? awaitedOfFeed(db, tree, now) : awaitedOfChannel(db, tree, channelId);
    const held = new Set<string>();
    const hidden = new Set<string>();
    const moves: RefMove[] = [];
    for (const { id, known, is } of awaiting.episodes) {
      if (is === known) continue;
      const isShown = indexedRow(db, 'abs', id) !== undefined;
      if (is !== null && isShown && isPlayed(db, id, now)) {
        held.add(id);
        hidden.add(is);
        continue;
      }
      awaiting.note(id, is);
      // One that never showed as awaited has nothing to move.
      if (known === null && !isShown) continue;
      moves.push({
        from: { source: 'abs', id: known ?? id },
        to: { source: 'abs', id: is ?? id },
      });
    }
    if (moves.length > 0) moveAll(db, moves);
    const children = tree.children.filter(({ id }) => !hidden.has(id));
    applyTree(db, { top: tree.top, children: [...children, ...awaiting.rows(held)] }, now, counts);
  })();
}

/** Writes a podcast's show again from what is known of its episodes now, and of its feed as just read. */
export function showAwaited(
  db: Db,
  showId: string,
  now: number,
  counts: IndexCounts,
  fed?: readonly FedEpisode[],
): void {
  const top = indexedRow(db, 'abs', showId);
  if (top === undefined) return;
  const children = indexedChildren(db, { source: 'abs', id: showId }).filter(
    ({ source, id }) => !isAwaited({ source, id }),
  );
  applyAbsTree(db, { top, children }, now, counts, fed);
}
