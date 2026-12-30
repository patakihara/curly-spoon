// Generated from listItem.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';

/** An area that can be pressed, with its ripple and nothing else to see: no title, no image. Rows, tiles, switches and headings lay it over themselves. Its name misleads: it is no list item.
 *  Extends interactive. */
export interface ListItemProps extends InteractiveProps {
}

/** Its sizes and colours. */
export interface ListItemVisuals extends InteractiveVisuals {
  color: string;
}
export type ListItemState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
