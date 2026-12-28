// Generated from filterChip.json by design/build.js — edit the .json, not this file.
import type { ChipProps } from '../chip/chip';

/** One option inside filterChips, where several can be on at once. A selected one is filled and has no check.
 *  Variant of chip: drawn by its implementation. */
export interface FilterChipProps extends ChipProps {
}
export type FilterChipState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
