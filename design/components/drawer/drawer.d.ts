// Generated from drawer.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Surface of a drawer layer (`DrawerPresentation`): a title row and `drawerItem` rows. Slides in from the start edge over a scrim (`scrim`).
 *  Extends surface. */
export interface DrawerProps extends SurfaceProps {
  open: boolean;
  label: string;
  page: Slot;
}

/** Its sizes and colours. */
export interface DrawerVisuals extends Omit<SurfaceVisuals, 'radius'> {
  radius: string;
  fill: string;
  shadow: string;
  padding: string;
  gap: number;
  titleHeight: number;
  titlePadX: number;
  scrim: string;
  maxWidth: string;
  width: number;
  closedShift: number;
}
export type DrawerState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
