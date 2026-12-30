// Generated from rowShelf.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A heading over songs as rows, `rows` to a column (Quick picks, most played songs). A column takes `columnShare` of the width, at most `columnMax`, so the next one peeks in: the columns are swiped sideways and stop at each. One column alone takes the whole width. Songs alone are always shown so, never in a carousel.
 *  Extends listItem. */
export interface RowShelfProps extends ListItemProps {
  title: string;
  subtitle: string;
  entries: Slot;
  opens: string;
}

/** Its sizes and colours. */
export interface RowShelfVisuals extends ListItemVisuals {
  headingGap: number;
  rows: number;
  columnShare: string;
  columnMax: number;
}
export type RowShelfState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
