/**
 * What the player did that the server has yet to answer for: its commands, each with its own id and
 * time, in order, in the browser's storage, so a reload or a closed tab loses none. They are sent
 * from here, live or once the server is reached again, and leave only once it has answered; one sent
 * twice applies once. Each person has a log of their own, by their Auralis id: what one did waits
 * there until they sign in on this browser again, whoever does meanwhile. Every tab shares it, so it
 * is read anew each time. A browser that refuses storage keeps them for as long as the page lives.
 */
import { Command } from '@auralis/schema';

/** The part of `localStorage` the log uses. */
export interface LogStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Where `person`'s commands are kept. */
export const logKey = (person: string) => `auralis.commands.${person}`;

export interface CommandLog {
  add(...commands: Command[]): void;
  /** The oldest `most`, in order. */
  first(most: number): Command[];
  /** Forgets the commands of these ids. */
  drop(ids: readonly string[]): void;
  /** Names the entries `ids` lists by the ids given for them, in every command still held. */
  rename(ids: ReadonlyMap<string, string>): void;
  empty(): boolean;
}

export const browserStorage = (): LogStorage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** `command` with the entries it names under the ids `ids` gives them. */
function renamed(command: Command, ids: ReadonlyMap<string, string>): Command {
  const own = (id: string) => ids.get(id) ?? id;
  switch (command.type) {
    case 'jump':
    case 'started':
    case 'position':
      return { ...command, itemId: own(command.itemId) };
    case 'remove':
      return { ...command, itemIds: command.itemIds.map(own) };
    case 'move':
      return {
        ...command,
        itemId: own(command.itemId),
        before: command.before === null ? null : own(command.before),
      };
    case 'shuffle':
      return command.order === undefined ? command : { ...command, order: command.order.map(own) };
    default:
      return command;
  }
}

/** A log kept in the page alone, for as long as nobody is known to be signed in. */
export const pageLog = (): CommandLog => createCommandLog('', null);

export function createCommandLog(
  person: string,
  storage: LogStorage | null = browserStorage(),
): CommandLog {
  const key = logKey(person);
  /** The commands themselves, once storage would not take them. */
  let held: Command[] | null = storage === null ? [] : null;

  const read = (): Command[] => {
    if (held !== null) return held;
    try {
      const stored: unknown = JSON.parse(storage!.getItem(key) ?? '[]');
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
        storage!.setItem(key, JSON.stringify(commands));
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
    rename: (ids) => write(read().map((command) => renamed(command, ids))),
    empty: () => read().length === 0,
  };
}
