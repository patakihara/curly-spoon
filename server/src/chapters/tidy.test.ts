import { describe, expect, it } from 'vitest';
import { tidyTitles } from './tidy.js';

const HPMOR = 'Harry Potter and the Methods of Rationality';

describe("[M2.chapters/a] a book's chapter names, tidied", () => {
  it("[M2.chapters/a] drops the book's initials and the file's count ahead of a chapter", () => {
    expect(
      tidyTitles(['HPMOR 006 - Chapter 6 - The Fallacy', 'HPMOR 007 - Chapter 7 - Gifts'], HPMOR),
    ).toEqual(['Chapter 6 – The Fallacy', 'Chapter 7 – Gifts']);
  });

  it('[M2.chapters/a] passes over a missing chapter, and tells the pieces of one apart', () => {
    const files = [
      'HPMOR 010 - Chapter 10 - Self',
      'HPMOR 012 - Chapter 12 - Control',
      'HPMOR 013a - Chapter 13 - Testing',
      'HPMOR 013b - Chapter 13 - Testing',
      'HPMOR 014a - Chapter 14 - After, Pt 1',
      'HPMOR 014b - Chapter 14 - After, Pt 2',
    ];
    expect(tidyTitles(files, HPMOR)).toEqual([
      'Chapter 10 – Self',
      'Chapter 12 – Control',
      'Chapter 13 – Testing (1 of 2)',
      'Chapter 13 – Testing (2 of 2)',
      'Chapter 14 – After, Pt 1',
      'Chapter 14 – After, Pt 2',
    ]);
  });

  it("[M2.chapters/a] makes the book's name and a number a chapter, and numbers alone parts", () => {
    expect(tidyTitles(['Voices 00', 'Voices 01', 'Voices 02'], 'Voices [Ellison]')).toEqual([
      'Opening',
      'Chapter 1',
      'Chapter 2',
    ]);
    expect(tidyTitles(['001', '002'], 'Dune Messiah')).toEqual(['Part 1', 'Part 2']);
  });

  it('[M2.chapters/a] keeps a count of chapters, and drops a count of files', () => {
    expect(tidyTitles(['00: Intro', '01: A Bad Thing', '02: Ogion'], 'Tehanu')).toEqual([
      'Intro',
      '1. A Bad Thing',
      '2. Ogion',
    ]);
    expect(tidyTitles(['01 Intro', '02 Falling', '03 Company'], 'So Far So Good')).toEqual([
      'Intro',
      'Falling',
      'Company',
    ]);
    expect(tidyTitles(['1 Model Home', '2 Chapter 1', '3 Chapter 2'], 'Model Home')).toEqual([
      'Model Home',
      'Chapter 1',
      'Chapter 2',
    ]);
  });

  it("[M2.chapters/a] drops the book's whole title from each name", () => {
    expect(
      tidyTitles(
        ['01 The Menagerie - Opening Credits', '02 The Menagerie - Waves'],
        'The Menagerie',
      ),
    ).toEqual(['Opening Credits', 'Waves']);
  });

  it('[M2.chapters/a] leaves names that say what they should', () => {
    for (const names of [
      ['Chapter 1', 'Chapter 2'],
      ['Myth 1 "Thin is healthy"', 'Myth 2 "It is simple"'],
      ['Opening Credits', '1. The Texan', '2. Clevinger'],
      ['1984', '1999', 'The End'],
      ['A Wizard 01: Mist', 'The Tombs 02: Names'],
      ['Chapter 7: Realization', 'Chapter 8: Expansion'],
    ]) {
      expect(tidyTitles(names, 'Chapter House')).toEqual(names);
    }
    expect(tidyTitles([], HPMOR)).toEqual([]);
  });
});
