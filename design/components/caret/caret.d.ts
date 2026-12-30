// Generated from caret.json by design/build.js — edit the .json, not this file.
import type { IconButtonProps, IconButtonVisuals } from '../iconButton/iconButton';

/** The back layer header's disclosure control, always at the right of the header. Composition hires it for the front header's disclosure button, whose action toggles the back layer. Points down while the back layer is concealed and turns over as it expands, with the back layer's own timing. Drawn by the icon button.
 *  Only restyles iconButton, whose code draws it. */
export interface CaretProps extends IconButtonProps {
}

/** Its sizes and colours. */
export interface CaretVisuals extends IconButtonVisuals {
  rotation: number;
}
export type CaretState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'checked';
