// Generated from toggleButton.json by design/build.js — edit the .json, not this file.
import type { IconButtonProps, IconButtonVisuals } from '../iconButton/iconButton';

/** An icon button that stays on: quiet while off, in the accent while on (shuffle, repeat).
 *  Only restyles iconButton, whose code draws it. */
export interface ToggleButtonProps extends IconButtonProps {
}

/** Its sizes and colours. */
export interface ToggleButtonVisuals extends IconButtonVisuals {
}
export type ToggleButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
