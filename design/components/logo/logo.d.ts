// Generated from logo.json by design/build.js — edit the .json, not this file.
import type { IconButtonProps } from '../iconButton/iconButton';

/** The app mark; opens Dedede. Compact layouts only — on wide layouts the rail has its own entry.
 *  Extends iconButton. */
export interface LogoProps extends Omit<IconButtonProps, 'icon'> {
  playing: boolean;
  icon?: string;
}
export type LogoState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
