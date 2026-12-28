// Generated from trackRow.json by design/build.js — edit the .json, not this file.
import type { ListRowProps } from '../listRow/listRow';

/** A track in a list of an album or a show: its number or a small picture, its length at the end.
 *  Variant of listRow: drawn by its implementation. */
export interface TrackRowProps extends ListRowProps {
}
export type TrackRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
