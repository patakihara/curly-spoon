// Generated from tab.json by design/build.js — edit the .json, not this file.
import type { ButtonProps, ButtonVisuals } from '../button/button';

/** One tab inside tabBar.
 *  Extends button. */
export interface TabProps extends ButtonProps {
  label: string;
}

/** Its sizes and colours. */
export interface TabVisuals extends ButtonVisuals {
}
export type TabState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked' | 'selected';
