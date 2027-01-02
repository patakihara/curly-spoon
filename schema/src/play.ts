/**
 * Playback: what to play in, a plan to play it by out. An Audiobookshelf item plays by direct
 * play, one track per file, or, when a file is a type the clients do not play, as one HLS
 * transcode. A Jellyfin track plays its own file, and an album its tracks in order, never
 * transcoded. Every plan names its open playback session, where the player reports progress and
 * which it closes when done. The queues fill what comes next in place.
 */
import { z } from './zod.js';

/**
 * Which service an item is from: `abs`, Audiobookshelf (books, shows and episodes); `jellyfin` (albums and
 * tracks); or `ytmusic`, YouTube Music (songs, by the video's id).
 */
export const MediaSource = z.enum(['abs', 'jellyfin', 'ytmusic']).openapi('MediaSource');
export type MediaSource = z.infer<typeof MediaSource>;

/** The item's id at its source. */
const UpstreamId = z.string().regex(/^[\w-]{1,64}$/);

/**
 * A pointer to an item, wherever it is named: where it is from, and its id there. In a path or a query it is
 * written `<source>:<id>`. Keep it as it comes, and compare both parts. An `abs` id that begins with `feed-` is
 * an episode that plays from its show's own feed.
 */
export const MediaRef = z.object({ source: MediaSource, id: UpstreamId }).openapi('MediaRef');
export type MediaRef = z.infer<typeof MediaRef>;

/** What a thing is. A `track` is a song, whichever source it is from. */
export const CardKind = z.enum(['book', 'show', 'episode', 'album', 'track']).openapi('CardKind');
export type CardKind = z.infer<typeof CardKind>;

/** The album a song is on, or the show an episode is of. */
export const Parent = z.object({ ref: MediaRef, title: z.string() }).openapi('Parent');
export type Parent = z.infer<typeof Parent>;

/** What to play: a book, an episode, an album or a song. */
export const PlayBody = z.object({ ref: MediaRef }).openapi('PlayBody');
export type PlayBody = z.infer<typeof PlayBody>;

// Nothing a client puts here reaches an upstream path unchecked.
/**
 * The item's ref, written `<source>:<id>`: `abs:6d9c…`, `jellyfin:` and 32 hex digits, or `ytmusic:` and 11
 * characters.
 */
export const MediaRefKey = z
  .string()
  .regex(/^(?:abs:[\w-]{1,64}|jellyfin:[0-9a-f]{32}|ytmusic:[\w-]{11})$/);
export type MediaRefKey = z.infer<typeof MediaRefKey>;

export function mediaRefKey(ref: MediaRef): MediaRefKey {
  return `${ref.source}:${ref.id}`;
}

/** The ref a key names, or null for anything that is not one. */
export function parseMediaRefKey(key: string): MediaRef | null {
  if (!MediaRefKey.safeParse(key).success) return null;
  const at = key.indexOf(':');
  return MediaRef.parse({ source: key.slice(0, at), id: key.slice(at + 1) });
}

/** The mime type of a transcode's one track: an HLS playlist, played with hls.js or Media3's HLS. */
export const HLS_MIME = 'application/vnd.apple.mpegurl';

/** The `mime` of a transcode's one track: an HLS playlist. */
export const HlsMime = z.literal(HLS_MIME).openapi('HlsMime');

/** One audio file to play, streamed through this server. */
export const PlaybackTrack = z
  .object({
    /** Its path on this server. A file's own takes ranges; a transcode's is an HLS playlist. */
    url: z.string().startsWith('/api/'),
    /** The file's audio type, or `application/vnd.apple.mpegurl` for a transcode. */
    mime: z.string(),
    /** How long it is, in seconds. */
    duration: z.number().nonnegative(),
    /** Where it starts within the whole item, in seconds. */
    offset: z.number().nonnegative(),
    /**
     * A music track's own title: in an album's plan, the song playing, while `meta` names the album. Left out
     * on a book's and an episode's, which go by the item's title.
     */
    title: z.string().optional(),
    /** A music track's artists, only where they differ from the plan's `meta.sub`. */
    sub: z.string().optional(),
  })
  .openapi('PlaybackTrack');
export type PlaybackTrack = z.infer<typeof PlaybackTrack>;

