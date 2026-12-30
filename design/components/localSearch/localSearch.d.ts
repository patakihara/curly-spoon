// Generated from localSearch.json by design/build.js — edit the .json, not this file.
import type { SearchFieldProps, SearchFieldVisuals } from '../searchField/searchField';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Local search in a header (front layer, app bar): an icon until the content scrolls (or it is tapped), then a thin, squarish search field. Bound to the page's own text param (usually 'find'); the data source filters by it. Drawn by searchField.
 *  Extends searchField. */
export interface LocalSearchProps extends SearchFieldProps {
  end: Slot;
}

/** Its sizes and colours. */
export interface LocalSearchVisuals extends SearchFieldVisuals {
  fillClosed: string;
  iconBoxOpen: number;
  iconSizeOpen: number;
  iconSizeClosed: number;
  iconSizeClosedSmall: number;
  iconOpacityOpen: number;
  minWidth: number;
  width: number;
  slotPad: number;
  endGap: number;
  iconSmallBelow: number;
}
export type LocalSearchState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
