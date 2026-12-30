// Generated from shelfHeading.json by design/build.js — edit the .json, not this file.

/** The heading over a shelf: its title, a subtitle and, where it opens something, a chevron. `carousel` and `tileGrid` draw it. */
export interface ShelfHeadingProps {
  title: string;
  subtitle: string;
  opens: string;
}

/** Its sizes and colours. */
export interface ShelfHeadingVisuals {
  inset: number;
  height: number;
  gap: number;
  titleSize: number;
  titleWeight: number;
  titleFamily: string;
  subSize: number;
  subColor: string;
  chevron: string;
  chevronSize: number;
  chevronColor: string;
}
