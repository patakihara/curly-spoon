/**
 * What a device tells its session of where it was in an entry (`position`), passed on to the item's
 * upstream as a progress report is. While the device holds the play that covers the entry, that play
 * reports it and counts its listening (`openPlays.ts`). Otherwise, as after a while offline, a book or
 * an episode gets a play of its own on Audiobookshelf, opened and closed at once with the position and
 * the listening told since; music has no resume point to keep.
 *
 * The newest wins: one Audiobookshelf has progress newer than goes nowhere. Audiobookshelf dates what
 * it is told by when it hears it, so what this server sent is known again by that date and stands at
 * the time it was made: a device's later commands are not taken for older than its earlier ones.
 *
 * Auralis holds every such position itself first (`held_progress`), in the same write as the session,
 * and lets go once Audiobookshelf has it: a household play tells no upstream, and one that
 * Audiobookshelf does not take still counts wherever the person's place shows, and is not sent again,
 * since that would count its listening twice.
 */
import { type MediaRef, mediaRefKey } from '@auralis/schema';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import type { MediaProgress } from '../adapters/audiobookshelf/schemas.js';
import { indexedRow } from '../libraryIndex/store.js';
import type { OpenPlays } from '../routes/openPlays.js';
import type { Db } from '../store/connection.js';
import { dropHeld, heldOf, keepHeld } from '../store/heldProgress.js';
import type { QueueEntry } from '../store/listening.js';
import type { Reach } from '../upstream/reach.js';
import type { Caller, HeldPlan, Log } from './sessions.js';

/** Where a device was in an entry: from its item's start, at `at` (ms). */
export interface ToldPosition {
  entry: QueueEntry;
  ms: number;
  /** Seconds listened since the one told before. */
  listened: number;
  paused: boolean;
  at: number;
}

/** What is logged when Audiobookshelf did not take a position. */
export const POSITION_FAILED =
  'a position could not be told to Audiobookshelf; Auralis holds it instead';

const CLIENT_VERSION = '0.0.0';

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
      now: () => number;
      log: Log;
    },
  ) {}

  /** Holds a position in Auralis, unless what is held is newer; write it with the session. */
  hold(caller: Caller, { entry: { ref }, ms, at }: ToldPosition): void {
    if (ref.source !== 'abs') return;
    const duration = indexedRow(this.options.db, ref.source, ref.id)?.duration ?? null;
    if (duration === null) return;
    const position = Math.min(ms / 1000, duration);
    keepHeld(this.options.db, caller.id, ref, { position, duration }, at);
  }

  /** Passes positions on, in order, each item's newest with all its listening; never fails. */
  tell(caller: Caller, told: readonly ToldPosition[]): void {
    for (const ref of new Set(told.map((t) => mediaRefKey(t.entry.ref)))) {
      const own = told.filter((t) => mediaRefKey(t.entry.ref) === ref);
      const key = `${caller.id} ${ref}`;
      const before = this.telling.get(key) ?? Promise.resolve();
      const mine: Promise<void> = before
        .then(() => this.pass(caller, own))
        .catch((err: unknown) =>
          this.options.log.warn({ err, ref: own[0]!.entry.ref }, POSITION_FAILED),
        )
        .finally(() => {
          if (this.telling.get(key) === mine) this.telling.delete(key);
        });
      this.telling.set(key, mine);
    }
  }

  /** Waits for what is being told of `ref`, or of everything; never fails. */
  async settled(caller?: Caller, ref?: MediaRef): Promise<void> {
    if (caller === undefined || ref === undefined) await Promise.all(this.telling.values());
    else await this.telling.get(`${caller.id} ${mediaRefKey(ref)}`);
  }

  private async pass(caller: Caller, told: readonly ToldPosition[]): Promise<void> {
    const { ref } = told[0]!.entry;
    const acting = ref.source === 'abs' ? await this.acting(caller, ref) : null;
    if (ref.source === 'abs' && (acting === null || acting.household)) return;
    let newer = [...told];
    if (acting !== null) {
      const upstream = await this.standsAt(caller, acting.client, ref);
      newer = newer.filter((t) => t.at > upstream);
    }
    newer.sort((a, b) => a.at - b.at);
    const last = newer.at(-1);
    if (last === undefined) return this.letGo(caller, ref, told);
    const report = {
      position: last.ms / 1000,
      listened: newer.reduce((sum, t) => sum + t.listened, 0),
      paused: last.paused,
    };
    const owner = { userId: caller.id, deviceId: caller.deviceId };
    const held = await this.options.open.tell(
      owner,
      (plan) => startOf(plan, last.entry),
      report,
      last.at,
    );
    if (acting === null) return;
    if (!held) await this.playOnce(caller, acting.client, ref, report);
    this.letGo(caller, ref, told);
    const lastUpdate = (await this.progress(acting.client, ref))?.lastUpdate;
    if (lastUpdate !== undefined) {
      this.sent.set(`${caller.id} ${mediaRefKey(ref)}`, { lastUpdate, at: last.at });
    }
  }

  /** A play opened and closed at once, with a report. It is no play of the device's own there. */
  private async playOnce(
    caller: Caller,
    abs: AbsClient,
    ref: MediaRef,
    { position, listened }: { position: number; listened: number },
  ): Promise<void> {
    const show = this.showOf(ref);
    // Audiobookshelf closes a device's other plays when it opens one, so this one names another.
    const device = { deviceId: `${caller.deviceId}-told`, clientVersion: CLIENT_VERSION };
    const session = await (show === null
      ? abs.play(ref.id, device)
      : abs.playEpisode(show, ref.id, device));
    const duration =
      session.duration ?? session.audioTracks.reduce((sum, t) => sum + (t.duration ?? 0), 0);
    await abs.closeSession(session.id, {
      currentTime: Math.min(position, duration),
      timeListened: listened,
      duration,
    });
  }

  /** Lets go of what Auralis holds of `ref`, unless it is newer than all of `told`. */
  private letGo(caller: Caller, ref: MediaRef, told: readonly ToldPosition[]): void {
    const held = heldOf(this.options.db, caller.id, ref);
    if (held !== undefined && told.some((t) => t.at >= held.updatedAt)) {
      dropHeld(this.options.db, caller.id, ref);
    }
  }

  /** When the person was last in `ref` as Audiobookshelf holds it (ms); 0 for never. */
  private async standsAt(caller: Caller, abs: AbsClient, ref: MediaRef): Promise<number> {
    const lastUpdate = (await this.progress(abs, ref))?.lastUpdate ?? 0;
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
