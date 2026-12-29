/**
 * How a library list is put in order: by title, by its author, host or artist (`sub`), or
 * shuffled by a seed, so the same seed over the same entries always gives the same order.
 */
import { type LibraryEntry } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { shuffle, sortEntries } from './sort.js';

const entry = (id: string, title: string, sub: string | null): LibraryEntry => ({
  ref: { source: 'abs', id },
  kind: 'book',
  title,
  creators: sub === null ? [] : [sub],
  sub,
  parent: null,
  art: null,
  progress: null,
  availability: { kind: 'owned' },
});

const ids = (entries: LibraryEntry[]) => entries.map((e) => e.ref.id);

describe('sorting a library list', () => {
  it('by title ignores case and reads numbers as numbers, then breaks a tie by sub, then by ref', () => {
    const entries = [
      entry('d', 'book 10', null),
      entry('c', 'Book 2', 'Zed'),
      entry('b', 'book 2', 'Amy'),
      entry('a', 'Book 2', 'amy'),
    ];

    expect(ids(sortEntries(entries, 'title', null))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('by artist sorts by sub, breaks a tie by title, then by ref, and puts an entry with no sub last', () => {
    const entries = [
      entry('e', 'Alpha', null),
      entry('d', 'Beta', 'Le Guin'),
      entry('c', 'Alpha', 'le guin'),
      entry('b', 'Alpha', 'Le Guin'),
      entry('a', 'Zeta', 'Duncan'),
    ];

    expect(ids(sortEntries(entries, 'artist', null))).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('reads names as the household does, in Finnish: Å, Ä and Ö come after Z', () => {
    const entries = [
      entry('a', 'Öljy', 'Östen'),
      entry('b', 'Äiti', 'Ärrä'),
      entry('c', 'Åland', 'Åke'),
      entry('d', 'Zebra', 'Zorro'),
      entry('e', 'Alpha', 'Aino'),
    ];

    expect(ids(sortEntries(entries, 'title', null))).toEqual(['e', 'd', 'c', 'b', 'a']);
    expect(ids(sortEntries(entries, 'artist', null))).toEqual(['e', 'd', 'c', 'b', 'a']);
  });
});

describe('the seeded shuffle', () => {
  it('shuffles every item into place by Fisher–Yates, keeping every one', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];

    const shuffled = shuffle(items, 1);

    expect([...shuffled].sort()).toEqual(items);
    expect(shuffle(items, 1)).toEqual(shuffled);
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
