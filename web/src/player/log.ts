/**
 * What the player did that the server has yet to answer for: its commands, each with its own id and
 * time, in order, in the browser's storage, so a reload or a closed tab loses none. They are sent
 * from here, live or once the server is reached again, and leave only once it has answered; one sent
 * twice applies once. Every tab shares the one log, so it is read anew each time. A browser that
 * refuses storage keeps them for as long as the page lives.
 */
import { Command } from '@auralis/schema';

/** The part of `localStorage` the log uses. */
export interface LogStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LOG_KEY = 'auralis.commands';

export interface CommandLog {
  add(...commands: Command[]): void;
  /** The oldest `most`, in order. */
  first(most: number): Command[];
  /** Forgets the commands of these ids. */
  drop(ids: readonly string[]): void;
  empty(): boolean;
}

const browserStorage = (): LogStorage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function createCommandLog(storage: LogStorage | null = browserStorage()): CommandLog {
  /** The commands themselves, once storage would not take them. */
  let held: Command[] | null = storage === null ? [] : null;

  const read = (): Command[] => {
    if (held !== null) return held;
    try {
      const stored: unknown = JSON.parse(storage!.getItem(LOG_KEY) ?? '[]');
      if (!Array.isArray(stored)) return [];
      return stored.flatMap((one) => {
        const command = Command.safeParse(one);
        return command.success ? [command.data] : [];
      });
    } catch {
      return [];
    }
  };
  const write = (commands: Command[]) => {
    if (held === null) {
      try {
        storage!.setItem(LOG_KEY, JSON.stringify(commands));
        return;
      } catch {
        // Full, or refused: they are kept in the page alone from here.
      }
    }
    held = commands;
  };

  return {
    add: (...commands) => write([...read(), ...commands]),
    first: (most) => read().slice(0, most),
    drop(ids) {
      const gone = new Set(ids);
      write(read().filter(({ id }) => !gone.has(id)));
    },
    empty: () => read().length === 0,
  };
}
