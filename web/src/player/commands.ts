/** The player's commands to its device's session, each with an id of its own and when it was made. */
import { type Command, CommandsAnswer, type SessionView } from '@auralis/schema';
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
 * Sends `commands` in order, each under its own id and time. `status` is null when the server could
 * not be reached; `session` is null when it did not answer with one.
 */
export async function sendCommands(
  api: ApiClient,
  commands: Command[],
): Promise<{ status: number | null; session: SessionView | null }> {
  const answered = await api
    .POST('/api/sessions/this/commands', {
      body: { sentAt: Date.now(), commands },
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    })
    .catch(() => null);
  if (!reached(answered)) return { status: null, session: null };
  const answer = CommandsAnswer.safeParse(answered.data);
  return {
    status: answered.response.status,
    session: answer.success ? answer.data.session : null,
  };
}
