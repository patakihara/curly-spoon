// Generated from dialog.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Blocking overlay. Traps focus; back closes it before anything else. Use for a decision, with at most two actions.
 *  Extends surface. */
export interface DialogProps extends SurfaceProps {
  title: string;
  body: string;
  confirm: Slot;
  cancel: Slot;
}
export type DialogState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
