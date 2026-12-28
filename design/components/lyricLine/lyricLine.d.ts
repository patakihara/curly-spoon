// Generated from lyricLine.json by design/build.js — edit the .json, not this file.
import type { ListRowProps } from '../listRow/listRow';

/** One line of lyrics: large words, no picture; the one being sung is larger.
 *  Variant of listRow: drawn by its implementation. */
export interface LyricLineProps extends ListRowProps {
}
export type LyricLineState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
