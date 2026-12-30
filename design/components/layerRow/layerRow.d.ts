// Generated from layerRow.json by design/build.js — edit the .json, not this file.
import type { ListRowProps, ListRowVisuals } from '../listRow/listRow';

/** A row of a menu-like page (Account): it opens another place.
 *  Only restyles listRow, whose code draws it. */
export interface LayerRowProps extends ListRowProps {
}

/** Its sizes and colours. */
export interface LayerRowVisuals extends ListRowVisuals {
}
export type LayerRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
