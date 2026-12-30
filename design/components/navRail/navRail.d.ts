// Generated from navRail.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Wide navigation: decks in the middle; config slots `top` (hamburger, logo) and `bottom` (layer destinations, icon only). Expanded (the navigation's own state, turned by its toggle), it is as wide as `expandedWidth` (labels beside icons) and the content moves aside; it stays so until its toggle is pressed again.
 *  Extends surface. */
export interface NavRailProps extends SurfaceProps {
  destinations: Slot;
  top: Slot;
  bottom: Slot;
  expanded: boolean;
}

/** Its sizes and colours. */
export interface NavRailVisuals extends SurfaceVisuals {
  width: number;
  expandedWidth: number;
  padY: number;
  gap: number;
  groupGap: number;
  itemInset: number;
  expandedShadow: string;
  edgeItem: number;
  fill: string;
  ink: string;
}
export type NavRailState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
