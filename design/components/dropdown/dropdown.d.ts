// Generated from dropdown.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';

/** One-of choice as a button: the current choice and a chevron. Pressing it opens the choices as the app's menu (`menu`), the chosen one ticked.
 *  Extends interactive. */
export interface DropdownProps extends InteractiveProps {
  label: string;
  text: string;
}

/** Its sizes and colours. */
export interface DropdownVisuals extends InteractiveVisuals {
  height: number;
  fill: string;
  ink: string;
  fontSize: number;
  padX: number;
  fontWeight: number;
  padEnd: number;
  gap: number;
  icon: string;
  iconSize: number;
}
export type DropdownState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
