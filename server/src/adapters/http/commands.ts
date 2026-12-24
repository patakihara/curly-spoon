/** Test support: the body that sends commands to a session as they happen, each with a new id. */
import { randomUUID } from 'node:crypto';
import type { Command, CommandsBody } from '@auralis/schema';

/** A command short of its id and time, which `told` gives it. */
export type Told = Command extends infer C
  ? C extends Command
    ? Omit<C, 'id' | 'at'>
    : never
  : never;

/** A time still to come counts as now, whatever clock the test's server runs on. */
const NOW = Number.MAX_SAFE_INTEGER;

export const told = (...commands: Told[]): CommandsBody => ({
  sentAt: NOW,
  commands: commands.map((command) => ({ id: randomUUID(), at: NOW, ...command }) as Command),
});
