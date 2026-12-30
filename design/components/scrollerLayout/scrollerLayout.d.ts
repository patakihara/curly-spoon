// Generated from scrollerLayout.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A vertical scroller of free-form blocks (generic content). */
export interface ScrollerLayoutProps {
  groups: unknown;
  index: boolean;
  items: Slot;
  state: Slot;
  banner: Slot;
}

/** Its sizes and colours. */
export interface ScrollerLayoutVisuals {
  gap: number;
  padding: number;
  listGap: number;
  carouselPadTop: number;
  carouselPadBottom: number;
  carouselGap: number;
}