/**
 * A named span of the whole item, across its files: a chapter in the second file starts after the whole first
 * file. A track's `offset` finds the file it falls in.
 */
export const PlaybackChapter = z
  .object({
    title: z.string(),
    /** In seconds from the start of the whole item. */
    start: z.number().nonnegative(),
    /** In seconds from the start of the whole item. */
    end: z.number().nonnegative(),
  })
  .openapi('PlaybackChapter');
export type PlaybackChapter = z.infer<typeof PlaybackChapter>;

/** The open play, as a plan's `progressTarget` names it. */
const PlayId = z.string().regex(/^[\w-]{1,64}$/);

/**
 * The play a plan opened, where the player reports (`POST /api/progress`) and which it closes when done with
 * the plan (`POST /api/play/{playId}/close`).
 */
export const ProgressTarget = z.object({ playId: PlayId }).openapi('ProgressTarget');
export type ProgressTarget = z.infer<typeof ProgressTarget>;

/** Where the person is in the whole item, and how long they listened. */
export const ProgressReport = z
  .object({
    /**
     * Numbers the reports on one play in the order the player made them, from 0. One no newer than a report
     * already taken is dropped, so one that comes late or twice never moves the place back or counts twice.
     */
    seq: z.number().int().nonnegative(),
    /** Where they are, in seconds from the start of the whole item. */
    position: z.number().nonnegative(),
    /**
     * Seconds spent playing since the last report the server answered, by the clock on the wall. It is never a
     * difference of positions, so a seek or a skip does not count.
     */
    listened: z.number().nonnegative(),
    /** Whether playback is paused now. */
    paused: z.boolean(),
    /**
     * True when a seek went on to the chapter `position` falls in, which matters in a mix: that chapter plays
     * then, though another title comes after the one left. Without it, a place just past the chapter's end is
     * taken for the play running over it.
     */
    sought: z.boolean().optional(),
  })
  .openapi('ProgressReport');
export type ProgressReport = z.infer<typeof ProgressReport>;

/** One progress report on an open play. */
export const ProgressBody = z
  .object({ playId: PlayId, ...ProgressReport.shape })
  .openapi('ProgressBody');
export type ProgressBody = z.infer<typeof ProgressBody>;

/** What became of a progress report. */
export const ProgressAnswer = z
  .object({
    /** False when it was no newer than one taken before. */
    taken: z.boolean(),
    /**
     * The number of the newest report taken on the play. A player that numbered its own from 0 again goes on
     * from the one after it.
     */
    lastSeq: z.number().int().nonnegative(),
    /**
     * Where in the plan's item, in seconds from its start, the play must stop instead of playing on: there when
     * what comes next lies outside this plan, as after a Play next in the middle of a book or an album. The
     * player pauses there and starts no further file of it. A report already past it is answered with its own
     * position: stop now.
     */
    endAt: z.number().nonnegative().optional(),
  })
  .openapi('ProgressAnswer');
export type ProgressAnswer = z.infer<typeof ProgressAnswer>;

/** The path of its picture on this server. Null when it has none. */
export const ArtUrl = z.string().startsWith('/api/');
export type ArtUrl = z.infer<typeof ArtUrl>;

/** True on a show that is a YouTube channel, and on its episodes; left out on everything else. */
export const YoutubeFlag = z.boolean().optional();

/** `music`, or `spoken`: a book or an episode, which players give a speed and a sleep timer. */
export const PlaybackVariant = z.enum(['music', 'spoken']).openapi('PlaybackVariant');
export type PlaybackVariant = z.infer<typeof PlaybackVariant>;

/**
 * What a plan plays, as a whole, for a player and the system's media controls to show. While music plays, the
 * track's own `title` and `sub` come first, where it has them.
 */
export const PlaybackMeta = z
  .object({
    /** What the plan is of: an `album` while its songs play on from one another. */
    kind: CardKind,
    /** Of the book, the episode, the song or the album. */
    title: z.string(),
    /** Its artists, its authors, or an episode's show; null when nobody is named. */
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    /** The show an episode is of, or the album a song is on; null on anything else, and when no library holds that. */
    parent: Parent.nullable(),
    variant: PlaybackVariant,
    youtube: YoutubeFlag,
  })
  .openapi('PlaybackMeta');
