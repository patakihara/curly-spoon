// Generated from multiSelectChip.json by design/build.js — edit the .json, not this file.
import type { ChipProps, ChipVisuals } from '../chip/chip';

/** One option inside multiSelectChips, where several can be on. A selected one has a check before its label (`checkIcon`, part `check`), which opens and closes with it.
 *  Extends chip. */
export interface MultiSelectChipProps extends ChipProps {
}

/** Its sizes and colours. */
export interface MultiSelectChipVisuals extends ChipVisuals {
  checkIcon: string;
  checkSize: number;
  checkGap: number;
}
export type MultiSelectChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked' | 'selected';
