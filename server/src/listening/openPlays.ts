/**
 * The playback sessions Auralis holds open: one per plan, direct play, transcode or Jellyfin. Each
 * is held for the person and device that planned it, under the ref it plays, and only they reach
 * it. A device holds at most one; planning again closes the one before, and a device's plans are
 * taken one at a time, so two at once leave it holding the later. One nothing has asked for
 * or reported on within its idle time is closed, so an abandoned transcode never keeps ffmpeg
 * running on the server and an abandoned session never lingers upstream.
 * Held in memory: a restart forgets them, and a player then plans again.
 */
import { type ProgressAnswer, type ProgressReport } from '@auralis/schema';
import type { HeldPlan, PlanEntry } from './types.js';
import type { ServerJob } from '../jobs/schedule.js';

/**
 * How far the listening time reported may run ahead of the server's own clock, in seconds, over
 * all of a play's reports together: the client measures it, and the two clocks and the requests'
 * trips differ. A report that uses some leaves that much less for the next.
 */
const LISTENED_SLACK_S = 2;

/** Closer than this, in seconds, a paused player is still where it was. */
const SAME_PLACE_S = 0.5;

/** A report as an upstream is told it: in order, bounded, with no number of its own. */
export type UpstreamReport = Omit<ProgressReport, 'seq'>;

export interface OpenPlay {
  playId: string;
  userId: string;
  deviceId: string;
  /** The ref's key the plan was for, `abs:<id>` or `jellyfin:<id>`. */
  ref: string;
  /** What the plan plays as the listening session queues it, each where it starts in the plan. */
  entries: readonly PlanEntry[];
  /** The whole item's length in seconds; a reported position never goes past it. */
  duration: number;
  /** How long it is held with nothing asked of it, in milliseconds. */
  idleMs: number;
  /** Tells the upstream where the person is and how long they listened, as that person. */
  report: (report: UpstreamReport) => Promise<void>;
  /**
   * Closes the session upstream, as the person who opened it, with a last report when given, and
   * what is known of it. None is given once the person has been elsewhere in it on another device.
   */
  close: (report?: UpstreamReport, last?: LastReport) => Promise<void>;
}

export interface LastReport {
  /**
   * When its place was last listened at: a close that adds no listening says nothing newer than the
   * report before it.
   */
  at: number;
  /** Whether it only repeats a report the upstream took: telling it again could undo a newer place. */
  isTold: boolean;
}

interface Held extends OpenPlay {
  /** When it was opened. */
  openedAt: number;
  lastSeen: number;
  /** When the last report was taken, or the play opened; listening is counted from here. */
  lastReportAt: number;
  /** Where the last report left the person, if one came. */
  lastPosition?: number;
  /** When that report was: before `lastReportAt` while the upstream has not answered a newer one. */
  lastPositionAt: number;
  /** The number of the newest report taken; one no newer is dropped. */
  lastSeq?: number;
  /** How far the listening counted so far runs ahead of the server's clock, in seconds. */
  ahead: number;
  /** Which of its entries it has been in, by index. */
  been: Set<number>;
  /** Whether another device has since reported a place in the same item. */
  isPassed: boolean;
}

interface Owner {
  userId: string;
  deviceId: string;
}

/** Where an entry starts in a plan, in seconds; null when the plan does not play it. */
export type Place = (plan: HeldPlan) => number | null;

const planHeld = ({ playId, ref, entries }: Held): HeldPlan => ({ playId, ref, entries });

/** Which of a play's entries `position` falls in: the last started by then. */
const entryAt = ({ entries }: Held, position: number) =>
  Math.max(
    0,
    entries.findLastIndex((e) => e.start <= position),
  );

/** How often held plays are checked for idleness, besides on every playback request. */
const SWEEP_EVERY_MS = 60_000;

export class OpenPlays {
  private readonly held = new Map<string, Held>();
  /** Each device's newest plan being taken, by `userId deviceId`; the next waits for it. */
  private readonly planning = new Map<string, Promise<unknown>>();

