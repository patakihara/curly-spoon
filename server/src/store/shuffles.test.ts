import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase } from './connection.js';
import type { GroupFrom } from './listening.js';
import { createList, deleteList } from './lists.js';
import { savedShuffle, saveShuffle } from './shuffles.js';
import { upsertUser } from './users.js';

const album: GroupFrom = { kind: 'album', ref: { source: 'jellyfin', id: 'one' } };
const playlist: GroupFrom = { kind: 'playlist', ref: { source: 'jellyfin', id: 'one' } };

let db: Db;
let kara: string;
let otto: string;
beforeEach(() => {
  db = openDatabase(':memory:');
  [kara, otto] = ['kara', 'otto'].map(
    (username) => upsertUser(db, { username, role: 'member' }).id,
  ) as [string, string];
});
afterEach(() => db.close());

describe('[M2.layers/a] whether a person keeps an album or a list shuffled', () => {
  it('is as they last said of it, for them alone; never said, in order', () => {
    expect(savedShuffle(db, kara, album)).toBe(false);
    saveShuffle(db, kara, album, true, 5);
    expect(savedShuffle(db, kara, album)).toBe(true);
    expect(savedShuffle(db, kara, playlist)).toBe(false);
    expect(savedShuffle(db, otto, album)).toBe(false);
    saveShuffle(db, kara, album, false, 6);
    expect(savedShuffle(db, kara, album)).toBe(false);
  });

  it('is not undone by what was said before it and told later', () => {
    saveShuffle(db, kara, album, true, 5);
    saveShuffle(db, kara, album, false, 4);
    expect(savedShuffle(db, kara, album)).toBe(true);
  });

  it('is kept of a list of theirs till that is deleted, and never after', () => {
    const list = createList(db, kara, { kind: 'music', name: 'Mine' }, 1);
    const other = createList(db, kara, { kind: 'music', name: 'Other' }, 1);
    const from: GroupFrom = { kind: 'list', list: list.id };
    saveShuffle(db, kara, from, true, 5);
    saveShuffle(db, kara, from, true, 6);
    expect(savedShuffle(db, kara, from)).toBe(true);
    expect(savedShuffle(db, kara, { kind: 'list', list: other.id })).toBe(false);

    deleteList(db, kara, list.id);
    saveShuffle(db, kara, from, true, 7);
    expect(savedShuffle(db, kara, from)).toBe(false);
  });
});
