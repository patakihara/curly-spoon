// Generated from staleBanner.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Offline with cached items: a strip above the items, with retry. */
export interface StaleBannerProps {
  text: string;
  retry: Slot;
}

/** Its sizes and colours. */
export interface StaleBannerVisuals {
  fill: string;
  ink: string;
  fontSize: number;
  padY: number;
  padX: number;
  gap: number;
  icon: string;
  iconSize: number;
}