  constructor(private readonly options: { now: () => number }) {}

  /** Takes `plan` for a device once every plan that device asked for before it is taken. */
  async planOn<T>(owner: Owner, plan: () => Promise<T>): Promise<T> {
    const key = `${owner.userId} ${owner.deviceId}`;
    const before = this.planning.get(key) ?? Promise.resolve();
    const taken = before.catch(() => undefined).then(plan);
    this.planning.set(key, taken);
    try {
      return await taken;
    } finally {
      if (this.planning.get(key) === taken) this.planning.delete(key);
    }
  }

  /** Holds `play` for its device, closing whatever that device held before. */
  async open(play: OpenPlay): Promise<void> {
    await this.closeDevice(play.userId, play.deviceId, play.playId);
    const now = this.options.now();
    this.held.set(play.playId, {
      ...play,
      openedAt: now,
      lastSeen: now,
      lastReportAt: now,
      lastPositionAt: now,
      ahead: 0,
      been: new Set([0]),
      isPassed: false,
    });
  }

  /** Closes what a device holds, when it plans something new; `keep` is the new plan's own id. */
  async closeDevice(userId: string, deviceId: string, keep?: string): Promise<void> {
    for (const held of [...this.held.values()]) {
      if (held.userId === userId && held.deviceId === deviceId && held.playId !== keep) {
        await this.end(held);
      }
    }
  }

  /**
   * Closes every play of `ref` (a ref key) this person holds, on any device, opened no later than
   * `before`, as `closeDevice` closes one: each once the plans its device asked for before are
   * taken. A late report or close for it then reaches nothing. Never fails.
   */
  async closeHeld(userId: string, ref: string, before: number): Promise<void> {
    const plays = [...this.held.values()].filter(
      (held) => held.userId === userId && held.ref === ref && held.openedAt <= before,
    );
    await Promise.all(
      plays.map((play) =>
        this.planOn(play, async () => {
          if (this.held.get(play.playId) === play) await this.end(play);
        }),
      ),
    );
  }

  /** The plan this person's device holds under `playId`: its id, ref key and entries; or null. */
  planOf(playId: string, owner: Owner): HeldPlan | null {
    const held = this.owned(playId, owner);
    return held === null ? null : planHeld(held);
  }

  /** The ref key of the play a device holds now, or null when it holds none. */
  heldBy(owner: Owner): string | null {
    return this.heldOn(owner)?.ref ?? null;
  }

  /** The play a device holds of what `place` finds in it, and whether it has been there; or null. */
  holding(owner: Owner, place: Place): { playId: string; been: boolean } | null {
    const held = this.heldOn(owner);
    const start = held === undefined ? null : place(planHeld(held));
    if (held === undefined || start === null) return null;
    return { playId: held.playId, been: held.been.has(entryAt(held, start)) };
  }

  /**
   * Up to when the play a device holds of what `place` finds in it has counted listening (ms); what is
   * told of a later time is its to count. Null when it holds none.
   */
  countedTo(owner: Owner, place: Place): number | null {
    const held = this.heldOn(owner);
    return held === undefined || place(planHeld(held)) === null ? null : held.lastReportAt;
  }

  /**
   * Notes that a device was somewhere in `ref` (a ref key) at `at`, by a play or a command: the plays of
   * it the person's other devices hold are behind from then.
   */
  passed({ userId, deviceId }: Owner, ref: string, at: number): void {
    for (const held of this.held.values()) {
      if (held.userId !== userId || held.deviceId === deviceId || held.ref !== ref) continue;
      if (held.lastReportAt < at) held.isPassed = true;
    }
  }

  /** Whether this person holds a play of `ref` (a ref key), on any device. */
  isPlaying(userId: string, ref: string): boolean {
    return [...this.held.values()].some((held) => held.userId === userId && held.ref === ref);
  }

