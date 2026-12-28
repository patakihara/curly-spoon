// Generated from filterChips.json by design/build.js — edit the .json, not this file.
import type { ChipRowProps } from '../chipRow/chipRow';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A control for a choices param: one filterChip per option, each toggling, so several can be on. Composition hires it for input contracts on a choices param; value and options come from the engine.
 *  Extends chipRow. */
export interface FilterChipsProps extends ChipRowProps {
  more: Slot;
}
