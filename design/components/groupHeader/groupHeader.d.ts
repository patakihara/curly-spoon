// Generated from groupHeader.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A sticky group label (A, B… or 1990s) above a group of content items. Sticks to the top of the scroll area until the next group pushes it away. */
export interface GroupHeaderProps {
  text: string;
  action?: Slot;
}

/** Its sizes and colours. */
export interface GroupHeaderVisuals {
  height: number;
  fontSize: number;
  fontWeight: number;
  color: string;
  fill: string;
}
