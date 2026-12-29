/** What the parts of listening share: who listens, on which device, and what a play of theirs holds. */
import type { QueueEntry } from '../store/listeningSessions.js';
import type { User } from '../store/users.js';

/** The signed-in person on one of their devices. */
export type Caller = User & { deviceId: string };

export interface Log {
  warn(detail: object, message: string): void;
}

/** One entry a plan plays, and where it starts in the plan, in seconds. */
export interface PlanEntry {
  entry: QueueEntry;
  start: number;
}

/**
 * A play the device holds: its play id, the ref key it was planned for, and the entries it plays,
 * in order.
 */
export interface HeldPlan {
  playId: string;
  ref: string;
  entries: readonly PlanEntry[];
}
