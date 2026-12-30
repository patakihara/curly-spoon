// Generated from morePanel.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A control's More, in the back layer's panel: a bar with its close button (slot `close`, ✕) and the title (its param's label), over its content (the More's control rows). The button's action closes the More. While its rows scroll the bar stays at the top (`pinned`), on its own `fill`. */
export interface MorePanelProps {
  title: string;
  close: Slot;
  content: Slot;
}

/** Its sizes and colours. */
export interface MorePanelVisuals {
  height: number;
  gap: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  closeOffset: number;
  pinned: boolean;
  fill: string;
  rowGap: number;
}
