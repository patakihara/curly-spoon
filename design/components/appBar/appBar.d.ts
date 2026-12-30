// Generated from appBar.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** The surface of an app-bar page: a 56px bar with back, title and actions, over full-screen content. Light surface: dark content.
 *  Extends surface. */
export interface AppBarProps extends SurfaceProps {
  start: Slot;
  title: Slot;
  end: Slot;
  expanded: Slot;
  progress: number;
  bottom: Slot;
}

/** Its sizes and colours. */
export interface AppBarVisuals extends SurfaceVisuals {
  height: number;
  expandedHeight: number;
  row: number;
  padding: string;
  fill: string;
  ink: string;
  align: string;
  divider: string;
  scrolledShadow: string;
  shadowMs: number;
  spanInset: number;
  topHeight: number;
  sheetFill: string;
  sheetRadius: number;
  sheetShadow: string;
  bottomRowHeight: number;
  bottomRowGap: number;
  bottomRowPadX: number;
  sheetPadTop: number;
  startSurface: string;
  titleSurface: string;
  endSurface: string;
  bottomSurface: string;
  sheetInk: string;
  spanKeepsStart: boolean;
  gap: number;
  buttonFill: string;
  pairGap: number;
  pairRadius: number;
  bottomRowAlign: string;
  washHeight: number;
  washBlur: number;
  washOpacity: number;
  detailFade: number;
  detailShrink: number;
  titleFadeFrom: number;
  washMask: string;
}
export type AppBarState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
