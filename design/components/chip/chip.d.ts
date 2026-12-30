// Generated from chip.json by design/build.js — edit the .json, not this file.
import type { ButtonProps, ButtonVisuals } from '../button/button';

/** What a filter chip and a choice chip share: shape, size and colours. Where chips wrap, an unselected one has a quiet fill (`wrappedFill`).
 *  Extends button. */
export interface ChipProps extends ButtonProps {
  label: string;
}

/** Its sizes and colours. */
export interface ChipVisuals extends ButtonVisuals {
  wrappedFill: string;
}
export type ChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked' | 'selected';
