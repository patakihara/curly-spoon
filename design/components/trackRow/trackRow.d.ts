// Generated from trackRow.json by design/build.js — edit the .json, not this file.
import type { ListRowProps, ListRowVisuals } from '../listRow/listRow';

/** A track in a list of an album or a show: its number or a small picture, its length at the end.
 *  Only restyles listRow, whose code draws it. */
export interface TrackRowProps extends ListRowProps {
}

/** Its sizes and colours. */
export interface TrackRowVisuals extends ListRowVisuals {
}
export type TrackRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
