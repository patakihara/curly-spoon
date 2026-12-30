// Generated from layerRow.json by design/build.js — edit the .json, not this file.
import type { ListRowProps } from '../listRow/listRow';

/** A row of a menu-like page (Account): it opens another place.
 *  Only restyles listRow, whose code draws it. */
export interface LayerRowProps extends ListRowProps {
}
export type LayerRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
