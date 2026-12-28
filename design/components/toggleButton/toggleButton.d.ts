// Generated from toggleButton.json by design/build.js — edit the .json, not this file.
import type { IconButtonProps } from '../iconButton/iconButton';

/** An icon button that stays on: quiet while off, in the accent while on (shuffle, repeat).
 *  Variant of iconButton: drawn by its implementation. */
export interface ToggleButtonProps extends IconButtonProps {
}
export type ToggleButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
