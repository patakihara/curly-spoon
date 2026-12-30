// Generated from bottomSheet.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps } from '../surface/surface';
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
export type BottomSheetState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
