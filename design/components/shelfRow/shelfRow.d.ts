// Generated from shelfRow.json by design/build.js — edit the .json, not this file.
import type { ListRowProps } from '../listRow/listRow';

/** A song in a `rowShelf`: a list row with less room around it and no line under it.
 *  Variant of listRow: drawn by its implementation. */
export interface ShelfRowProps extends ListRowProps {
}
export type ShelfRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
