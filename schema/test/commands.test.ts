import { describe, expect, it } from 'vitest';
import { generateKotlin } from '../codegen/kotlin.js';
import { buildOpenApiDocument } from '../codegen/openapi.js';
import {
  Command,
  COMMANDS_MAX,
  CommandsAnswer,
  CommandsBody,
  ErrorResponse,
  type Route,
} from '../src/index.js';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const made = { id: uuid(1), at: 1_760_000_000_000 };
const song = { source: 'jellyfin', id: '7c8b8e35000000000000000000000000' } as const;

describe('a command', () => {
  it.each([
    { type: 'add', refs: [{ ref: song, itemId: uuid(2) }, { ref: song }], how: 'now', start: 1 },
    { type: 'add', refs: [{ ref: { source: 'abs', id: 'a-book' } }], how: 'now', from: 90_000 },
    { type: 'next' },
    { type: 'back' },
    { type: 'jump', itemId: uuid(2), again: 1 },
    { type: 'started', itemId: uuid(2), ref: song, chapter: 3, again: 2 },
    { type: 'position', itemId: uuid(2), ms: 12_000, listened: 9.5, paused: true },
    { type: 'position', itemId: uuid(2), ms: 9, listened: 1, paused: false, backTo: uuid(3) },
    { type: 'remove', itemIds: [uuid(2)] },
    { type: 'move', itemId: uuid(2), before: null },
    { type: 'clear', queue: 'music' },
    { type: 'switch', queue: 'spoken' },
    { type: 'shuffle', on: true, order: [uuid(3), uuid(2)] },
    { type: 'repeat', mode: 'one' },
  ])('$type is read whole', (command) => {
    expect(Command.parse({ ...made, ...command })).toEqual({ ...made, ...command });
  });

  it('without an id, a time or a type known here is refused', () => {
    expect(Command.safeParse({ at: made.at, type: 'next' }).success).toBe(false);
    expect(Command.safeParse({ id: made.id, type: 'next' }).success).toBe(false);
    expect(Command.safeParse({ ...made, type: 'rewind' }).success).toBe(false);
  });

  it(`is sent with at most ${COMMANDS_MAX - 1} others, and never none`, () => {
    const commands = Array.from({ length: COMMANDS_MAX + 1 }, (_, n) => ({
      id: uuid(n),
      at: made.at,
      type: 'next',
    }));
    const { at: sentAt } = made;
    const batch = commands.slice(1);
    expect(CommandsBody.safeParse({ sentAt, commands: batch }).success).toBe(true);
    expect(CommandsBody.safeParse({ commands: batch }).success).toBe(false);
    expect(CommandsBody.safeParse({ sentAt, commands }).success).toBe(false);
    expect(CommandsBody.safeParse({ sentAt, commands: [] }).success).toBe(false);
  });

  it('generates a Kotlin class of its own under one sealed interface, its answer beside it', () => {
    const route = {
      method: 'POST',
      path: '/api/commands',
      operationId: 'commands',
      summary: 'commands',
      responseDescription: 'commands',
      response: CommandsAnswer,
      access: 'member',
      body: CommandsBody,
    } as const satisfies Route;
    const doc = JSON.parse(JSON.stringify(buildOpenApiDocument([route], ErrorResponse))) as object;
    const kotlin = generateKotlin(doc, 'test');
    expect(kotlin).toContain('@Serializable\nsealed interface Command\n');
    expect(kotlin).toContain(
      '@Serializable\n@SerialName("jump")\ndata class JumpCommand(\n    val id: String,\n' +
        '    val at: Long,\n    val itemId: String,\n    val again: Long? = null,\n) : Command\n',
    );
    expect(kotlin).toContain('    val commands: List<Command>,\n');
    expect(kotlin).toContain('    val tracks: List<PlaybackTrack>?,\n');
    expect(kotlin).toContain('    val upcoming: List<UpcomingEntry>,\n');
  });
});
