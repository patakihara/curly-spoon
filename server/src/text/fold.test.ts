import { describe, expect, it } from 'vitest';
import {
  foldName,
  latinLookalikes,
  plainTitle,
  searchFold,
  searchTokens,
  titleKey,
} from './fold.js';

describe('folding text for search', () => {
  it('drops accents, case and apostrophes, and collapses whitespace', () => {
    expect(searchFold("Émile Zola's")).toBe('emile zolas');
    expect(searchFold('  Don’t   Stop\tNow ')).toBe('dont stop now');
  });

  it('drops every form of apostrophe, and folds ß to ss', () => {
    for (const typed of ["don't", 'don’t', 'don‘t', 'donʼt', 'don`t', 'don´t']) {
      expect(searchFold(typed), typed).toBe('dont');
    }
    expect(searchFold('Straße STRASSE ẞ')).toBe('strasse strasse ss');
  });

  it('[M3.albums] folds every dash to a hyphen, so "Ghosts I–IV" matches a torrent\'s "Ghosts I-IV"', () => {
    for (const typed of [
      'Ghosts I–IV',
      'Ghosts I—IV',
      'Ghosts I‐IV',
      'Ghosts I‑IV',
      'Ghosts I−IV',
    ]) {
      expect(searchFold(typed), typed).toBe('ghosts i-iv');
    }
    expect(titleKey('Dreams – 2004 Remaster')).toBe(titleKey('Dreams'));
    expect(searchTokens('Ghosts I–IV')).toEqual(searchTokens('Ghosts I-IV'));
  });

  it('[M3.albums] reads a letter standing in for a Latin one as that letter, so "Яevolução" is "Revolução"', () => {
    expect(latinLookalikes('Яevolução')).toBe('Revolução');
    expect(latinLookalikes('KoЯn')).toBe('KoRn');
    expect(searchFold('Яevolução')).toBe(searchFold('Revolução'));
    for (const own of ['Кино', 'Группа крови', 'Ελλάδα', 'Kino (Кино)', 'Revolução']) {
      expect(latinLookalikes(own), own).toBe(own);
    }
  });

  it('leaves the sign-in fold matching login names as they are spelled: ß and apostrophes stay', () => {
    expect(foldName('Straße')).toBe('straße');
    expect(foldName('O’Brien')).toBe('o’brien');
  });

  it('agrees with the sign-in fold on letters, case and accents', () => {
    for (const name of ['Élise', 'KARA', 'Ångström', 'Dvořák', 'ﬁnal', 'Ｗｉｄｅ', 'Ølstykke']) {
      expect(searchFold(name), name).toBe(foldName(name));
    }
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

  it('folds compatibility forms to plain letters and digits', () => {
    expect(searchFold('ＦＵＬＬ ﬁve ²')).toBe('full five 2');
  });

  it('keeps a private-use character inside its word, as the full-text index does', () => {
    expect(searchTokens('Logo\uF8FFMark Live')).toEqual(['logo\uF8FFmark', 'live']);
  });

  it('[M3.keep] a title sent as written keeps its case and apostrophe and drops its brackets and edition', () => {
    expect(plainTitle('Not Gonna Give It Up (2002 Remaster)')).toBe('Not Gonna Give It Up');
    expect(plainTitle("I'm Never Gonna Give You Up [Live]")).toBe("I'm Never Gonna Give You Up");
    expect(plainTitle('Dreams - 2004 Remaster')).toBe('Dreams');
  });

  it('[M3.keep] a title compared folds as search does, its brackets and edition dropped', () => {
    expect(titleKey('I’m Never Gonna Give You Up (feat. X)')).toBe(
      titleKey("I'm never gonna give you up"),
    );
    expect(titleKey('Dreams - 2004 Remaster')).toBe('dreams');
    expect(titleKey('Yeah - Bonus Track')).toBe('yeah');
  });

  it('[M3.spotify/a] a title compared drops a soundtrack note, dashed or bracketed', () => {
    for (const title of [
      'Danger Zone - From "Top Gun" Original Soundtrack',
      'Danger Zone (From "Top Gun" Original Soundtrack)',
      'Danger Zone - From the Motion Picture Soundtrack',
      'Danger Zone - Love Theme from “Top Gun”',
    ]) {
      expect(titleKey(title), title).toBe('danger zone');
    }
    expect(titleKey('Song - From Me to You')).toBe('song - from me to you');
  });

  it('[M3.spotify/a] a title compared reads an ellipsis the same with or without a space after it', () => {
    expect(titleKey('Flashdance...What a Feeling - Radio Edit')).toBe(
      titleKey('Flashdance… What a Feeling (Radio Mix)'),
    );
  });

  it('[M3.spotify/a] a title compared drops a dashed part number as it drops a bracketed one', () => {
    expect(titleKey('White Wedding - Pt. 1')).toBe(titleKey('White Wedding (Pt. 1)'));
    expect(titleKey('White Wedding – Part 1')).toBe('white wedding');
    expect(titleKey('Song - Part of Me')).toBe('song - part of me');
  });
});
