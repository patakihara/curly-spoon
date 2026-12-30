// Generated from valueButton.json by design/build.js — edit the .json, not this file.
import type { ButtonProps, ButtonVisuals } from '../button/button';

/** A glyph or a word with a value beside it, in a row of icon buttons: the speed, the sleep timer. As tall as they are.
 *  Only restyles button, whose code draws it. */
export interface ValueButtonProps extends ButtonProps {
}

/** Its sizes and colours. */
export interface ValueButtonVisuals extends ButtonVisuals {
}
export type ValueButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
