// Generated from textButton.json by design/build.js — edit the .json, not this file.
import type { ButtonProps } from '../button/button';

/** Words you can press, flush with the text around them.
 *  Only restyles button, whose code draws it. */
export interface TextButtonProps extends ButtonProps {
}
export type TextButtonState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
