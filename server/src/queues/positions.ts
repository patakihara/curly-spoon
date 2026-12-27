/**
 * What a device tells its session of where it was in an entry (`position`), passed on to the item's
 * upstream as a progress report is. While the device holds the play that covers the entry, that play
 * reports it and counts its listening (`openPlays.ts`). Otherwise, as after a while offline, a book or
 * an episode gets a play of its own on Audiobookshelf, opened and closed at once with the position and
 * the listening told since; music, which has no resume point to keep, counts as `listens.ts` says.
 *
 * The newest wins: one Audiobookshelf has progress newer than goes nowhere. Audiobookshelf dates what
 * it is told by when it hears it, so what this server sent is known again by that date and stands at
 * the time it was made: a device's later commands are not taken for older than its earlier ones.
 *
 * Auralis holds every such position itself first (`held_progress`), in the same write as the session,
 * and lets go once Audiobookshelf has it: a household play tells no upstream. What Audiobookshelf does
 * not take counts wherever the person's place shows meanwhile, and is told again, with its listening, as
 * the person next plays or sends commands: with the next report of the item's own play, or alone.
 */
import { type MediaRef, mediaRefKey } from '@auralis/schema';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import type { MediaProgress } from '../adapters/audiobookshelf/schemas.js';
import { AdapterError } from '../adapters/http/fetch.js';
import { indexedRow } from '../libraryIndex/store.js';
import type { OpenPlays } from '../routes/openPlays.js';
import type { Db } from '../store/connection.js';
import {
  dropHeld,
  heldHere,
  heldOf,
  heldTaken,
  keepHeld,
  oweHeld,
  owedSince,
} from '../store/heldProgress.js';
import type { Heard, QueueEntry } from '../store/listening.js';
import type { Reach } from '../upstream/reach.js';
import { awaitedVideo } from '../youtube/awaited.js';
import type { Listens } from './listens.js';
import type { Caller, HeldPlan, Log } from './sessions.js';

/** Where a device was in an entry: from its item's start, at `at` (ms). */
export interface ToldPosition {
  entry: QueueEntry;
  ms: number;
  /** Seconds listened since the one told before. */
  listened: number;
  paused: boolean;
  at: number;
  /** What it counts for; null when nothing was listened to. */
  counted: Counted | null;
}

/** What is counted of an entry's play so far, and whether this is the first of it no play reports. */
export interface Counted {
  heard: Heard;
  first: boolean;
}

/** What is logged when Audiobookshelf did not take a position. */
export const POSITION_FAILED =
  'a position could not be told to Audiobookshelf; Auralis holds it and tells it later';

/** How long what Audiobookshelf did not take waits before it is told again. */
export const OWED_RESEND_MS = 60_000;

const CLIENT_VERSION = '0.0.0';

const ownerOf = ({ id, deviceId }: Caller) => ({ userId: id, deviceId });

const sameEntry = (a: QueueEntry, b: QueueEntry) =>
  mediaRefKey(a.ref) === mediaRefKey(b.ref) && (a.chapter ?? null) === (b.chapter ?? null);

/** Where `entry`'s item starts in a plan, in seconds; null when the plan does not play the entry. */
function startOf(plan: HeldPlan, entry: QueueEntry): number | null {
  if (plan.ref === mediaRefKey(entry.ref)) return 0;
  return plan.entries.find((e) => sameEntry(e.entry, entry))?.start ?? null;
}

export class Positions {
  /** What is being told of each item, by `userId ref`: the next waits for it. */
  private readonly telling = new Map<string, Promise<void>>();
  /** The date Audiobookshelf gave what was last sent it of each item, and when that was made. */
  private readonly sent = new Map<string, { lastUpdate: number; at: number }>();

  constructor(
    private readonly options: {
      db: Db;
      reach: Reach;
      open: OpenPlays;
      listens: Listens;
      now: () => number;
      log: Log;
    },
  ) {}

  /**
   * What is counted of an entry's play once `listened` seconds more are told, now. The device's play reports an entry it plays, unless it has been
   * through it already and this is another play of it.
   */
  heard(caller: Caller, entry: QueueEntry, before: Heard | undefined, listened: number): Counted {
    const toldAt = this.options.now();
    if (before !== undefined) {
      return { heard: { ...before, seconds: before.seconds + listened, toldAt }, first: false };
    }
    const held = this.options.open.holding(ownerOf(caller), (plan) => startOf(plan, entry));
    const playId = held === null || held.been ? null : held.playId;
    return { heard: { seconds: listened, toldAt, playId }, first: playId === null };
  }

