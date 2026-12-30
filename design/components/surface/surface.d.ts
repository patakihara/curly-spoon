// Generated from surface.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';

/** Abstract base of every surface (layers, sheets, bars, dialogs, menus, the peek): an interactive component, so every surface can be tapped (its `press` event) and composition decides later what a tap does. A surface looks the same in every interaction state: no state layer, no ripple, no dimming while disabled, the arrow cursor, keyboard focus shown by the focus ring only. A surface that should answer the pointer turns its own back on (peekCard: hover).
 *  Only restyles interactive, whose code draws it. */
export interface SurfaceProps extends InteractiveProps {
}

/** Its sizes and colours. */
export interface SurfaceVisuals extends Omit<InteractiveVisuals, 'stateLayer' | 'ripple'> {
  stateLayer: null;
  ripple: null;
}
export type SurfaceState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
