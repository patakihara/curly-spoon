// Generated from menu.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** Overlay menu (OverlayConfig kind menu): a short list of actions — each item { label, icon, action }; picking one runs it and closes the menu. Back or a tap outside closes it.
 *  Extends surface. */
export interface MenuProps extends SurfaceProps {
  items: Slot;
  sentBy?: ParamValue;
}

/** Its sizes and colours. */
export interface MenuVisuals extends Omit<SurfaceVisuals, 'radius'> {
  radius: string;
  fill: string;
  ink: string;
  padding: string;
  shadow: string;
  scrim: string;
  maxWidth: number;
  form: string;
  handleWidth: number;
  handleHeight: number;
  handle: string;
  handleRadius: number;
  popupGap: number;
  popupMinEdge: number;
  handleMargin: string;
}
export type MenuState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