  /**
   * Holds a position in Auralis, unless what is held is newer, with its listening owed to
   * Audiobookshelf; write it with the session. False when what is held is newer.
   */
  hold(caller: Caller, { entry: { ref }, ms, listened, at }: ToldPosition): boolean {
    if (ref.source !== 'abs') return true;
    const { db, now } = this.options;
    const duration = indexedRow(db, ref.source, ref.id)?.duration ?? 0;
    const position = duration > 0 ? Math.min(ms / 1000, duration) : ms / 1000;
    keepHeld(db, caller.id, ref, { position, duration }, at);
    oweHeld(db, caller.id, ref, listened, now());
    return heldOf(db, caller.id, ref)?.updatedAt === at;
  }

  /** Passes positions on, in order, each item's newest with all its listening; never fails. */
  tell(caller: Caller, told: readonly ToldPosition[]): void {
    for (const ref of new Set(told.map((t) => mediaRefKey(t.entry.ref)))) {
      const own = told.filter((t) => mediaRefKey(t.entry.ref) === ref);
      this.queue(caller, own[0]!.entry.ref, own);
    }
  }

  /** Tells Audiobookshelf again what it did not take, at most once in `OWED_RESEND_MS`; never fails. */
  resend(caller: Caller): void {
    const { db, now } = this.options;
    for (const ref of owedSince(db, caller.id, now() - OWED_RESEND_MS)) {
      // Audiobookshelf is told once it has the episode, which then goes by its own id.
      if (awaitedVideo(ref) !== null) continue;
      if (this.telling.has(`${caller.id} ${mediaRefKey(ref)}`)) continue;
      oweHeld(db, caller.id, ref, 0, now());
      this.queue(caller, ref, []);
    }
  }

  private queue(caller: Caller, ref: MediaRef, told: readonly ToldPosition[]): void {
    this.inTurn(caller, ref, () =>
      ref.source === 'abs' ? this.pass(caller, ref, told) : this.songs(caller, told),
    );
  }

  /** Does `tell` once what is being told of `ref` is; a failure is logged. */
  private inTurn({ id }: Pick<Caller, 'id'>, ref: MediaRef, tell: () => Promise<void>): void {
    const key = `${id} ${mediaRefKey(ref)}`;
    const before = this.telling.get(key) ?? Promise.resolve();
    const mine: Promise<void> = before
      .then(tell)
      .catch((err: unknown) => this.options.log.warn({ err, ref }, POSITION_FAILED))
      .finally(() => {
        if (this.telling.get(key) === mine) this.telling.delete(key);
      });
    this.telling.set(key, mine);
  }

  /** Waits for what is being told of `ref`, or of everything; never fails. */
  async settled(caller?: Caller, ref?: MediaRef): Promise<void> {
    if (caller === undefined || ref === undefined) await Promise.all(this.telling.values());
    else await this.telling.get(`${caller.id} ${mediaRefKey(ref)}`);
  }

  /** Each through the play that reports its entry, else as a listen of its own. */
  private async songs(caller: Caller, told: readonly ToldPosition[]): Promise<void> {
    const { open, listens } = this.options;
    for (const { entry, ms, listened, paused, at, counted } of told) {
      const position = ms / 1000;
      const reported = await open.tell(
        ownerOf(caller),
        (plan) => (plan.playId === counted?.heard.playId ? startOf(plan, entry) : null),
        { position, listened, paused },
        at,
      );
      if (reported || counted === null) continue;
      const { heard, first } = counted;
      await listens.told(caller, {
        ref: entry.ref,
        position,
        listened,
        heard: heard.seconds,
        first,
      });
    }
  }

