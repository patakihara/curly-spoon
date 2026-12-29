/**
 * The queue engine's index lookup, as the server runs it: what an item enters a queue as, from
 * the library index. An album enters as its indexed tracks by disc and position, a book as its
 * chapters, an episode or a song as itself. The index keeps no chapters, so a book's chapters are
 * read from Audiobookshelf as the person, ahead of the engine's synchronous lookup, and kept until
 * the index sees the book change; the queue page labels a book's entries with them. A Jellyfin item the index does not hold plays as a
 * lone song: Instant Mix can name tracks the index has not reached yet. A streamed song plays as a
 * lone song too, when search or radio has named it, and so does an episode a radio plays from its feed,
 * which comes with no show.
 */
import type { MediaRef } from '@auralis/schema';
import { wholeAlbum } from '../library/discSets.js';
import { booksInSeries, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import type { QueueEntry, SessionValue } from '../store/listening.js';
import { feedEpisode, isFeedEpisode } from '../store/feedEpisodes.js';
import { itemsOf } from '../store/lists.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { followed } from './autoplay.js';
import type { Expansion } from './engine.js';
import type { BookChapter, FiledBook } from '../chapters/choose.js';
import { shownChapters } from '../chapters/kept.js';

/** What reads a book's chapters, as the person. */
export interface ChapterSource {
  getBookDetail(itemId: string): Promise<FiledBook>;
}

const key = (ref: MediaRef) => `${ref.source}:${ref.id}`;

export class IndexLookup {
  /** Each book as its files give it, by ref key, with the index version it was read for. */
  private readonly read = new Map<string, { version: number; book: FiledBook }>();

  constructor(
    private readonly db: Db,
    private readonly log: { warn(detail: object, message: string): void },
  ) {}

  /**
   * Reads the chapters of every indexed book among `refs` that this lookup does not hold for the
   * book's current index version. A book whose read fails plays as one entry until a later read
   * succeeds.
   */
  async load(refs: readonly MediaRef[], abs: ChapterSource | null): Promise<void> {
    if (abs === null) return;
    await Promise.all(
      refs.map(async (ref) => {
        const row = this.book(ref);
        if (row === null || this.read.get(key(ref))?.version === row.version) return;
        try {
          const { title, duration, chapters } = await abs.getBookDetail(ref.id);
          this.read.set(key(ref), { version: row.version, book: { title, duration, chapters } });
        } catch (err) {
          this.log.warn({ err, ref }, "a book's chapters could not be read; it plays as one entry");
        }
      }),
    );
  }

  /** The engine's lookup: what `ref` enters a queue as, or null for an item it cannot queue. */
  expand = (ref: MediaRef): Expansion | null => {
    if (ref.source === 'ytmusic') {
      if (streamedTrack(this.db, ref.id) === undefined) return null;
      return { kind: 'track', entries: [{ ref }], from: null };
    }
    if (isFeedEpisode(ref)) {
      if (feedEpisode(this.db, ref) === undefined) return null;
      return { kind: 'episode', entries: [{ ref }], from: null };
    }
    const row = indexedRow(this.db, ref.source, ref.id);
    if (row === undefined) {
      return ref.source === 'jellyfin' ? { kind: 'track', entries: [{ ref }], from: null } : null;
    }
    switch (row.kind) {
      case 'track':
        return { kind: 'track', entries: [{ ref }], from: null };
      case 'album':
        return {
          kind: 'album',
          entries: wholeAlbum(this.db, row)
            .tracks()
            .map(({ row: { source, id } }) => ({ ref: { source, id } })),
          from: { kind: 'album', ref },
        };
      case 'episode':
        return {
          kind: 'episode',
          entries: [{ ref }],
          from:
            row.parentId === null
              ? null
              : { kind: 'show', ref: { source: 'abs', id: row.parentId } },
        };
      case 'book': {
        const count = this.chapters(ref)?.length ?? 0;
        const entries: QueueEntry[] =
          count === 0
            ? [{ ref }]
            : Array.from({ length: count }, (_, chapter) => ({ ref, chapter }));
        return { kind: 'book', entries, from: { kind: 'book', ref } };
      }
      case 'show':
        return null;
    }
  };

  /** The refs a plan for `ref` plays: an album's indexed tracks with the album, else `ref` alone. */
  covered(ref: MediaRef): Set<string> {
    const row = indexedRow(this.db, ref.source, ref.id);
    const tracks = row?.kind === 'album' ? wholeAlbum(this.db, row).tracks() : [];
    return new Set([key(ref), ...tracks.map((t) => key({ source: t.row.source, id: t.row.id }))]);
  }

  /** A book's chapters as shown, when it was read for its current index version; else null. */
  chapters(ref: MediaRef): readonly BookChapter[] | null {
    const row = this.book(ref);
    const held = this.read.get(key(ref));
    if (row === null || held?.version !== row.version) return null;
    return shownChapters(this.db, row.id, held.book);
  }

  /**
   * Where an entry ends, in seconds, in the frame a queue keeps its position in: a book chapter's
   * end from the start of the book, as last read; else the indexed duration. Null when neither is
   * known.
   */
  endOf(entry: QueueEntry): number | null {
    if (entry.chapter !== undefined) return this.chapters(entry.ref)?.[entry.chapter]?.end ?? null;
    if (entry.ref.source === 'ytmusic')
      return streamedTrack(this.db, entry.ref.id)?.duration ?? null;
    const { source, id } = entry.ref;
    return (feedEpisode(this.db, entry.ref) ?? indexedRow(this.db, source, id))?.duration ?? null;
  }

  /**
   * Which of the entries `ref` enters a queue as `ms` from its start falls in, by index, and the place
   * itself: that entry's start when `ms` is before it or past the item's end. A chapter begins with the
   * millisecond its start falls in, so its start rounded either way is in it.
   */
  at(ref: MediaRef, ms: number): { index: number; ms: number } {
    const chapters = this.chapters(ref) ?? [];
    const index = Math.max(
      0,
      chapters.findLastIndex(({ start }) => Math.floor(start * 1000) <= ms),
    );
    const start = Math.ceil((chapters[index]?.start ?? 0) * 1000);
    const end = chapters.at(-1)?.end ?? this.endOf({ ref });
    const past = end !== null && ms >= end * 1000;
    return { index, ms: past ? start : Math.max(ms, start) };
  }

  /**
   * The books autoplay on the spoken queue may need chapters of: the book it follows and every book
   * of that book's series, and those of the mix that keeps it going. One on the listening list has them read
   * as it is picked.
   */
  autoplayBooks(session: SessionValue): MediaRef[] {
    const { going } = session.queues.spoken;
    const mixed = going?.kind === 'list' ? itemsOf(this.db, going.list) : [];
    const after = followed(session, 'spoken');
    const row = after === null ? null : this.book(after.ref);
    if (row === null) return mixed;
    const series = row.series.flatMap((s) => booksInSeries(this.db, s.id));
    return [...mixed, ...[row, ...series].map((b) => ({ source: b.source, id: b.id }))];
  }

  private book(ref: MediaRef): StoredRow | null {
    const row = indexedRow(this.db, ref.source, ref.id);
    return row?.kind === 'book' ? row : null;
  }
}
