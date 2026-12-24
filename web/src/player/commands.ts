/** The player's commands to its device's session, each with an id of its own and when it was made. */
import { type Command, CommandsAnswer, type SessionView } from '@auralis/schema';
import { type ApiClient } from '../api/client';

/** What a command does, short of its id and time. */
export type Told = Command extends infer C
  ? C extends Command
    ? Omit<C, 'id' | 'at'>
    : never
  : never;

/** A random UUID. `crypto.randomUUID` is missing on a page served over plain HTTP, as at home. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/** Sends `told` as it happens. `session` is null when it failed; `status` is null with no answer. */
export async function tellSession(
  api: ApiClient,
  told: Told,
): Promise<{ status: number | null; session: SessionView | null }> {
  const command = { id: newId(), at: Date.now(), ...told } as Command;
  const answered = await api
    .POST('/api/sessions/this/commands', { body: { commands: [command] } })
    .catch(() => null);
  const answer = CommandsAnswer.safeParse(answered?.data);
  return {
    status: answered?.response.status ?? null,
    session: answer.success ? answer.data.session : null,
  };
}
