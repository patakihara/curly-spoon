// Generated from logo.json by design/build.js — edit the .json, not this file.
import type { IconButtonProps, IconButtonVisuals } from '../iconButton/iconButton';

/** The app mark; opens Dedede. Compact layouts only — on wide layouts the rail has its own entry.
 *  Extends iconButton. */
export interface LogoProps extends Omit<IconButtonProps, 'icon'> {
  playing: boolean;
  icon?: string;
}

/** Its sizes and colours. */
export interface LogoVisuals extends IconButtonVisuals {
  unit: number;
  bars: string;
  barRadius: number;
  frameWidth: number;
  frameHeight: number;
  smallImage: string;
  smallBelow: number;
}
export type LogoState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
