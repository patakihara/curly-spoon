/**
 * Jellyfin hears of the play as the person: a start when it is planned, progress with each
 * report, and a stop when it closes or goes idle, each naming the track the position falls in and
 * the position within it. Jellyfin takes no listening time: it times the play itself, leaving out
 * the time it is told the track was paused. It counts a music track played at its start and keeps
 * no resume point for it (recorded), so a plan always starts at 0. The reports are a side effect of
 * playing, never what plays it: the plan, the report or the close they come with never waits for
 * Jellyfin's answer, and one Jellyfin does not take is logged.
 */
import type { FastifyBaseLogger } from 'fastify';
import type { JellyfinClient } from '../adapters/jellyfin/client.js';
import type { UpstreamReport } from './openPlays.js';

/** One track of a plan, by its Jellyfin id, where it sits in the plan. */
export interface PlannedTrack {
  id: string;
  offset: number;
  duration: number;
}

type ReportKind = 'playing' | 'progress' | 'stopped';

/** One report waiting to reach Jellyfin, for the play `playSessionId`. */
interface WaitingReport {
  playSessionId: string;
  kind: ReportKind;
  send: () => Promise<void>;
}

/** A device's reports to Jellyfin, from every play it makes: see `jellyfinLine`. */
export interface JellyfinLine {
  give: (report: WaitingReport) => void;
}

/**
 * The line a device's reports reach Jellyfin through: one at a time, in the order given, each
 * only once Jellyfin has answered the one before, so a play's start, progress and stop, and the
 * stop of a device's play before the start of its next, arrive in order. Giving a report never
 * waits for Jellyfin, so a slow Jellyfin never slows the player. While Jellyfin is slow, a play
 * keeps at most one progress report waiting: a newer one takes its place, since Jellyfin needs
 * only where the play is now. A start or a stop is never dropped. One Jellyfin does not take goes
 * to `log`, and the next goes ahead as if it had.
 */
export function jellyfinLine(log: FastifyBaseLogger): JellyfinLine {
  const waiting: WaitingReport[] = [];
  let sending = false;
  const drain = async () => {
    sending = true;
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      try {
        await next.send();
      } catch (error) {
        const { kind, playSessionId } = next;
        log.warn({ err: error, playSessionId }, `Jellyfin did not take a ${kind} report`);
      }
    }
    sending = false;
  };
  return {
    give: (report) => {
      if (report.kind === 'progress') {
        const last = waiting.findLastIndex((w) => w.playSessionId === report.playSessionId);
        if (waiting[last]?.kind === 'progress') {
          waiting[last] = report;
          return;
        }
      }
      waiting.push(report);
      if (!sending) void drain();
    },
  };
}

/**
 * A play's reports to Jellyfin, as the person whose client `jellyfin` is, under `playSessionId`,
 * through its device's `line`. A report whose position falls in another track than the one playing
 * stops that one where the last report left it and starts the new one. Each is worked out from
 * where the one given before left the play, and given to the line without waiting for Jellyfin.
 */
export function jellyfinReports(
  jellyfin: JellyfinClient,
  played: readonly PlannedTrack[],
  playSessionId: string,
  line: JellyfinLine,
) {
  const first = played[0];
  if (first === undefined) throw new Error('a plan has at least one track');
  /** The track a position falls in, and the position within it. */
  const at = (position: number) => {
    const track = played.findLast((t) => t.offset <= position) ?? first;
    return { track, within: Math.min(position - track.offset, track.duration) };
  };
  let playing = first;
  let within = 0;
  const tell = (kind: ReportKind, send: () => Promise<void>) =>
    line.give({ playSessionId, kind, send });
  const start = (paused: boolean) => {
    const report = { itemId: playing.id, position: within, paused, playSessionId };
    tell('playing', () => jellyfin.reportStart(report));
  };
  const stop = () => {
    const report = { itemId: playing.id, position: within, playSessionId };
    tell('stopped', () => jellyfin.reportStopped(report));
  };
  return {
    /** Tells Jellyfin the first track started, at its start. */
    start: () => start(false),
    report: ({ position, paused }: UpstreamReport) => {
      const now = at(position);
      if (now.track !== playing) {
        stop();
        playing = now.track;
        within = now.within;
        start(paused);
        return;
      }
      within = now.within;
      const report = { itemId: playing.id, position: within, paused, playSessionId };
      tell('progress', () => jellyfin.reportProgress(report));
    },
    /** Tells Jellyfin the track playing stopped: where `last` is, if it is in that track. */
    close: (last?: UpstreamReport) => {
      if (last !== undefined) {
        const now = at(last.position);
        if (now.track === playing) within = now.within;
      }
      stop();
    },
  };
}
