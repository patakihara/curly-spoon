/**
 * What the player's tests stand in for: time, moved by hand, the engine that plays a plan, and the
 * session the server answers.
 */
import {
  type PlaybackPlan,
  type QueueType,
  type QueueView,
  type QueueViewItem,
  type SessionView,
  type UpcomingEntry,
} from '@auralis/schema';
import { type Player, type PlayerOptions, type ProgressReport } from '../playback';
import { type Clock } from './store';

/** A clock the test moves by hand: its time and the timers due by it. */
export class FakeClock implements Clock {
  time = 1_000_000;
  private timers = new Map<number, { at: number; fn: () => void }>();
  private next = 0;
  now() {
    return this.time;
  }
  setTimeout(fn: () => void, ms: number) {
    this.timers.set(++this.next, { at: this.time + ms, fn });
    return this.next;
  }
  clearTimeout(handle: unknown) {
    this.timers.delete(handle as number);
  }
  /** Moves on `ms`, running each timer as its time comes. */
  async advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, t]) => t.at <= end)
        .sort(([, a], [, b]) => a.at - b.at)[0];
      if (due === undefined) break;
      this.timers.delete(due[0]);
      this.time = due[1].at;
      due[1].fn();
      await settle();
    }
    this.time = end;
    await settle();
  }
}

/**
 * Lets every pending promise and fetch answer run: 20 turns of the event loop, each a
 * `setImmediate`, never a real timer, so a fired fake timer costs no wall-clock time and a loaded
 * machine only slows the work, not the waiting.
 */
export const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** An engine stand-in: what the store asked of it, and its callbacks to fire. */
export class FakeEngine implements Player {
  calls: string[] = [];
  position: number;
  paused = true;
  rate = 1;
  cut: number | null = null;
  closedWith: ProgressReport | undefined | null = null;
  /** Closing the play fails, as when the network is gone. */
  closeFails = false;
  constructor(
    readonly plan: PlaybackPlan,
    readonly options: PlayerOptions,
  ) {
    this.position = plan.startAt;
  }
  preload() {
    this.calls.push('preload');
  }
  /** Whether it can go on in the plan answered for what it plays. */
  adopts = true;
  adopted: PlaybackPlan | null = null;
  adopt(plan: PlaybackPlan) {
    if (this.adopts) this.adopted = plan;
    return this.adopts;
  }
  dropped = false;
  drop() {
    this.dropped = true;
    this.paused = true;
  }
  async play() {
    this.calls.push('play');
    if (this.cut !== null && this.position >= this.cut) {
      this.options.onStop?.();
      return;
    }
    this.paused = false;
  }
  pause() {
    this.calls.push('pause');
    this.paused = true;
  }
  async seek(position: number) {
    this.calls.push(`seek ${position}`);
    this.position = position;
  }
  setRate(rate: number) {
    this.rate = rate;
  }
  stopAt(position: number | null) {
    this.calls.push(`stopAt ${position}`);
    this.cut = position;
    if (position !== null && this.position >= position) {
      this.paused = true;
      this.options.onStop?.();
    }
  }
  async destroy(report?: ProgressReport) {
    this.closedWith = report;
    if (this.closeFails) throw new TypeError('Failed to fetch');
  }
  /** Its audio waits to load: none of the time that passes is heard. */
  stuck = false;
  private went = 0;
  get listened() {
    if (!this.stuck) this.went += 3600;
    return this.went;
  }
  /** Plays on to `position`, as timeupdate would say. */
  at(position: number) {
    this.position = position;
    this.options.onPosition?.(position);
  }
  /** Its audio fails for good, as the element's `error` event says. */
  fail() {
    this.options.onFailed?.();
  }
  /** Its audio begins to be heard, as the element's `playing` event says. */
  heard() {
    this.options.onPlaying?.();
  }
}

const hexOf = (name: string) =>
  [...name].map((letter) => letter.charCodeAt(0).toString(16)).join('');

/** A household song `title`, `seconds` long, as `upcoming` lists it, ready to play. */
export const song = (title: string, seconds = 60): UpcomingEntry => {
  const id = hexOf(title).padStart(32, '0').slice(-32);
  return {
    itemId: `00000000-0000-4000-8000-${id.slice(-12)}`,
    ref: { source: 'jellyfin', id },
    kind: 'track',
    title,
    sub: null,
    duration: seconds,
    queue: 'music',
    art: null,
    parent: null,
    autoplay: false,
    startAt: 0,
    tracks: [
      {
        url: `/api/media/jellyfin:${id}/tracks/0`,
        mime: 'audio/mpeg',
        duration: seconds,
        offset: 0,
        title,
      },
    ],
  };
};

const viewOf = (entry: UpcomingEntry): QueueViewItem => {
  const { itemId, ref, kind, title, sub, duration, art, parent, chapter } = entry;
  const view = { itemId, ref, kind, title, sub, duration, art, parent };
  return { ...view, ...(chapter === undefined ? {} : { chapter }) };
};

/** A queue playing `current`, then `user`. */
export const queueOf = (
  type: QueueType,
  current: UpcomingEntry | null = null,
  user: UpcomingEntry[] = [],
): QueueView => ({
  type,
  current: current === null ? null : viewOf(current),
  position: null,
  user: user.map(viewOf),
  context: null,
  line: [],
  going: null,
  groups: [],
  more: { user: 0, context: 0, line: 0 },
  digest: null,
  rev: 1,
  autoplay: null,
  played: [],
});

/** This device's session, the music queue driven unless `over` says otherwise. */
export const sessionOf = ({
  music = queueOf('music'),
  spoken = queueOf('spoken'),
  ...over
}: Partial<Omit<SessionView, 'queues'>> & {
  music?: QueueView;
  spoken?: QueueView;
}): SessionView => ({
  person: 'kara',
  rev: 1,
  style: 'youtube',
  active: 'music',
  switchAfterCurrent: null,
  switchAtEnd: null,
  shuffle: false,
  repeat: 'off',
  currents: { music: null, spoken: null },
  upcoming: [],
  ...over,
  queues: { music, spoken },
});
