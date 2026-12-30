// Generated from interactive.json by design/build.js — edit the .json, not this file.

/** Abstract base of every interactive component: the six states, state layer, ripple, focus ring and disabled / busy opacity, plus the motions for every state transition (state layer, focus ring and disabled / busy opacity fade; pressing grows a disc, part `ripple`, from where it was pressed, which fades once released and grown). A control is busy at once, but only looks it when that lasts longer than `busyDelayMs`. Components extend it and store only what differs. Platforms draw it with one shared helper (web: `interactive.js`). */
export interface InteractiveProps {
}

/** Its sizes and colours. */
export interface InteractiveVisuals {
  stateLayer: number;
  stateLayerColor: string;
  ripple: number;
  radius: number;
  focusRing: string;
  contentOpacity: number;
  busyDelayMs: number;
  cursor: string;
  focusRingWidth: number;
  focusRingOffset: number;
}
export type InteractiveState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
