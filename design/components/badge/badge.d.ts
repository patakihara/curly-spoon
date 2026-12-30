// Generated from badge.json by design/build.js — edit the .json, not this file.

/** A small pill that says what state a thing is in, with a glyph. Tone busy (under way), error (failed) or absent (not there to use). Rows and cards place it. */
export interface BadgeProps {
  label: string;
  icon: string;
  tone: string;
}

/** Its sizes and colours. */
export interface BadgeVisuals {
  height: number;
  padX: number;
  gap: number;
  radius: number;
  fontSize: number;
  fontWeight: number;
  iconSize: number;
  busyFill: string;
  busyInk: string;
  errorFill: string;
  errorInk: string;
  absentFill: string;
  absentInk: string;
}
