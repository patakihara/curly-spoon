// Generated from sideSheet.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';

/** Wide form of a sheet layer: beside the content when there is room, otherwise modal (touch) or auto-collapsing (pointer).
 *  Extends surface. */
export interface SideSheetProps extends SurfaceProps {
}

/** Its sizes and colours. */
export interface SideSheetVisuals extends SurfaceVisuals {
  handleWidth: number;
  handleHeight: number;
  handleRadius: string;
  handleFill: string;
  handleInk: string;
  handleShadow: string;
  handleIcon: string;
  handleIconSize: number;
  scrim: string;
  fill: string;
  shadowBeside: string;
  shadowOver: string;
  closedGap: number;
  handleCursor: string;
}
export type SideSheetState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
