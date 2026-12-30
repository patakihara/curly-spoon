// Generated from row.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Lays out its children in a row (spread: evenly across the width). Used for the transport controls. */
export interface RowProps {
  children: Slot;
}

/** Its sizes and colours. */
export interface RowVisuals {
  justify: string;
  gap: number;
  controlBox: number;
}
