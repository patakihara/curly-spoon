// Generated from button.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';

/** Text action: confirm, dismiss, retry. Pill-shaped.
 *  Extends interactive. */
export interface ButtonProps extends InteractiveProps {
  text?: string;
  icon?: string;
}

/** Its sizes and colours. */
export interface ButtonVisuals extends InteractiveVisuals {
  ink: string;
  fill: string;
  height: number;
  padX: number;
  fontSize: number;
  iconSize: number;
  iconGap: number;
  padStartWithIcon: number;
  fontWeight: number;
  stretch: boolean;
  minWidth: number;
  stretchAlign: string;
}
export type ButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
