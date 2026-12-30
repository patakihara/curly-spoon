// Generated from coverMarks.json by design/build.js — edit the .json, not this file.

/** What lies on a cover: a veil over a thing that cannot be used yet (dimmed), a dot for something new in it (dot), and a thin line for how far it is begun (progress, 0 to 1). Rows, cards and carousel entries place it over their art; only rows use the line: a card, an entry and a tile have a `progressBar` under their title. */
export interface CoverMarksProps {
  progress: number;
  dot: string;
  dimmed: boolean;
}

/** Its sizes and colours. */
export interface CoverMarksVisuals {
  dimFill: string;
  lineHeight: number;
  lineInset: number;
  lineRadius: number;
  lineTrack: string;
  lineFill: string;
  dotSize: number;
  dotInset: number;
  dotFill: string;
  badgeInset: number;
}
