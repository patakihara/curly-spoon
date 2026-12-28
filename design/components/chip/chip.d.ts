// Generated from chip.json by design/build.js — edit the .json, not this file.
import type { ButtonProps } from '../button/button';

/** One option inside filterChips. A selected one has a check before its label (`checkIcon`, part `check`), which opens and closes with it. Where the chips wrap, an unselected one has a quiet fill (`wrappedFill`).
 *  Extends button. */
export interface ChipProps extends ButtonProps {
  label: string;
}
export type ChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
