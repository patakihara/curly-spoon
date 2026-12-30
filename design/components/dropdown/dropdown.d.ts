// Generated from dropdown.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps } from '../interactive/interactive';

/** One-of choice as a button: the current choice and a chevron. Pressing it opens the choices as the app's menu (`menu`), the chosen one ticked.
 *  Extends interactive. */
export interface DropdownProps extends InteractiveProps {
  label: string;
  text: string;
}
export type DropdownState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
