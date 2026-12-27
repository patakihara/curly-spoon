/** A book's chapters through the real routes, and the job that asks for them. */
import { randomUUID } from 'node:crypto';
import type { ItemDetail } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { book, bookRef, chapters, server } from '../adapters/http/sessionsServer.js';
import type { AudibleChapters } from '../adapters/audible/client.js';
import { userPlays } from '../store/listening.js';
import type { FiledBook } from './choose.js';
import { runChapters } from './job.js';
import { askedAbout, keepChapters, shownChapters } from './kept.js';

const PHONE = 'kara-phone';
const LENGTH = chapters.at(-1)!.end;
const filed: FiledBook = { title: 'Three Poems', duration: LENGTH, chapters };
const halves = [
  { title: 'First half', start: 0, end: LENGTH / 2 },
  { title: 'Second half', start: LENGTH / 2, end: LENGTH },
];
const renamed = chapters.map(({ start, end }, i) => ({ title: `Poem ${i}, named`, start, end }));

type Server = Awaited<ReturnType<typeof server>>;
const page = async (s: Server) =>
  (await s.ok<ItemDetail>(s.call(PHONE, 'GET', `/api/items/abs:${bookRef.id}`))).chapters;
const titles = (list: readonly { title: string }[]) => list.map(({ title }) => title);

describe('[M2.chapters/c] one set of chapters wherever a book is shown', () => {
  it('[M2.chapters/c] shows what Audible gave on the page, in the plan and in the queue', async () => {
    const s = await server();
    expect(titles(await page(s))).toEqual(titles(chapters));
    expect(keepChapters(s.db, bookRef.id, filed, halves, 1)).toBe(true);

    expect(await page(s)).toEqual(halves);
    expect((await s.play(PHONE, bookRef)).chapters).toEqual(halves);
    await s.put(PHONE, bookRef, 'now');
    const { currents, queues } = await s.session(PHONE);
    expect(currents.spoken?.endAt).toBe(LENGTH / 2);
    expect(queues.spoken.user).toMatchObject([{ chapter: 1, title: 'Second half' }]);
  });

  it('[M2.chapters/c] names a queue’s chapters anew, and moves none while a queue holds them', async () => {
    const s = await server();
    await s.put(PHONE, bookRef, 'now');
    expect(keepChapters(s.db, bookRef.id, filed, halves, 1)).toBe(false);
    expect(titles(await page(s))).toEqual(titles(chapters));

    expect(keepChapters(s.db, bookRef.id, filed, renamed, 2)).toBe(true);
    const { queues } = await s.session(PHONE);
    expect(titles(queues.spoken.user)).toEqual(titles(renamed.slice(1)));
  });

  it('[M2.chapters/c] keeps a play in the chapter it was in when they move', async () => {
    const s = await server();
    await s.play(PHONE, bookRef);
    await s.tell(PHONE, { type: 'next' }, { type: 'next' }, { type: 'next' }, { type: 'next' });
    s.change(PHONE, (value) => ({ ...value, autoplay: { music: null, spoken: null } }));
    const user = s.stored(PHONE).userId;
    const places = () => userPlays(s.db, user).map(({ chapter }) => chapter);
    expect(new Set(places())).toContain(chapters.length - 1);

    expect(keepChapters(s.db, bookRef.id, filed, halves, 1)).toBe(true);
    const half = (i: number) => (chapters[i]!.start >= LENGTH / 2 ? 1 : 0);
    expect(places().sort()).toEqual(chapters.map((_, i) => half(i)).sort());
  });

  it('[M2.chapters/c] shows the files’ own once the files are others', async () => {
    const s = await server();
    keepChapters(s.db, bookRef.id, { ...filed, duration: LENGTH + 5 }, halves, 1);
    expect(titles(await page(s))).toEqual(titles(chapters));
    expect(askedAbout(s.db, bookRef.id, filed)).toBeNull();
  });
});

describe('[M2.chapters/d] the chapters job', () => {
  const audible = (given: AudibleChapters | null, asked: string[]) => ({
    search: () => (asked.push('search'), Promise.resolve([])),
    chapters: (asin: string) => (asked.push(asin), Promise.resolve(given)),
  });
  const MONTH = 30 * 24 * 3_600_000;

  it('[M2.chapters/d] asks once about a book it finds, and after a month about one it does not', async () => {
    const s = await server();
    const asin = `ASIN${randomUUID().slice(0, 6)}`;
    s.db
      .prepare(
        "INSERT OR REPLACE INTO index_ids (source, upstream_id, scheme, value) VALUES ('abs', ?, 'asin', ?)",
      )
      .run(book.id, asin);
    const asked: string[] = [];
    const run = (given: AudibleChapters | null, now: number) =>
      runChapters({
        db: s.db,
        abs: {
          getBookDetail: () =>
            Promise.resolve({ ...filed, chapters, authors: ['Ursula K. Le Guin'] }),
        },
        audible: audible(given, asked),
        now: () => now,
        sleep: () => Promise.resolve(),
        log: { error: (details) => expect.fail(JSON.stringify(details)) },
      });
    await run(null, 1);
    await run(null, MONTH);
    expect(asked).toEqual([asin, 'search']);

    const given = {
      lengthMs: LENGTH * 1000,
      introMs: 0,
      outroMs: 0,
      chapters: chapters.map(({ start }, i) => ({
        title: `Poem ${i}, named`,
        startMs: start * 1000,
      })),
    };
    await run(given, MONTH + 1);
    expect(titles(shownChapters(s.db, bookRef.id, filed))).toEqual(titles(renamed));
    await run(given, 3 * MONTH);
    expect(asked).toEqual([asin, 'search', asin]);
  });

  it('[M2.chapters/d] stops once three books in a row fail', async () => {
    const s = await server();
    const row = s.db
      .prepare('SELECT * FROM index_items WHERE upstream_id = ?')
      .get(book.id) as Record<string, unknown>;
    const columns = Object.keys(row);
    for (let i = 0; i < 4; i += 1) {
      s.db
        .prepare(
          `INSERT INTO index_items (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        )
        .run(columns.map((name) => (name === 'upstream_id' ? `other-${i}` : row[name])));
    }
    let tried = 0;
    const errors: string[] = [];
    await runChapters({
      db: s.db,
      abs: { getBookDetail: () => ((tried += 1), Promise.reject(new Error('away'))) },
      audible: audible(null, []),
      now: () => 1,
      sleep: () => Promise.resolve(),
      log: { error: (_, message) => errors.push(message) },
    });
    expect([tried, errors.length]).toEqual([3, 3]);
  });
});
