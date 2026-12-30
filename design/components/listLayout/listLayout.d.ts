// Generated from listLayout.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Arranges items in one column, one per row (ContentConfig presentation layout). */
export interface ListLayoutProps {
  groups: unknown;
  index: boolean;
  items: Slot;
  state: Slot;
  banner: Slot;
  groupActions: Slot;
}

/** Its sizes and colours. */
export interface ListLayoutVisuals {
  divider: string;
  groupPad: number;
  indexPad: number;
}
