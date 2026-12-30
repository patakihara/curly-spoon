// Generated from listItem.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps } from '../interactive/interactive';

/** A generic tappable surface: the sheet peek, the floating card, the front-layer header.
 *  Extends interactive. */
export interface ListItemProps extends InteractiveProps {
}
export type ListItemState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
