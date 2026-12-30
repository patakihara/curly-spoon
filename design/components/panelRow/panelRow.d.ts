// Generated from panelRow.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A heading line in a back-layer panel (Sort by, Genre…). Visuals: the subtitle size, 11px, no case transform, 80% opacity. */
export interface PanelRowProps {
  text?: string;
  content: Slot;
  actions?: Slot;
}

/** Its sizes and colours. */
export interface PanelRowVisuals {
  fontSize: number;
  letterSpacing: string;
  textTransform: string;
  opacity: number;
  gap: number;
  direction: string;
  wrapOptions: boolean;
  fontWeight: number;
}
