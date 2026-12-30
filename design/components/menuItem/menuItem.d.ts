// Generated from menuItem.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';

/** One action of a menu: icon + label in a row, the whole row tappable (through its parent listItem's interactive layer).
 *  Extends listItem. */
export interface MenuItemProps extends ListItemProps {
  text: string;
  icon?: string;
  checked?: boolean;
}

/** Its sizes and colours. */
export interface MenuItemVisuals extends ListItemVisuals {
  height: number;
  fontSize: number;
  padX: number;
  gap: number;
  iconSize: number;
  ink: string;
  iconColor: string;
}
export type MenuItemState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
