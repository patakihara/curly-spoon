/**
 * What a device tells its session of where it was in an entry (`position`), passed on to the item's
 * upstream as a progress report is. While the device holds the play that covers the entry, that play
 * reports it and counts its listening (`openPlays.ts`). Otherwise, as after a while offline, what was
 * listened to of a book or an episode reaches Audiobookshelf as a session of its own, dated when it was
 * (`lateListens.ts`), and a place with nothing listened to as a play opened and closed at once; music,
 * which has no resume point to keep, counts as `listens.ts` says.
 *
 * Of places the newest wins: one Audiobookshelf has progress newer than moves nothing. Listening counts
 * all the same. Audiobookshelf dates what a play tells it by when it hears it, so what this server sent
 * is known again by that date and stands at the time it was made: a device's later commands are not
 * taken for older than its earlier ones.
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
import { feedEpisode, isFeedEpisode } from '../store/feedEpisodes.js';
import {
  dateOwed,
  dropHeld,
  heldHere,
  heldOf,
  heldTaken,
  keepHeld,
  oweHeld,
  owedSince,
  takeOwed,
} from '../store/heldProgress.js';
import {
  forgetLate,
  keepLate,
  lateHere,
  type LateListen,
  lateSince,
  toldLate,
  triedLate,
  untoldLate,
} from '../store/lateListens.js';
import type { Heard, QueueEntry } from '../store/listening.js';
import type { Reach } from '../upstream/reach.js';
import { isAuralisOwn } from '../youtube/awaited.js';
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

/** What is logged when there is no account to tell of some listening. */
export const LISTENING_LOST =
  'Audiobookshelf has no such item for this person any more; what they listened to of it is not told';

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
   * Audiobookshelf; write it with the session. The plays other devices left open of it are behind from
   * then. False when what is held is newer.
   */
  hold(caller: Caller, { entry: { ref }, ms, listened, at }: ToldPosition): boolean {
    if (ref.source !== 'abs') return true;
    const { db, open, now } = this.options;
    const fromFeed = feedEpisode(db, ref);
    const duration = (fromFeed ?? indexedRow(db, ref.source, ref.id))?.duration ?? 0;
    const position = duration > 0 ? Math.min(ms / 1000, duration) : ms / 1000;
    keepHeld(db, caller.id, ref, { position, duration }, at);
    // One that plays from its feed is owed to nobody.
    if (!isFeedEpisode(ref)) oweHeld(db, caller.id, ref, listened, now());
    open.passed(ownerOf(caller), mediaRefKey(ref), at);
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
    const before = now() - OWED_RESEND_MS;
    const owed = [...owedSince(db, caller.id, before), ...lateSince(db, caller.id, before)];
    for (const ref of new Map(owed.map((r) => [mediaRefKey(r), r])).values()) {
      // Audiobookshelf is told once it has the episode, which then goes by its own id.
      if (isAuralisOwn(ref)) continue;
      if (this.telling.has(`${caller.id} ${mediaRefKey(ref)}`)) continue;
      oweHeld(db, caller.id, ref, 0, now());
      triedLate(db, caller.id, ref, now());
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
    // Held already, and there is nobody to tell.
    if (isFeedEpisode(ref)) return;
    const { db, open, now } = this.options;
    const owner = ownerOf(caller);
    const isPlays = ({ entry, at }: ToldPosition) =>
      at > (open.countedTo(owner, (plan) => startOf(plan, entry)) ?? Infinity);
    const reports = told.filter(isPlays);
    // Kept with its dates before anything is asked, which may fail.
    this.keepDates(
      caller,
      ref,
      told.filter((t) => !reports.includes(t)),
    );
    if (isAuralisOwn(ref)) return;
    const acting = await this.acting(caller, ref);
    if (acting === null || acting.household) {
      lateHere(db, caller.id, ref);
      return heldHere(db, caller.id, ref);
    }
    const { client } = acting;
    const lastUpdate = (await this.progress(client, ref))?.lastUpdate ?? 0;
    const upstream = this.madeAt(caller, ref, lastUpdate);
    // The device's play would take the person back there.
    this.keepDates(
      caller,
      ref,
      reports.filter((t) => t.at <= upstream),
    );
    const isHeld = open.heldBy(owner) === mediaRefKey(ref);
    if (!isHeld) dateOwed(db, caller.id, ref, now());
    let latest = await this.sendLate(caller, client, ref, upstream, lastUpdate);

    const held = heldOf(db, caller.id, ref);
    if (held === undefined) return;
    if (held.updatedAt <= upstream) return dropHeld(db, caller.id, ref, now());
    const newer = reports.filter((t) => t.at > upstream).sort((a, b) => a.at - b.at);
    const last = newer.at(-1);
    if (last === undefined) {
      // Its next report takes the rest along.
      if (isHeld) return;
    } else {
      // The device's play adds to a report what else is owed.
      const seconds = newer.reduce((sum, t) => sum + t.listened, 0);
      const listened = takeOwed(db, caller.id, ref, seconds, now());
      const report = { position: last.ms / 1000, listened, paused: last.paused };
      const place = (plan: HeldPlan) => startOf(plan, last.entry);
      let reported = false;
      try {
        reported = await open.tell(owner, place, report, last.at);
      } finally {
        if (!reported) oweHeld(db, caller.id, ref, listened, now());
      }
      if (reported) {
        heldTaken(db, caller.id, ref, last.at);
        await this.noteSent(caller, client, ref, last.at);
        return;
      }
      dateOwed(db, caller.id, ref, now());
      latest = await this.sendLate(caller, client, ref, upstream, latest);
    }
    const rest = heldOf(db, caller.id, ref);
    if (rest === undefined) return;
    await this.playOnce(caller, client, ref, rest.position, latest);
    heldTaken(db, caller.id, ref, rest.updatedAt);
    await this.noteSent(caller, client, ref, rest.updatedAt);
  }

  /** Keeps the listening of `told` by when it was, as far as it is still owed for what is held on `ref`. */
  private keepDates(caller: Caller, ref: MediaRef, told: readonly ToldPosition[]): void {
    const { db, now } = this.options;
    if (told.length === 0) return;
    const whose = { userId: caller.id, deviceId: caller.deviceId };
    db.transaction(() => {
      const end = heldOf(db, caller.id, ref)?.duration ?? 0;
      for (const t of [...told].sort((a, b) => a.at - b.at)) {
        const position = end > 0 ? Math.min(t.ms / 1000, end) : t.ms / 1000;
        const listened = takeOwed(db, caller.id, ref, t.listened, now());
        keepLate(db, whose, ref, { at: t.at, position, listened }, now());
      }
    })();
  }

  /**
   * Has `close` close a play of `ref` on Audiobookshelf that was last listened to at `at`, and notes that
   * date for what it left. It takes its turn: nothing told of `ref` meanwhile takes the date
   * Audiobookshelf gives it for a newer place, or has its own noted as this one's. With no answer to the
   * note it stands as Audiobookshelf dates it. Fails as `close` does.
   *
   * `close` is told whether what this server sent before its turn came is newer: then it is to leave the
   * place there alone, as Audiobookshelf takes any a close names, whatever its date. It answers whether
   * it named one, as only that has a date to note.
   */
  closing(
    caller: Pick<Caller, 'id'>,
    abs: AbsClient,
    ref: MediaRef,
    at: number,
    close: (isNewerThere: boolean) => Promise<boolean>,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      this.inTurn(caller, ref, async () => {
        const isNewerThere = (this.sent.get(`${caller.id} ${mediaRefKey(ref)}`)?.at ?? 0) > at;
        let names: boolean;
        try {
          names = await close(isNewerThere);
        } catch (err) {
          reject(err);
          return;
        }
        resolve();
        if (!names) return;
        await this.noteSent(caller, abs, ref, at).catch(() => undefined);
      });
    });
  }

  /**
   * Tells Audiobookshelf of the listening kept of `ref`, each stretch as of when it was. The one that
   * ends where what is held does brings that place along, unless `upstream`, when Audiobookshelf's was
   * made, is newer, or its progress is dated later, `lastUpdate`, as what was made before this but heard
   * after it is: the place is then left to be told alone. Answers the date its progress has then.
   *
   * The first progress of an item Audiobookshelf dates by when it hears of it, and never as finished. So
   * the stretch with the place goes first then, those before it change nothing, and the place is told
   * alone as well.
   */
  private async sendLate(
    caller: Caller,
    abs: AbsClient,
    ref: MediaRef,
    upstream: number,
    lastUpdate: number,
  ): Promise<number> {
    const { db, now } = this.options;
    let latest = lastUpdate;
    const isPlace = ({ endedAt }: LateListen) =>
      endedAt > upstream && endedAt === heldOf(db, caller.id, ref)?.updatedAt;
    const untold = untoldLate(db, caller.id, ref, now());
    if (latest === 0) untold.sort((a, b) => Number(isPlace(b)) - Number(isPlace(a)));
    for (const one of untold) {
      const isFirst = latest === 0;
      const brings = !isFirst && isPlace(one) && one.endedAt >= latest;
      if (!(await this.sendStretch(abs, ref, one))) continue;
      toldLate(db, one, now());
      if (brings) heldTaken(db, caller.id, ref, one.endedAt);
      const noted =
        isFirst || brings ? await this.noteSent(caller, abs, ref, one.endedAt) : undefined;
      latest = noted ?? Math.max(latest, one.endedAt);
    }
    return latest;
  }

  /**
   * Sends one stretch; false when Audiobookshelf refused it, which leaves it to be told again, or
   * forgotten when there is no such item for the person any more. Throws when it gave no answer.
   */
  private async sendStretch(abs: AbsClient, ref: MediaRef, one: LateListen): Promise<boolean> {
    const { db, log } = this.options;
    const row = indexedRow(db, ref.source, ref.id);
    const show = this.showOf(ref);
    try {
      await abs.syncLocalSession(
        {
          id: one.id,
          libraryItemId: show ?? ref.id,
          episodeId: show === null ? null : ref.id,
          mediaType: show === null ? 'book' : 'podcast',
          displayTitle: row?.title ?? '',
          startTime: one.beganFrom,
          currentTime: one.position,
          timeListening: one.listened,
          startedAt: one.startedAt,
          updatedAt: one.endedAt,
        },
        { deviceId: one.deviceId, clientVersion: CLIENT_VERSION },
      );
      return true;
    } catch (err) {
      const status = err instanceof AdapterError ? err.status : undefined;
      if (status === undefined) throw err;
      const isGone = status === 403 || (status === 500 && row === undefined);
      log.warn({ err, ref }, isGone ? LISTENING_LOST : POSITION_FAILED);
      if (isGone) forgetLate(db, one.id);
      return false;
    }
  }

  /** Notes the date Audiobookshelf gave what it was just told, made at `at`, and answers it. */
  private async noteSent(
    caller: Pick<Caller, 'id'>,
    abs: AbsClient,
    ref: MediaRef,
    at: number,
  ): Promise<number | undefined> {
    const lastUpdate = (await this.progress(abs, ref))?.lastUpdate;
    if (lastUpdate === undefined) return undefined;
    this.sent.set(`${caller.id} ${mediaRefKey(ref)}`, { lastUpdate, at });
    return lastUpdate;
  }

  /**
   * A play opened and closed at once at `position`, with nothing listened to. It is no play of the
   * device's own there. Refused, it throws; left without an answer, only when Audiobookshelf's progress
   * is still dated `lastUpdate`, as it then never heard it.
   */
  private async playOnce(
    caller: Caller,
    abs: AbsClient,
    ref: MediaRef,
    position: number,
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
        timeListened: 0,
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
