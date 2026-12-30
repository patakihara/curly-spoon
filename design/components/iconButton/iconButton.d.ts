// Generated from iconButton.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';

/** Icon-only action in headers, cards and sheets. Always give it a label: it is the accessible name.
 *  Extends interactive. */
export interface IconButtonProps extends InteractiveProps {
  icon: string;
  label: string;
  announce?: string;
  figure?: string;
}

/** Its sizes and colours. */
export interface IconButtonVisuals extends InteractiveVisuals {
  color: string;
  size: number;
  iconSize: number;
  markSize: number;
  slotMaxWidth: number;
  fill: string;
  figureSize: number;
}
export type IconButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
