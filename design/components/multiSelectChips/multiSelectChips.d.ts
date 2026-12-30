// Generated from multiSelectChips.json by design/build.js — edit the .json, not this file.
import type { ChipRowProps, ChipRowVisuals } from '../chipRow/chipRow';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Chips where several can be picked, for a choices param: one multiSelectChip per option, each toggling. Composition hires it for input contracts on a choices param; value and options come from the engine.
 *  Extends chipRow. */
export interface MultiSelectChipsProps extends ChipRowProps {
  more?: Slot;
}

/** Its sizes and colours. */
export interface MultiSelectChipsVisuals extends ChipRowVisuals {
  moreAfter: number;
}
