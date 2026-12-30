/**
 * What a play counts for beyond its session, once: the item becomes the person's own, Jellyfin counts
 * a song of theirs, a song counts among those they play most, and a streamed one played far enough through is
 * kept (`requests/songs/autoKeep.ts`). A play
 * planned here counts as it starts and by its reports (`routes/play.ts`); one a device tells of by
 * commands alone, as after a while offline, counts the same way from what it tells.
 */
import { randomUUID } from 'node:crypto';
import { type MediaRef, mediaRefKey, type SongPlay } from '@auralis/schema';
import type { FastifyBaseLogger } from 'fastify';
import { indexedRow, topLevelOf } from '../libraryIndex/store.js';
import type { AutoKeep } from '../requests/songs/autoKeep.js';
import { keptTrack } from '../library/keptSongs.js';
import type { UpstreamReport } from './openPlays.js';
import { addClaim, followPodcast, unfollowedSince } from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { hasToldPlays } from '../store/devices.js';
import { isFeedEpisode } from '../store/feedEpisodes.js';
import { type ImportedPlay, keepHeardSong, lastHeardSong } from '../store/importedPlays.js';
import { streamedTrack } from '../store/streamedTracks.js';
import type { Reach } from '../upstream/reach.js';
import type { Caller, PlanEntry } from './types.js';
import { type JellyfinLine, jellyfinLine, jellyfinReports } from './jellyfinReports.js';
import { songOf } from '../library/cards.js';

/** Some of a song's play, as its device told it. */
export interface ToldListen {
  ref: MediaRef;
  /** When it was told of, in milliseconds since the epoch. */
  at: number;
  /** Seconds into the song. */
  position: number;
  /** Seconds listened since the last told, and by this play of the song altogether. */
  listened: number;
  heard: number;
  /** The first told of this play. */
  first: boolean;
}

/** A song left before this part of it was skipped. */
const HEARD_WHOLE = 0.9;

/** A song that goes back to before this part of it, once heard whole, plays again. */
const STARTS_AGAIN = 0.1;

/** A play that begins further into a song than this, in seconds, goes on with it. */
const BEGINS_WITHIN_S = 5;

/** A play of a song that is here, as it is kept; null for a song Auralis does not know. */
export function songPlay(
  db: Db,
  ref: MediaRef,
  { at, position, listened, planned }: Omit<SongPlay, 'ref'>,
): ImportedPlay | null {
  const song = songOf(db, ref);
  if (song === null) return null;
  const { title, artist, duration } = song;
  const skipped = duration !== null && position < duration * HEARD_WHOLE;
  const playedMs = Math.round(listened * 1000);
  return { title, artist, trackId: mediaRefKey(ref), at, playedMs, skipped, planned };
}

export class PlayCounts {
  /** Each device's line to Jellyfin, by `userId deviceId`, kept for every play it makes. */
  private readonly lines = new Map<string, JellyfinLine>();

  constructor(
    private readonly options: {
      db: Db;
      reach: Reach;
      /** Keeps a song played far enough through; null while songs cannot be kept. */
      autoKeep: AutoKeep | null;
      now: () => number;
      log: FastifyBaseLogger;
    },
  ) {}

  /** The line `deviceId`'s reports reach Jellyfin through. */
  line(userId: string, deviceId: string): JellyfinLine {
    const key = `${userId} ${deviceId}`;
    const line = this.lines.get(key) ?? jellyfinLine(this.options.log);
    this.lines.set(key, line);
    return line;
  }

  /**
   * Playing a thing makes it the person's own: a track's album, or itself, as played. Playing an
   * episode follows its podcast, even one they unfollowed before. A song streamed from outside the library
   * is nobody's, and neither is an episode that plays from its podcast's feed.
   */
  claim(userId: string, played: MediaRef, at: number): void {
    const { db } = this.options;
    const ref = this.kept(played);
    if (ref.source === 'ytmusic' || isFeedEpisode(ref)) return;
    const top = topLevelOf(db, ref);
    if (indexedRow(db, top.source, top.id)?.kind !== 'podcast') {
      addClaim(db, userId, top, 'played', at);
    } else if (!unfollowedSince(db, userId, top, at)) followPodcast(db, userId, top, at);
  }

  /** What a streamed song's play is told of, `heard` seconds of it told before. */
  keeping(userId: string, id: string, duration: number, heard = 0) {
    return this.options.autoKeep?.play(userId, id, duration, heard) ?? (() => undefined);
  }

