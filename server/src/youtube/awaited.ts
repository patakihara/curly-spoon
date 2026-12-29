/**
 * A channel's videos as episodes before Audiobookshelf has them, so a channel just followed shows
 * whole, and plays, at once. Each is an indexed episode of the channel's show under an id of its own
 * (`youtube-<video>`), and plays straight from YouTube. A video read only from the channel's list has
 * its title and length; its date and notes come as it is made ready (`channels.ts`), and until then it
 * is ordered as YouTube lists it, after the dated ones. One newer than every dated one is left out
 * until it has its date, so a new upload never shows as the oldest.
 *
 * Audiobookshelf's own episode takes its place once the index reads it: everything Auralis holds of the
 * one moves to the other (`store/refs.ts`), where the person is in it included, which their own
 * account is then told (`queues/positions.ts`). It waits while somebody plays it, `PLAYING_MS` after
 * the last place told, since a player given another address in the middle would stop. An app may still
 * name the old id: `renamedRef` says what it has become. When Audiobookshelf has the episode no more, or
 * has it under another id, what is held moves again. A place Audiobookshelf was already told is no
 * longer held here, so that one goes with its episode.
 */
import type { MediaRef } from '@auralis/schema';
import { type IndexRow, type IndexTree, nameKey } from '../libraryIndex/rows.js';
import { applyTree, type IndexCounts, indexedChildren, indexedRow } from '../libraryIndex/store.js';
import { DIRECT_IDLE_MS } from '../routes/openPlays.js';
import type { Db } from '../store/connection.js';
import { isFeedEpisode } from '../store/feedEpisodes.js';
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
import { channelOfFeed, videoOfAudio } from './address.js';
import { notesOf } from './feed.js';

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

/**
 * Whether Auralis alone has this episode, as Audiobookshelf has none of it: a channel's not there yet, or
 * one that plays from its show's feed. Nothing done with it is told there.
 */
export const isAuralisOwn = (ref: MediaRef): boolean =>
  awaitedVideo(ref) !== null || isFeedEpisode(ref);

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
  const id = video === null ? null : arrivedAs(db, video);
  return id === null ? ref : { source: 'abs', id };
}

const AWAITED_KEY = /^abs:youtube-[\w-]{11}$/;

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

/** Whether somebody has a place in a video's awaited episode, or has it queued. */
export function awaitedInUse(db: Db, videoId: string): boolean {
  const id = awaitedId(videoId);
  return (
    db
      .prepare(
        `SELECT 1 FROM held_progress WHERE source = 'abs' AND item_id = ?
         UNION ALL SELECT 1 FROM queue_items WHERE source = 'abs' AND upstream_id = ? LIMIT 1`,
      )
      .get(id, id) !== undefined
  );
}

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

/**
 * Writes an Audiobookshelf item as `applyTree` does. A followed channel's show also gets its videos
 * Audiobookshelf has no episode of yet, and an episode it has now takes the awaited one's place.
 */
export function applyAbsTree(db: Db, tree: IndexTree, now: number, counts: IndexCounts): void {
  const channelId = channelOfFeed(tree.top.ids.feed_url ?? '');
  if (channelId === null) return applyTree(db, tree, now, counts);
  db.transaction(() => {
    const videos = listedVideos(db, channelId);
    const arrived = arrivals(tree.children, videos);
    const held = new Set<string>();
    const moves: RefMove[] = [];
    for (const { id, arrivedAs: known } of videos) {
      const episode = arrived.get(id) ?? null;
      if (episode === known) continue;
      const isNew = indexedRow(db, 'abs', awaitedId(id)) !== undefined;
      if (episode !== null && isNew && isPlayed(db, awaitedId(id), now)) {
        held.add(id);
        continue;
      }
      videoArrived(db, id, episode);
      // One that never showed as awaited has nothing to move.
      if (known === null && !isNew) continue;
      moves.push({
        from: { source: 'abs', id: known ?? awaitedId(id) },
        to: { source: 'abs', id: episode ?? awaitedId(id) },
      });
    }
    if (moves.length > 0) moveAll(db, moves);
    const hidden = new Set([...held].map((id) => arrived.get(id)));
    const newestDated = Math.min(
      ...videos.flatMap((v) => (v.publishedAt === null ? [] : [v.place])),
    );
    const awaited = videos.filter(
      ({ id, publishedAt, place }) =>
        (held.has(id) || !arrived.has(id)) && (publishedAt !== null || place > newestDated),
    );
    applyTree(
      db,
      {
        top: tree.top,
        children: [
          ...tree.children.filter(({ id }) => !hidden.has(id)),
          ...awaited.map((video) => awaitedRow(tree.top, video)),
        ],
      },
      now,
      counts,
    );
  })();
}

/** Writes a channel's show again from what is known of its videos now, asking nothing. */
export function showAwaited(db: Db, showId: string, now: number, counts: IndexCounts): void {
  const top = indexedRow(db, 'abs', showId);
  if (top === undefined) return;
  const children = indexedChildren(db, { source: 'abs', id: showId }).filter(
    ({ source, id }) => awaitedVideo({ source, id }) === null,
  );
  applyAbsTree(db, { top, children }, now, counts);
}
