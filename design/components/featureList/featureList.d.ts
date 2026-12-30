// Generated from featureList.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A heading over large cards (`featureCard`), one below the other on a phone and side by side where each has at least `cardMin`.
 *  Extends listItem. */
export interface FeatureListProps extends ListItemProps {
  title: string;
  subtitle: string;
  entries: Slot;
  opens: string;
}

/** Its sizes and colours. */
export interface FeatureListVisuals extends ListItemVisuals {
  headingGap: number;
  inset: number;
  gap: number;
  cardMin: number;
}
export type FeatureListState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