  /**
   * Gives Audiobookshelf what it is owed of `ref`, with what was just `told`. What it did not take
   * stays held, and owed.
   */
  private async pass(caller: Caller, ref: MediaRef, told: readonly ToldPosition[]): Promise<void> {
    const { db, open, now } = this.options;
    if (awaitedVideo(ref) !== null) return;
    const acting = await this.acting(caller, ref);
    if (acting === null || acting.household) return heldHere(db, caller.id, ref);
    const { client } = acting;
    const lastUpdate = (await this.progress(client, ref))?.lastUpdate ?? 0;
    const upstream = this.madeAt(caller, ref, lastUpdate);
    const held = heldOf(db, caller.id, ref);
    if (held === undefined) return;
    if (held.updatedAt <= upstream) return dropHeld(db, caller.id, ref);

    const newer = told.filter((t) => t.at > upstream).sort((a, b) => a.at - b.at);
    const listened = newer.reduce((sum, t) => sum + t.listened, 0);
    // What was told of a time Audiobookshelf has since heard of is not counted again.
    const stale = told.reduce((sum, t) => sum + t.listened, 0) - listened;
    if (stale > 0) oweHeld(db, caller.id, ref, -stale, now());
    const last = newer.at(-1);
    if (last === undefined) {
      // Its next report takes the rest along.
      if (open.heldBy(ownerOf(caller)) === mediaRefKey(ref)) return;
    } else {
      // The device's play adds to a report what else is owed.
      oweHeld(db, caller.id, ref, -listened, now());
      const report = { position: last.ms / 1000, listened, paused: last.paused };
      const place = (plan: HeldPlan) => startOf(plan, last.entry);
      let reported = false;
      try {
        reported = await open.tell(ownerOf(caller), place, report, last.at);
      } finally {
        if (!reported) oweHeld(db, caller.id, ref, listened, now());
      }
      if (reported) {
        heldTaken(db, caller.id, ref, last.at);
        return this.noteSent(caller, client, ref, last.at);
      }
    }
    const { position, untold, updatedAt } = heldOf(db, caller.id, ref) ?? held;
    await this.playOnce(caller, client, ref, { position, listened: untold }, lastUpdate);
    oweHeld(db, caller.id, ref, -untold, now());
    heldTaken(db, caller.id, ref, updatedAt);
    await this.noteSent(caller, client, ref, updatedAt);
  }

  /**
   * Notes that the play of `ref` Audiobookshelf just closed left it as it was at `at`. With no answer it
   * stands as Audiobookshelf dates it.
   */
  closed(caller: Pick<Caller, 'id'>, abs: AbsClient, ref: MediaRef, at: number): void {
    this.inTurn(caller, ref, () => this.noteSent(caller, abs, ref, at).catch(() => undefined));
  }

  /** Notes the date Audiobookshelf gave what it was just told, made at `at`. */
  private async noteSent(caller: Pick<Caller, 'id'>, abs: AbsClient, ref: MediaRef, at: number) {
    const lastUpdate = (await this.progress(abs, ref))?.lastUpdate;
    if (lastUpdate === undefined) return;
    this.sent.set(`${caller.id} ${mediaRefKey(ref)}`, { lastUpdate, at });
  }

  /**
   * A play opened and closed at once, with a report. It is no play of the device's own there. Refused,
   * it throws; left without an answer, only when Audiobookshelf's progress is still dated `lastUpdate`,
   * as it then never heard it.
   */
  private async playOnce(
    caller: Caller,
    abs: AbsClient,
    ref: MediaRef,
    { position, listened }: { position: number; listened: number },
    lastUpdate: number,
  ): Promise<void> {
    const show = this.showOf(ref);
    // Audiobookshelf closes a device's other plays when it opens one, so this one names another.
    const device = { deviceId: `${caller.deviceId}-told`, clientVersion: CLIENT_VERSION };
    const session = await (show === null
      ? abs.play(ref.id, device)
      : abs.playEpisode(show, ref.id, device));
    const duration =
      session.duration ?? session.audioTracks.reduce((sum, t) => sum + (t.duration ?? 0), 0);
    try {
      await abs.closeSession(session.id, {
        currentTime: Math.min(position, duration),
        timeListened: listened,
        duration,
      });
    } catch (err) {
      const refused = err instanceof AdapterError && err.status !== undefined;
      if (refused || (await this.progress(abs, ref))?.lastUpdate === lastUpdate) throw err;
    }
  }

  /**
   * When the person was where Audiobookshelf's progress of `lastUpdate` has them (ms): that date, or
   * when it was made, for one this server sent.
   */
  madeAt(caller: Caller, ref: MediaRef, lastUpdate: number): number {
    const sent = this.sent.get(`${caller.id} ${mediaRefKey(ref)}`);
    return sent?.lastUpdate === lastUpdate ? sent.at : lastUpdate;
  }

  private progress(abs: AbsClient, ref: MediaRef): Promise<MediaProgress | null> {
    const show = this.showOf(ref);
    return show === null ? abs.findMyProgress(ref.id) : abs.findMyEpisodeProgress(show, ref.id);
  }

  private showOf(ref: MediaRef): string | null {
    const row = indexedRow(this.options.db, ref.source, ref.id);
    return row?.kind === 'episode' ? row.parentId : null;
  }

  /** Who acts for the person on `ref`, as a play of it would; null when nobody can. */
  private async acting(
    caller: Caller,
    ref: MediaRef,
  ): Promise<{ client: AbsClient; household: boolean } | null> {
    const { db, reach } = this.options;
    const row = indexedRow(db, ref.source, ref.id);
    if (row !== undefined && reach.household('abs') !== null) return reach.pick(caller, 'abs', row);
    const own = reach.own(caller).abs;
    return own === null ? null : { client: own, household: false };
  }
}
