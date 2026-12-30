// Generated from navBar.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Destinations on compact layouts. In the colour of the page's content, with a shadow in that same colour, so that it shows only over what lies on the page. While its labels are hidden (`labelsHidden`) they fade out and its icons move closer together (`bareMargin`, `bareMaxWidth`); its height stays. Its destinations are spread within a width a little less than the closed player's above it (`margin`, `maxWidth`). Slides away while a sheet layer that hides it is open.
 *  Extends surface. */
export interface NavBarProps extends SurfaceProps {
  destinations: Slot;
  visible: boolean;
  labelsHidden: boolean;
}

/** Its sizes and colours. */
export interface NavBarVisuals extends SurfaceVisuals {
  height: number;
  fill: string;
  shadow: string;
  margin: number;
  maxWidth: number;
  bareMargin: number;
  bareMaxWidth: number;
}
export type NavBarState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
