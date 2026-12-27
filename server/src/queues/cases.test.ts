/** The recorded cases (`schema/cases/queue.json`), held to the engine and to the schema. */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  Command,
  CommandResult,
  entryIds,
  groupId,
  type MediaRef,
  Queue,
  type QueuedItem,
  type QueueType,
} from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { casesFile, type RecordedCases } from './cases.js';

const file = readFileSync(new URL('../../../schema/cases/queue.json', import.meta.url), 'utf8');
const { things, starts, cases } = JSON.parse(file) as RecordedCases;

type Shown = Omit<Queue, 'type' | 'position' | 'digest' | 'rev'>;
const entriesOf = ({ current, user, context, line }: Shown): QueuedItem[] => [
  ...(current === null ? [] : [current]),
  ...user,
  ...(context?.items ?? []),
  ...line,
];

const nameOf = ({ ref, list }: { ref?: MediaRef | undefined; list?: string | undefined }) =>
  ref ?? list;

describe('[M2.layers/a] the recorded cases', () => {
  it('are what the engine does today; `pnpm gen` writes them again', () => {
    // Compared as text and shown by line, so a failure names the case.
    expect(casesFile().split('\n')).toEqual(file.split('\n'));
  });

  it('are in the API’s own words: each command, result and queue parses as the routes take and answer it', () => {
    for (const { name, command, result, start, after } of cases) {
      if (command !== undefined) expect(Command.parse(command), name).toEqual(command);
      const answered = { ...result, id: command?.id ?? cases[0]!.command!.id };
      expect(CommandResult.parse(answered), name).toEqual(answered);
      for (const queues of [starts[start]!.queues, after.queues]) {
        for (const [type, queue] of Object.entries(queues) as [QueueType, Shown][]) {
          const whole = { ...queue, type, position: null, digest: null, rev: 0 };
          expect(Queue.parse(whole), name).toEqual(whole);
        }
      }
    }
  });

  it('cover every command that changes a queue, each in every style, and each by a name of its own', () => {
    const inStyle = (style: string) =>
      new Set(cases.filter((c) => c.name.startsWith(style)).map((c) => c.command?.type ?? 'style'));
    const others = ['position', 'speed'];
    const all = Command.options.map((o) => o.shape.type.value).filter((t) => !others.includes(t));
    for (const style of ['youtube', 'spotify', 'auralis']) {
      expect([...inStyle(style)].sort(), style).toEqual([...all, 'style'].sort());
    }
    expect(new Set(cases.map(({ name }) => name)).size).toBe(cases.length);
  });

  it('leave a player able to know every id: from the start, the command, or what the result names', () => {
    for (const { name, player, start, command, result, after } of cases) {
      if (!player || command === undefined) continue;
      const { queues, picks } = starts[start]!;
      // What comes into view of a cut list, a player has not seen before.
      if (Object.values(queues).some(({ more }) => more.user + more.context + more.line > 0))
        continue;
      const known = new Set([
        ...Object.values(queues)
          .flatMap(entriesOf)
          .map(({ itemId }) => itemId),
        ...[...picks, ...(result.entries ?? [])].map(({ itemId }) => itemId),
        command.id,
      ]);
      const groups = new Set(Object.values(queues).flatMap((q) => q.groups.map(({ id }) => id)));
      if (command.type === 'add') {
        groups.add(groupId(command.id));
        const { of } = command;
        const whole = things.find(
          (t) => of !== undefined && isDeepStrictEqual(nameOf(t), nameOf(of)),
        );
        for (const id of entryIds(command.id, whole?.entries ?? [])) known.add(id);
      }
      for (const queue of Object.values(after.queues)) {
        for (const { itemId } of entriesOf(queue)) {
          expect(known.has(itemId), `${name}: ${itemId}`).toBe(true);
        }
        for (const { id } of queue.groups) expect(groups.has(id), `${name}: ${id}`).toBe(true);
      }
    }
  });
});
