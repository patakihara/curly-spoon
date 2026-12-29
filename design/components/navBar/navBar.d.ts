// Generated from navBar.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Destinations on compact layouts. In the colour of the page's content, with a shadow in that same colour, so that it shows only over what lies on the page. Shorter and without its labels while those are hidden (`labelsHidden`). Slides away while a sheet layer that hides it is open.
 *  Extends surface. */
export interface NavBarProps extends SurfaceProps {
  destinations: Slot;
  visible: boolean;
  labelsHidden: boolean;
}
export type NavBarState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
