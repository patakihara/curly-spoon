// Generated from fullscreenLayer.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A fullscreen layer (role `fullscreenLayer`, `FullscreenPresentation`): its page covers the content (and the navigation where `coversNav` says so); a side sheet beside the content stays in view. Supplied: open. Its page draws itself (an app-bar page) on the layer's fill; how it opens is choreography's rule for the layer (a circle that grows from the control that opened it, or a slide up). */
export interface FullscreenLayerProps {
  open: boolean;
  label: string;
  page: Slot;
}

/** Its sizes and colours. */
export interface FullscreenLayerVisuals {
  fill: string;
}
