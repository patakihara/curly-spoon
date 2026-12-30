// Generated from bottomSheet.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A sheet rising from the bottom (compact Now playing; the Up next sheet inside the player page). Its top corners are `cornerTop`; it clips its content to that shape (`clip`), so state layers of components placed edge to edge on it (the handle / tab row) follow the corners.
 *  Extends surface. */
export interface BottomSheetProps extends SurfaceProps {
  expanded: boolean;
  paramControl: Slot;
  content: Slot;
  follows: boolean;
  away?: boolean;
  follow?: Slot;
}

/** Its sizes and colours. */
export interface BottomSheetVisuals extends SurfaceVisuals {
  cornerTop: number;
  fill: string;
  shadow: string;
  clip: boolean;
  handleTop: number;
  handleGap: number;
  handleWidth: number;
  handleHeight: number;
  handle: string;
  tabInset: number;
  contentPadY: number;
  listFill: string;
  closedRadius: number;
  handleRadius: number;
  peekHeight: number;
  followAt: number;
  followGap: number;
  layerShadow: null;
}
export type BottomSheetState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
