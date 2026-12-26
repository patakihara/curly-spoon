import { describe, expect, it } from 'vitest';
import { entryIds, groupId, type MediaRef } from '../src/index.js';

const COMMAND = '3f0c9c52-7a4e-4d0b-9b1e-0123456789ab';
const song = (id: string): { ref: MediaRef } => ({ ref: { source: 'jellyfin', id } });
const chapter = (n: number) => ({ ref: { source: 'abs' as const, id: 'book' }, chapter: n });

describe('[M2.layers/a] the ids a whole thing’s entries go under', () => {
  it('are the command’s with their last 48 bits changed, the same wherever they are worked out', () => {
    // Recorded, so another player's copy of the rule can be held to the same answers.
    expect(entryIds(COMMAND, [song('a'), song('b'), chapter(0), chapter(1)]))
      .toMatchInlineSnapshot(`
      [
        "3f0c9c52-7a4e-4d0b-9b1e-f33a93055bba",
        "3f0c9c52-7a4e-4d0b-9b1e-0bbea1c2c029",
        "3f0c9c52-7a4e-4d0b-9b1e-cc70614c1123",
        "3f0c9c52-7a4e-4d0b-9b1e-59069c3740bc",
      ]
    `);
    expect(entryIds(COMMAND.toUpperCase(), [song('a')])).toEqual(entryIds(COMMAND, [song('a')]));
  });

  it('come from the entry and not its place, so an edited list names no other song by one', () => {
    const [a, b, c] = entryIds(COMMAND, [song('a'), song('b'), song('c')]);
    expect(entryIds(COMMAND, [song('c'), song('x'), song('a')])).toEqual([
      c,
      expect.not.stringMatching(b!),
      a,
    ]);
  });

  it('differ for the same song twice, and between commands', () => {
    const twice = entryIds(COMMAND, [song('a'), song('b'), song('a'), song('a')]);
    expect(new Set(twice).size).toBe(4);
    const other = COMMAND.replace('0123456789ab', '0123456789ac');
    expect(entryIds(other, [song('a')])).not.toEqual(entryIds(COMMAND, [song('a')]));
  });

  it('are valid and all different for a list of thousands', () => {
    const songs = Array.from({ length: 20_000 }, (_, n) => song(`track-${n}`));
    const ids = entryIds(COMMAND, songs);
    expect(new Set(ids).size).toBe(songs.length);
    expect(ids.every((id) => /^3f0c9c52-7a4e-4d0b-9b1e-[0-9a-f]{12}$/.test(id))).toBe(true);
  });
});

describe('[M2.layers/a] the ids of the things a command brings', () => {
  it('are the command’s own for the first, and others for the rest, no entry’s among them', () => {
    expect(groupId(COMMAND.toUpperCase())).toBe(COMMAND);
    // Recorded, as the entries' are.
    expect([groupId(COMMAND, 1), groupId(COMMAND, 2)]).toMatchInlineSnapshot(`
      [
        "3f0c9c52-7a4e-4d0b-9b1e-767dd1f444b5",
        "3f0c9c52-7a4e-4d0b-9b1e-8c22a803d16d",
      ]
    `);
    const ids = [0, 1, 2].map((n) => groupId(COMMAND, n));
    expect(new Set([...ids, ...entryIds(COMMAND, [song('a'), song('b')])]).size).toBe(5);
  });
});
