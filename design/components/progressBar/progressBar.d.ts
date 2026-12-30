// Generated from progressBar.json by design/build.js — edit the .json, not this file.

/** How far something is begun (progress, 0 to 1), as a bar as wide as its place. A card, a carousel's entry and a tile show it under the title of a begun thing, in the place of the subtitle. */
export interface ProgressBarProps {
  progress: number;
}

/** Its sizes and colours. */
export interface ProgressBarVisuals {
  height: number;
  radius: number;
  track: string;
  fill: string;
}
