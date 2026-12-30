// Generated from queueRow.json by design/build.js — edit the .json, not this file.
import type { ListRowProps } from '../listRow/listRow';

/** An Up next entry: art, title, subtitle, drag handle. The current track has a tinted fill.
 *  Only restyles listRow, whose code draws it. */
export interface QueueRowProps extends ListRowProps {
}
export type QueueRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
