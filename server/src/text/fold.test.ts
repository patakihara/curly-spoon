import { describe, expect, it } from 'vitest';
import { foldName, searchFold, searchTokens } from './fold.js';

describe('folding text for search', () => {
  it('drops accents, case and apostrophes, and collapses whitespace', () => {
    expect(searchFold("Émile Zola's")).toBe('emile zolas');
    expect(searchFold('  Don’t   Stop\tNow ')).toBe('dont stop now');
  });

  it('leaves the sign-in fold matching login names as they are spelled: ß and apostrophes stay', () => {
    expect(foldName('Straße')).toBe('straße');
    expect(foldName('O’Brien')).toBe('o’brien');
  });

  it('splits a query into tokens where the index splits words', () => {
    expect(searchTokens("The Saltwater Diaries: Don't Panic")).toEqual([
      'the',
      'saltwater',
      'diaries',
      'dont',
      'panic',
    ]);
    expect(searchTokens('AC/DC — Live!')).toEqual(['ac', 'dc', 'live']);
    expect(searchTokens(' ,; ')).toEqual([]);
  });
});