  /**
   * What a play planned here of these songs, each from its `start` in the plan of `duration` seconds, is told of:
   * how much of each was heard, kept as each is over (`end`, as the play closes). With `goesOn` it carries on
   * what commands told of the first, and so it does when it begins inside that. Of a device that tells its
   * plays by itself nothing is kept.
   */
  hearing(
    { id: userId, deviceId }: Caller,
    entries: readonly PlanEntry[],
    duration: number,
    goesOn: boolean,
  ) {
    const { db, now, log } = this.options;
    const lengthOf = (n: number) => (entries[n + 1]?.start ?? duration) - entries[n]!.start;
    let on = 0;
    let within = 0;
    let carriesOn = goesOn;
    let isBegun = false;
    /** What was heard of the song it is on: since when, and for how many seconds. */
    let heard: { at: number; listened: number } | null = null;
    const end = () => {
      const [entry, was, isMore] = [entries[on], heard, carriesOn];
      heard = null;
      carriesOn &&= was === null;
      if (entry === undefined || was === null) return;
      try {
        if (hasToldPlays(db, deviceId)) return;
        const { ref } = entry.entry;
        const began = Math.round(was.at);
        const before = isMore ? lastHeardSong(db, userId, mediaRefKey(ref), began) : undefined;
        const at = before?.at ?? began;
        const listened = was.listened + (before?.playedMs ?? 0) / 1000;
        const play = songPlay(db, ref, { at, position: within, listened, planned: true });
        if (play !== null) keepHeardSong(db, userId, play, now());
      } catch (err) {
        log.warn({ err }, 'a song played could not be counted');
      }
    };
    const report = ({ position, listened }: Pick<UpstreamReport, 'position' | 'listened'>) => {
      const to = Math.max(
        0,
        entries.findLastIndex(({ start }) => start <= position),
      );
      const place = position - (entries[to]?.start ?? 0);
      if (!isBegun && listened > 0) {
        isBegun = true;
        if (place - listened > BEGINS_WITHIN_S) {
          carriesOn = true;
          [on, within] = [to, place - listened];
        }
      }
      let left = listened;
      const hear = (seconds: number) => {
        if (seconds <= 0) return;
        heard ??= { at: now() - left * 1000, listened: 0 };
        heard.listened += seconds;
        left -= seconds;
      };
      // Played on into another song since, it heard out those before that one.
      while (on < to) {
        const rest = Math.max(0, Math.min(left, lengthOf(on) - within));
        hear(rest);
        within += rest;
        end();
        [on, within] = [on + 1, 0];
      }
      const length = lengthOf(on);
      const isAgain = within >= length * HEARD_WHOLE && place < length * STARTS_AGAIN;
      if (to < on || isAgain) {
        end();
        on = to;
      }
      hear(left);
      within = place;
    };
    return { report, end };
  }

  /** Keeps what a device told of a song as heard; not the first of its play, with what was before. */
  private hear(caller: Caller, ref: MediaRef, { at, position, listened, first }: ToldListen): void {
    const { db, now } = this.options;
    if (listened <= 0 || hasToldPlays(db, caller.deviceId)) return;
    const before = first ? undefined : lastHeardSong(db, caller.id, mediaRefKey(ref), at);
    const play = songPlay(db, ref, {
      at: before?.at ?? Math.round(at - listened * 1000),
      position,
      listened: listened + (before?.playedMs ?? 0) / 1000,
      planned: true,
    });
    if (play !== null) keepHeardSong(db, caller.id, play, now());
  }

  /** Counts what a device told of a play of a song that no play planned here reports. */
  async told(caller: Caller, told: ToldListen) {
    const { db, reach } = this.options;
    const { ref: played, position, listened, heard, first } = told;
    this.hear(caller, played, told);
    const ref = this.kept(played);
    if (ref.source === 'ytmusic') {
      const duration = streamedTrack(db, ref.id)?.duration ?? 0;
      this.keeping(caller.id, ref.id, duration, heard - listened)({ position, listened });
      return;
    }
    if (ref.source !== 'jellyfin' || !first) return;
    const row = indexedRow(db, ref.source, ref.id);
    // Their own stands when it cannot be asked what it reaches, as for a play planned here.
    const own = { client: reach.own(caller).jellyfin, household: false };
    const acting =
      row !== undefined && reach.household('jellyfin') !== null
        ? await reach.pick(caller, 'jellyfin', row).catch(() => own)
        : own;
    if (acting === null || acting.client === null || acting.household) return;
    // Jellyfin counts a song at its start and times it by its own clock, so the two go together.
    const track = { id: ref.id, offset: 0, duration: row?.duration ?? position };
    const playId = randomUUID().replace(/-/g, '');
    const line = this.line(caller.id, caller.deviceId);
    const reports = jellyfinReports(acting.client, [track], playId, line);
    reports.start();
    reports.close({ position, listened, paused: true });
  }

  /** A song kept into the library is the track it was kept as. */
  private kept(ref: MediaRef): MediaRef {
    return ref.source === 'ytmusic' ? (keptTrack(this.options.db, ref.id) ?? ref) : ref;
  }
}
