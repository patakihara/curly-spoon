/**
 * What a play counts for beyond its session, once: the item becomes the person's own, Jellyfin counts
 * a song of theirs, and a streamed song played far enough through is kept (`music/autoKeep.ts`). A play
 * planned here counts as it starts and by its reports (`routes/play.ts`); one a device tells of by
 * commands alone, as after a while offline, counts the same way from what it tells.
 */
import { randomUUID } from 'node:crypto';
import type { MediaRef } from '@auralis/schema';
import type { FastifyBaseLogger } from 'fastify';
import { indexedRow, topLevelOf } from '../libraryIndex/store.js';
import type { AutoKeep } from '../music/autoKeep.js';
import { keptTrack } from '../requests/songs/kept.js';
import { type JellyfinLine, jellyfinLine, jellyfinReports } from '../routes/jellyfinPlay.js';
import { addClaim, followShow, unfollowedSince } from '../store/claims.js';
import type { Db } from '../store/connection.js';
import { isFeedEpisode } from '../store/feedEpisodes.js';
import { streamedTrack } from '../store/streamedTracks.js';
import type { Reach } from '../upstream/reach.js';
import type { Caller } from './sessions.js';

/** Some of a song's play, as its device told it. */
export interface ToldListen {
  ref: MediaRef;
  /** Seconds into the song. */
  position: number;
  /** Seconds listened since the last told, and by this play of the song altogether. */
  listened: number;
  heard: number;
  /** The first told of this play. */
  first: boolean;
}

export class Listens {
  /** Each device's line to Jellyfin, by `userId deviceId`, kept for every play it makes. */
  private readonly lines = new Map<string, JellyfinLine>();

  constructor(
    private readonly options: {
      db: Db;
      reach: Reach;
      /** Keeps a song played far enough through; null while songs cannot be kept. */
      autoKeep: AutoKeep | null;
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
   * episode follows its show, even one they unfollowed before. A song streamed from outside the library
   * is nobody's, and neither is an episode that plays from its show's feed.
   */
  claim(userId: string, played: MediaRef, at: number): void {
    const { db } = this.options;
    const ref = this.kept(played);
    if (ref.source === 'ytmusic' || isFeedEpisode(ref)) return;
    const top = topLevelOf(db, ref);
    if (indexedRow(db, top.source, top.id)?.kind !== 'show') {
      addClaim(db, userId, top, 'played', at);
    } else if (!unfollowedSince(db, userId, top, at)) followShow(db, userId, top, at);
  }

  /** What a streamed song's play is told of, `heard` seconds of it told before. */
  keeping(userId: string, id: string, duration: number, heard = 0) {
    return this.options.autoKeep?.play(userId, id, duration, heard) ?? (() => undefined);
  }

  /** Counts what a device told of a play of a song that no play planned here reports. */
  async told(caller: Caller, { ref: played, position, listened, heard, first }: ToldListen) {
    const { db, reach } = this.options;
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
