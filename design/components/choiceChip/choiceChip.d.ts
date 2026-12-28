// Generated from choiceChip.json by design/build.js — edit the .json, not this file.
import type { ChipProps } from '../chip/chip';

/** One option inside choiceChips, where exactly one is on. The selected one has a check before its label (`checkIcon`, part `check`), which opens and closes with it.
 *  Extends chip. */
export interface ChoiceChipProps extends ChipProps {
}
export type ChoiceChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
