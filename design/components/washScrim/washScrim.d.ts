// Generated from washScrim.json by design/build.js — edit the .json, not this file.
import type { ScrimProps, ScrimVisuals } from '../scrim/scrim';

/** The light veil over the partly collapsed front layer: a scrim whose `tone` is `wash`.
 *  Only restyles scrim, whose code draws it. */
export interface WashScrimProps extends ScrimProps {
}

/** Its sizes and colours. */
export interface WashScrimVisuals extends ScrimVisuals {
}
export type WashScrimState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
