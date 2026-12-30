// Generated from link.json by design/build.js — edit the .json, not this file.
import type { TextButtonProps } from '../textButton/textButton';

/** Words that go somewhere, in the accent, no taller than their line.
 *  Only restyles textButton, whose code draws it. */
export interface LinkProps extends TextButtonProps {
}
export type LinkState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
