// Generated from scrim.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';

/** The veil over what a layer covers while something sits above it; tapping it sends the layer's own tap (the front layer's: collapse the back layer).
 *  Only restyles surface, whose code draws it. */
export interface ScrimProps extends SurfaceProps {
}

/** Its sizes and colours. */
export interface ScrimVisuals extends SurfaceVisuals {
  fill: string;
}
export type ScrimState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
