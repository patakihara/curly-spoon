import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AudibleClient, type AudibleProduct } from '../adapters/audible/client.js';
import { recordingSchema } from '../adapters/http/recording.js';
import { replayFetch } from '../adapters/http/replay.js';
import type { BookChapter } from './choose.js';
import { findChapters, type SoughtBook } from './find.js';

const recorded = (call: string) =>
  recordingSchema.parse(
    JSON.parse(
      readFileSync(new URL(`../adapters/audible/recordings/${call}.json`, import.meta.url), 'utf8'),
    ),
  );
const catalogue = new AudibleClient({
  baseUrl: 'http://upstream.invalid',
  fetch: replayFetch(['chapters-cthulhu', 'chapters-missing'].map(recorded)),
});
const ASIN = 'B0DBRJK13Y';
const given = (await catalogue.chapters(ASIN))!;
const INTRO = given.introMs / 1000;
/** The recording's length without Audible's own jingles, as files cut from it have it. */
const LENGTH = (given.lengthMs - given.introMs - given.outroMs) / 1000;

const product = (fields: Partial<AudibleProduct>): AudibleProduct => ({
  asin: ASIN,
  title: 'The Call of Cthulhu: A Tale',
  authors: [{ name: 'H.P. Lovecraft', asin: null }],
  narrators: [],
  series: [],
  runtimeMinutes: 88,
  year: null,
  language: null,
  description: null,
  imageUrl: null,
  ...fields,
});

const book = (fields: Partial<SoughtBook> = {}): SoughtBook => ({
  title: 'The Call of Cthulhu [Godfrey]',
  authors: ['H. P. Lovecraft'],
  asin: ASIN,
  duration: LENGTH,
  chapters: [],
  ...fields,
});

async function found(sought: SoughtBook, products: AudibleProduct[] = []) {
  const asked: string[] = [];
  const answer = await findChapters(
    {
      search: (keywords) => (asked.push(keywords), Promise.resolve(products)),
      chapters: (asin) => (asked.push(asin), catalogue.chapters(asin)),
    },
    sought,
    () => Promise.resolve(),
  );
  return { answer, asked };
}

describe("[M2.chapters/b] a book's chapters from Audible", () => {
  it('[M2.chapters/b] gives a book with none the recording’s, less its jingle', async () => {
    const { answer, asked } = await found(book());
    expect(asked).toEqual([ASIN]);
    const { chapters } = answer!;
    expect(chapters.map(({ title }) => title)).toEqual(given.chapters.map(({ title }) => title));
    expect(chapters[0]!.start).toBe(0);
    expect(chapters[3]!.start).toBeCloseTo(given.chapters[3]!.startMs / 1000 - INTRO, 3);
    expect(chapters.at(-1)!.end).toBe(LENGTH);
  });

  it('[M2.chapters/b] finds a book with no Audible id by its title, author and length', async () => {
    const others = [
      product({ asin: 'SHORTER', runtimeMinutes: 60 }),
      product({ asin: 'ANOTHER', authors: [{ name: 'August Derleth', asin: null }] }),
      product({ asin: 'B000000000' }),
      product({}),
    ];
    const { answer, asked } = await found(book({ asin: null }), others);
    expect(asked).toEqual(['The Call of Cthulhu H. P. Lovecraft', 'B000000000', ASIN]);
    expect(answer?.asin).toBe(ASIN);
  });

  it('[M2.chapters/b] takes nothing from a recording of another length', async () => {
    expect((await found(book({ duration: LENGTH + 15 }), [product({})])).answer).toBeNull();
  });

  it('[M2.chapters/b] names the files’ own chapters where they start together, and moves none', async () => {
    const own = given.chapters.map(({ startMs }, i): BookChapter => {
      const next = given.chapters[i + 1];
      return {
        title: `00${i + 1}`,
        start: Math.max(0, startMs / 1000 - INTRO + (i === 0 ? 0 : 1)),
        end: next === undefined ? LENGTH + 40 : next.startMs / 1000 - INTRO + 1,
      };
    });
    const { answer } = await found(book({ duration: LENGTH + 40, chapters: own }));
    expect(answer?.chapters).toEqual(
      own.map((chapter, i) => ({ ...chapter, title: given.chapters[i]!.title })),
    );
  });

  it('[M2.chapters/b] leaves files whose own chapters are named as well', async () => {
    const own = [
      { title: 'The Horror in Clay', start: 0, end: 1500 },
      { title: 'The Tale of Inspector Legrasse', start: 1500, end: 3500 },
      { title: 'The Madness from the Sea', start: 3500, end: LENGTH },
    ];
    expect((await found(book({ chapters: own }))).answer).toBeNull();
  });
});