export type PlaybackMeta = z.infer<typeof PlaybackMeta>;

/** How many times normal speed: 1 until the person chooses. */
export const SpeedRate = z.number().min(0.5).max(3);

/** How fast a book or an episode plays for this person, on every device. The command `speed` changes it. */
export const Speed = z
  .object({
    /**
     * What the speed is kept for: the book, or the show the episode is of, so that all its episodes share it.
     * The command names this.
     */
    of: MediaRef,
    rate: SpeedRate,
  })
  .openapi('Speed');
export type Speed = z.infer<typeof Speed>;

/** Every speed a person chose. */
export const Speeds = z
  .object({
    /** One for each book or show they chose one for. Anything else plays at 1. */
    speeds: z.array(Speed),
  })
  .openapi('Speeds');
export type Speeds = z.infer<typeof Speeds>;

/** How to play an item from here on. */
export const PlaybackPlan = z
  .object({
    meta: PlaybackMeta,
    /** Its files in order. */
    tracks: z.array(PlaybackTrack).min(1),
    /** Its chapters in order; empty when it has none. */
    chapters: z.array(PlaybackChapter),
    /**
     * Where to start, in seconds from the start of the whole item: where the person is in it, or 0 when they
     * finished it.
     */
    startAt: z.number().nonnegative(),
    /** How fast the person plays it; left out on music. */
    speed: Speed.optional(),
    progressTarget: ProgressTarget,
    /**
     * What plays when this item ends, by what is known now; left out when nothing does. The session's
     * `upcoming` says it better, for a player that keeps a session.
     */
    next: MediaRef.optional(),
  })
  .openapi('PlaybackPlan');
export type PlaybackPlan = z.infer<typeof PlaybackPlan>;

/** The most plays told at once; a player with more waiting tells them in parts. */
export const MOST_PLAYS_TOLD = 200;

/** A song played, told once it is over. */
export const SongPlay = z
  .object({
    ref: MediaRef,
    /** When it began, in milliseconds since the epoch. */
    at: z.number().int().positive(),
    /** The seconds spent playing it. */
    listened: z.number().nonnegative(),
    /** Where in it, in seconds, it was left. */
    position: z.number().nonnegative(),
    /** True when the server knew of the play already, by a plan of it or by commands, and has counted it. */
    planned: z.boolean(),
  })
  .openapi('SongPlay');
export type SongPlay = z.infer<typeof SongPlay>;

/** Songs a player has played. */
export const SongPlaysBody = z
  .object({
    /** 1 to 200 of them. A player with more tells them in parts. */
    plays: z.array(SongPlay).min(1).max(MOST_PLAYS_TOLD),
  })
  .openapi('SongPlaysBody');
export type SongPlaysBody = z.infer<typeof SongPlaysBody>;

/** One track of an item. */
export const MediaTrackParams = z.object({
  ref: MediaRefKey,
  /**
   * The track's place in the item's plan, from 0. A song, an album's track and an episode have only 0, under
   * their own ref.
   */
  n: z.string().regex(/^(?:0|[1-9]\d{0,3})$/),
});
export type MediaTrackParams = z.infer<typeof MediaTrackParams>;

/** One open play. */
export const PlayParams = z.object({ playId: PlayId });
export type PlayParams = z.infer<typeof PlayParams>;

/**
 * A transcode's segment as Audiobookshelf names it: an MPEG-TS or fMP4 segment, or the fMP4 init.
 * The server reads playlists by it too, so the names a client is given and may ask for are one.
 */
export const HLS_SEGMENT = /output-\d{1,6}\.(?:ts|m4s)|init\.mp4/;

/**
 * One file of a transcode: its playlist, `output.m3u8`, or a segment it names. The playlist's
 * segment names are relative, so they resolve under the same route.
 */
export const MediaHlsParams = z.object({
  ref: MediaRefKey,
  playId: PlayId,
  /**
   * The playlist, `output.m3u8`, or a segment it names. The names in it are relative, so they lead here too.
   */
  file: z.string().regex(new RegExp(`^(?:output\\.m3u8|${HLS_SEGMENT.source})$`)),
});
export type MediaHlsParams = z.infer<typeof MediaHlsParams>;

/** The audio bytes a streamed route answers. */
export const AudioBytes = z.string().openapi({ format: 'binary' });
