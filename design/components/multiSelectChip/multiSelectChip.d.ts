// Generated from multiSelectChip.json by design/build.js — edit the .json, not this file.
import type { ChipProps } from '../chip/chip';

/** One option inside multiSelectChips, where several can be on. A selected one has a check before its label (`checkIcon`, part `check`), which opens and closes with it.
 *  Extends chip. */
export interface MultiSelectChipProps extends ChipProps {
}
export type MultiSelectChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked' | 'selected';
