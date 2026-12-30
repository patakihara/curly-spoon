// Generated from tileGrid.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A heading over small tiles in columns (Jump back in). As many columns as fit, each at least `tileMin` wide.
 *  Extends listItem. */
export interface TileGridProps extends ListItemProps {
  title: string;
  subtitle: string;
  entries: Slot;
  opens: string;
}

/** Its sizes and colours. */
export interface TileGridVisuals extends ListItemVisuals {
  inset: number;
  headingGap: number;
  tileMin: number;
  gap: number;
}
export type TileGridState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
