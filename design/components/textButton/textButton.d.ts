// Generated from textButton.json by design/build.js — edit the .json, not this file.
import type { ButtonProps, ButtonVisuals } from '../button/button';

/** Words you can press, flush with the text around them.
 *  Only restyles button, whose code draws it. */
export interface TextButtonProps extends ButtonProps {
}

/** Its sizes and colours. */
export interface TextButtonVisuals extends ButtonVisuals {
}
export type TextButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
