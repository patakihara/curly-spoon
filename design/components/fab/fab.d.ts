// Generated from fab.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps } from '../interactive/interactive';

/** Circular floating action button (40px; lg 64px on the Now playing page). Where what it does changes in place (play ↔ pause), its icon turns in.
 *  Extends interactive. */
export interface FabProps extends InteractiveProps {
  icon: string;
  label: string;
}
export type FabState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
