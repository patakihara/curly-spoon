// Generated from singleSelectChip.json by design/build.js — edit the .json, not this file.
import type { ChipProps } from '../chip/chip';

/** One option inside singleSelectChips, where exactly one is on. The selected one is filled and has no check.
 *  Only restyles chip, whose code draws it. */
export interface SingleSelectChipProps extends ChipProps {
}
export type SingleSelectChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked' | 'selected';