  private heldOn(owner: Owner): Held | undefined {
    return [...this.held.values()].find(
      (h) => h.userId === owner.userId && h.deviceId === owner.deviceId,
    );
  }

  /** The play, if this person's device opened it under this ref, marked as just asked for. */
  touch(playId: string, owner: Owner & { ref: string }): OpenPlay | null {
    const held = this.owned(playId, owner);
    if (held !== null) held.lastSeen = this.options.now();
    return held;
  }

  /**
   * Passes a report on, if this person's device holds the play: the position kept within the
   * item, and the listening time within the time since the last report taken, so a bogus report
   * never counts more listening than there was time for. A report no newer than one already
   * taken, late or repeated, is dropped. Says whether the report was taken, and the number of the
   * last one taken; null when the device holds no such play.
   */
  async report(
    playId: string,
    owner: Owner,
    report: ProgressReport,
  ): Promise<ProgressAnswer | null> {
    const held = this.owned(playId, owner);
    if (held === null) return null;
    const now = this.options.now();
    held.lastSeen = now;
    if (held.lastSeq !== undefined && report.seq <= held.lastSeq) {
      return { taken: false, lastSeq: held.lastSeq };
    }
    const before = { lastSeq: held.lastSeq, lastReportAt: held.lastReportAt, ahead: held.ahead };
    const bounded = this.bounded(held, report);
    // Left paused while another device went on, it says nothing new, as when its page closes.
    const isSilent = held.lastPosition === undefined && bounded.report.listened === 0;
    if (held.isPassed && report.paused && (isSilent || this.repeats(held, bounded.report))) {
      held.lastSeq = report.seq;
      return { taken: false, lastSeq: report.seq };
    }
    // Taken before the upstream answers, so a report sent alongside counts only what is left.
    held.lastSeq = report.seq;
    held.lastReportAt = now;
    held.ahead = bounded.ahead;
    held.been.add(entryAt(held, bounded.report.position));
    try {
      await held.report(bounded.report);
    } catch (error) {
      // Not taken upstream: the client reports the same listening again, under the same number
      // or a newer one.
      if (held.lastSeq === report.seq) Object.assign(held, before);
      throw error;
    }
    this.pass(held, now);
    // A newer report taken meanwhile keeps its own position.
    if (held.lastSeq === report.seq) {
      Object.assign(held, { lastPosition: bounded.report.position, lastPositionAt: now });
    }
    return { taken: true, lastSeq: report.seq };
  }

  /**
   * Passes on what a device tells of an entry of the play it holds, as it was at `at`: `placed` is
   * where the entry starts in the plan, and the report's place is within it. Says whether the device
   * holds a play of that entry, whose listening is then this play's to count: at `at` or before the
   * last report taken, it is counted already. It takes no report number, so the player's own go on.
   */
  async tell(owner: Owner, place: Place, report: UpstreamReport, at: number): Promise<boolean> {
    const held = this.heldOn(owner);
    const start = held === undefined ? null : place(planHeld(held));
    if (held === undefined || start === null) return false;
    held.lastSeen = this.options.now();
    if (at <= held.lastReportAt) return true;
    const before = { lastReportAt: held.lastReportAt, ahead: held.ahead };
    const bounded = this.bounded(held, { ...report, position: start + report.position }, at);
    held.lastReportAt = at;
    held.ahead = bounded.ahead;
    held.been.add(entryAt(held, bounded.report.position));
    try {
      await held.report(bounded.report);
    } catch (error) {
      if (held.lastReportAt === at) Object.assign(held, before);
      throw error;
    }
    this.pass(held, at);
    if (held.lastReportAt === at) {
      Object.assign(held, { lastPosition: bounded.report.position, lastPositionAt: at });
    }
    return true;
  }

