/**
 * Playing Jellyfin music, as the signed-in person with their own token, so Jellyfin answers only
 * what they can see. A track plans as one track; an album as one plan of its tracks in disc and
 * track order, back to back, so the players run it gapless like a multi-file book. Each track's
 * URL names the track itself, `/api/media/jellyfin:<track>/tracks/0`, and streams its own file
 * through the range proxy, never transcoded: a format the clients do not play is refused. What Jellyfin hears of
 * the play is `listening/jellyfinReports.ts`.
 */
import {
  type ArtUrl,
  type Parent,
  type MediaRef,
  type PlaybackMeta,
  type PlaybackPlan,
  type PlaybackTrack,
} from '@auralis/schema';
import { type JellyfinClient } from '../adapters/jellyfin/client.js';
import { mimeOf } from '../adapters/jellyfin/formats.js';
import { type PlayableItem } from '../adapters/jellyfin/schemas.js';
import { line } from '../library/cards.js';
import { Refusal } from '../route.js';
import type { PlannedTrack } from '../listening/jellyfinReports.js';
import { jellyfinTrackUrl } from '../queues/tracks.js';

/** Tracks in disc, then track order; a missing disc is the first, a missing number goes last. */
function inAlbumOrder(tracks: PlayableItem[]): PlayableItem[] {
  const disc = (t: PlayableItem) => t.ParentIndexNumber ?? 1;
  const number = (t: PlayableItem) => t.IndexNumber ?? Number.POSITIVE_INFINITY;
  return [...tracks].sort((a, b) => disc(a) - disc(b) || number(a) - number(b));
}

/** An album as its songs name it, and its art; null for one the index does not hold. */
type HeldIn = (album: MediaRef) => { parent: Parent; art: ArtUrl | null } | null;

/**
 * What a track or an album is, as Jellyfin names it: a track by its title and artists, with its
 * album's art; an album by its title and album artist, with its own. `heldIn` says what the index holds of
 * an album, and where this server serves its art.
 */
function jellyfinMeta(item: PlayableItem, heldIn: HeldIn): PlaybackMeta {
  const albumArtist = item.AlbumArtist ?? null;
  const track = item.Type === 'Audio';
  const albumId = track ? item.AlbumId : item.Id;
  const album = albumId == null ? null : heldIn({ source: 'jellyfin', id: albumId });
  return {
    kind: track ? 'track' : 'album',
    title: item.Name ?? '',
    sub: track ? (line(item.Artists) ?? albumArtist) : (albumArtist ?? line(item.Artists)),
    art: album?.art ?? null,
    parent: track ? (album?.parent ?? null) : null,
    variant: 'music',
  };
}

/**
 * How to play a track or an album, short of the play it reports to, with the tracks it plays by
 * their Jellyfin ids. Each track carries its own title, and its artists where they differ from
 * the plan's, so an album's plan names the song playing while its meta names the album; or a refusal: 404 for what is not music or an album with no tracks, 422
 * `unsupported_format` for a file the clients do not play.
 */
export async function planJellyfin(
  jellyfin: JellyfinClient,
  item: PlayableItem,
  heldIn: HeldIn,
): Promise<JellyfinPlan> {
  if (item.Type !== 'Audio' && item.Type !== 'MusicAlbum') throw new Refusal('not_found');
  const files =
    item.Type === 'Audio' ? [item] : inAlbumOrder(await jellyfin.getAlbumPlayables(item.Id));

  const meta = jellyfinMeta(item, heldIn);
  const tracks: PlaybackTrack[] = [];
  const played: PlannedTrack[] = [];
  let offset = 0;
  for (const file of files) {
    const ticks = file.RunTimeTicks;
    if (file.Type !== 'Audio' || ticks === null || ticks === undefined) {
      throw new Refusal('upstream_failed');
    }
    const mime = mimeOf(file);
    if (mime === null) throw new Refusal('unsupported_format');
    const duration = ticks / 1e7;
    const sub = line(file.Artists) ?? file.AlbumArtist ?? null;
    tracks.push({
      url: jellyfinTrackUrl(file.Id),
      mime,
      duration,
      offset,
      title: file.Name ?? '',
      ...(sub === null || sub === meta.sub ? {} : { sub }),
    });
    played.push({ id: file.Id, offset, duration });
    offset += duration;
  }
  if (tracks.length === 0) throw new Refusal('not_found');
  return { plan: { meta, tracks, chapters: [], startAt: 0 }, played };
}

/** A plan of Jellyfin tracks, short of the play it reports to, with the tracks it plays by id. */
export interface JellyfinPlan {
  plan: Omit<PlaybackPlan, 'progressTarget'>;
  played: PlannedTrack[];
}

/**
 * The part of an album's plan that plays the tracks `ids`, in that order, from the start; null
 * when the album does not hold every one of them.
 */
export function planRun(album: JellyfinPlan, ids: readonly string[]): JellyfinPlan | null {
  const tracks: PlaybackTrack[] = [];
  const played: PlannedTrack[] = [];
  let offset = 0;
  for (const id of ids) {
    const at = album.played.findIndex((t) => t.id === id);
    const track = album.plan.tracks[at];
    if (track === undefined) return null;
    tracks.push({ ...track, offset });
    played.push({ id, offset, duration: track.duration });
    offset += track.duration;
  }
  return { plan: { ...album.plan, tracks, startAt: 0 }, played };
}
