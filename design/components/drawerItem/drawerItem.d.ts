// Generated from drawerItem.json by design/build.js — edit the .json, not this file.
import type { NavItemProps, NavItemVisuals } from '../navItem/navItem';

/** A drawer destination: icon + label; the current one has a filled pill.
 *  Extends navItem. */
export interface DrawerItemProps extends NavItemProps {
  text: string;
  icon: string;
}

/** Its sizes and colours. */
export interface DrawerItemVisuals extends Omit<NavItemVisuals, 'height' | 'width'> {
  height: number;
  width: string;
  gap: number;
  labelMaxWidth: number;
}
export type DrawerItemState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked' | 'selected';