  /**
   * Stops holding the play, if this person's device opened it, and closes it with `report`; with
   * a report no newer than one already taken, at the last position taken with no listening added.
   * Says whether `report` told where the person is now; null when the device holds no such play.
   */
  async finish(
    playId: string,
    owner: Owner,
    report?: ProgressReport,
  ): Promise<{ taken: boolean } | null> {
    const held = this.owned(playId, owner);
    if (held === null) return null;
    this.held.delete(playId);
    if (report === undefined) {
      await held.close();
      return { taken: false };
    }
    const last = this.bounded(held, report).report;
    const isHeard = last.listened > 0;
    if (this.stale(held, report) || this.repeats(held, last) || (held.isPassed && !isHeard)) {
      await this.closeAsTaken(held);
      return { taken: false };
    }
    const at = isHeard ? this.options.now() : held.lastReportAt;
    if (isHeard) this.pass(held, at);
    await held.close(last, { at, isTold: false });
    return { taken: true };
  }

  /** Closes every play nothing has asked for within its idle time. */
  async sweep(): Promise<void> {
    const now = this.options.now();
    for (const held of [...this.held.values()]) {
      if (now - held.lastSeen > held.idleMs) await this.end(held);
    }
  }

  /** That, now and then. */
  sweepJob(): ServerJob {
    return { name: 'open-plays', everyMs: SWEEP_EVERY_MS, run: () => this.sweep() };
  }

  /** Closes everything held, when the server stops. */
  async closeAll(): Promise<void> {
    for (const held of [...this.held.values()]) await this.end(held);
  }

  private stale(held: Held, report: ProgressReport): boolean {
    return held.lastSeq !== undefined && report.seq <= held.lastSeq;
  }

  /**
   * The report as it may reach the upstream, and how far the listening counted then runs ahead of
   * the server's clock: listening may use what is left of the slack, never the whole slack again.
   */
  private bounded(
    held: Held,
    report: UpstreamReport,
    at = this.options.now(),
  ): { report: UpstreamReport; ahead: number } {
    const elapsed = Math.max(0, (at - held.lastReportAt) / 1000);
    const listened = Math.min(
      report.listened,
      Math.max(0, elapsed + LISTENED_SLACK_S - held.ahead),
    );
    return {
      report: {
        position: Math.min(report.position, held.duration),
        listened,
        paused: report.paused,
      },
      ahead: Math.max(0, held.ahead + listened - elapsed),
    };
  }

  /** Whether a report adds no listening, and no place but the one last taken. */
  private repeats({ lastPosition }: Held, { position, listened }: UpstreamReport): boolean {
    return (
      listened === 0 &&
      lastPosition !== undefined &&
      Math.abs(position - lastPosition) < SAME_PLACE_S
    );
  }

  /** Notes that `held` was reported on at `at`: the person's other plays of it are behind from then. */
  private pass(held: Held, at: number): void {
    held.isPassed = false;
    this.passed(held, held.ref, at);
  }

  /**
   * Closes a play where the last report taken left the person, adding no listening; with no report when
   * none came, or when another device has been in it since.
   */
  private async closeAsTaken(held: Held): Promise<void> {
    if (held.lastPosition === undefined || held.isPassed) return held.close();
    const report = { position: held.lastPosition, listened: 0, paused: true };
    await held.close(report, { at: held.lastPositionAt, isTold: true });
  }

  private owned(playId: string, owner: Owner & { ref?: string }): Held | null {
    const held = this.held.get(playId);
    if (held === undefined || held.userId !== owner.userId || held.deviceId !== owner.deviceId) {
      return null;
    }
    return owner.ref === undefined || held.ref === owner.ref ? held : null;
  }

  /**
   * Closes a play nobody closed: at the last reported position with no listening added, or with
   * no report when none came, so a plan never played writes no progress.
   */
  private async end(held: Held): Promise<void> {
    this.held.delete(held.playId);
    // A failed close loses nothing more than the upstream's own stale-session sweep cleans up.
    await this.closeAsTaken(held).catch(() => undefined);
  }
}
