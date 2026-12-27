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
 * name the old id: `renamedRef` says what it has become.
 */
import type { MediaRef } from '@auralis/schema';
import type { IndexRow, IndexTree } from '../libraryIndex/rows.js';
import { applyTree, type IndexCounts, indexedChildren, indexedRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { type RefMove, moveRefs } from '../store/refs.js';
import {
  arrivedAs,
  descriptionOf,
  type ListedVideo,
  listedVideos,
  videoArrived,
} from '../store/youtube.js';
import { searchTokens } from '../text/fold.js';
import { channelOfFeed, videoOfAudio } from './address.js';
import { notesOf } from './feed.js';

/** How long after a place was last told of an episode it counts as being played. */
export const PLAYING_MS = 10 * 60_000;

/** What a video's audio is, most often, before YouTube has said. */
const USUAL_MIME = 'audio/webm';

const AWAITED_ID = /^youtube-([\w-]{11})$/;
const GUID = /^youtube:([\w-]{11})$/;

const awaitedId = (videoId: string) => `youtube-${videoId}`;

/** The video an episode Audiobookshelf does not have yet is; null for any other item. */
export const awaitedVideo = (ref: MediaRef): string | null =>
  ref.source === 'abs' ? (AWAITED_ID.exec(ref.id)?.[1] ?? null) : null;

/** An awaited episode's notes, as HTML; null while it has none. */
export const awaitedNotes = (db: Db, videoId: string): string | null =>
  notesOf(descriptionOf(db, videoId)) || null;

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

const nameOf = (title: string) => searchTokens(title).join('');

/**
 * Which of a show's episodes is which video: by the address or the guid its feed gave it, else, for
 * one that has neither, by its title, the nearest in length where several share one.
 */
function arrivals(
  episodes: readonly IndexRow[],
  videos: readonly ListedVideo[],
): Map<string, string> {
  const found = new Map<string, string>();
  const unnamed: IndexRow[] = [];
  for (const { id, ids, ...row } of episodes) {
    const video =
      videoOfAudio(ids.enclosure_url ?? '')?.videoId ?? GUID.exec(ids.guid ?? '')?.[1] ?? null;
    if (video !== null) found.set(video, id);
    else unnamed.push({ id, ids, ...row });
  }
  if (unnamed.length === 0) return found;
  const names = new Map(videos.map(({ id, title }) => [id, nameOf(title)]));
  for (const episode of unnamed) {
    const name = nameOf(episode.title);
    const off = (video: ListedVideo) =>
      Math.abs(video.duration - (episode.duration ?? video.duration));
    const [video] = videos
      .filter(({ id }) => !found.has(id) && names.get(id) === name)
      .sort((a, b) => off(a) - off(b));
    if (video !== undefined) found.set(video.id, episode.id);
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

/** Whether anybody told where they are in this item within `PLAYING_MS`. */
const isPlayed = (db: Db, id: string, now: number): boolean =>
  db
    .prepare(
      `SELECT 1 FROM held_progress WHERE source = 'abs' AND item_id = ? AND updated_at > ? LIMIT 1`,
    )
    .get(id, now - PLAYING_MS) !== undefined;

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
      if (episode === null) continue;
      moves.push({
        from: { source: 'abs', id: awaitedId(id) },
        to: { source: 'abs', id: episode },
      });
    }
    if (moves.length > 0) moveRefs(db, moves);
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
