/** The player's commands to its device's session, each with an id of its own and when it was made. */
import { type Command, CommandsAnswer, ErrorResponse } from '@auralis/schema';
import { type ApiClient, reached } from '../api/client';

/** What a command does, short of its id and time. */
export type Told = Command extends infer C
  ? C extends Command
    ? Omit<C, 'id' | 'at'>
    : never
  : never;

/** How long the server has to answer before it counts as out of reach. */
export const ANSWER_WITHIN_MS = 10_000;

/** A random UUID. `crypto.randomUUID` is missing on a page served over plain HTTP, as at home. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/** `told` as a command, made now unless `at` says when. */
export const made = (told: Told, at = Date.now()): Command =>
  ({ id: newId(), at, ...told }) as Command;

/**
 * Whether the server had an answer to give: not one that failed on its way, nor a server that broke
 * (500) or asks for less (429).
 */
export const answers = <A extends { response: Response; error?: unknown }>(
  answered: A | null,
): answered is A => reached(answered) && ![429, 500].includes(answered.response.status);

/**
 * What came of a batch sent. `taken`: each of its commands is settled. `signedOut`: the sign-in is
 * gone. `refused`: something in it will never be taken. `conflict`: it was not for the session as it is,
 * or whose it is. `failing`: the server broke on it. `busy`: the server, or whatever answered for it,
 * takes nothing now. `away`: nothing answered. Only `taken` lets go of a command by itself.
 */
export type Verdict = 'taken' | 'signedOut' | 'refused' | 'conflict' | 'failing' | 'busy' | 'away';

/** What the server's own refusals mean; any other says nothing of the commands. */
const VERDICTS: Record<number, Verdict> = {
  400: 'refused',
  401: 'signedOut',
  409: 'conflict',
  413: 'refused',
  422: 'refused',
  500: 'failing',
};

export interface Sent {
  verdict: Verdict;
  /** The session after them, and what became of each; null unless they were taken. */
  answer: CommandsAnswer | null;
}

/** Sends `commands`, `person`'s doing, in order, each under its own id and time. */
export async function sendCommands(
  api: ApiClient,
  person: string | null,
  commands: Command[],
): Promise<Sent> {
  const answered = await api
    .POST('/api/sessions/this/commands', {
      body: { sentAt: Date.now(), ...(person === null ? {} : { person }), commands },
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    })
    .catch(() => null);
  if (!reached(answered)) return { verdict: 'away', answer: null };
  const answer = CommandsAnswer.safeParse(answered.data);
  if (answer.success) return { verdict: 'taken', answer: answer.data };
  // What is not in the server's own words came from something between.
  const said = ErrorResponse.safeParse(answered.error).success;
  return { verdict: (said ? VERDICTS[answered.response.status] : null) ?? 'busy', answer: null };
}
