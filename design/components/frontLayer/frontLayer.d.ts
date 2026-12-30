// Generated from frontLayer.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** The backdrop's content surface, one per backdrop page. Its top edge follows the back layer: expanded, partly collapsed (scrim) or fully collapsed (header only: what is under it fades out, `bodyOpacity`). Not interactive itself; its header and items are. Collapsed, it only answers a tap, anywhere on it, which expands it again.
 *  Extends surface. */
export interface FrontLayerProps extends SurfaceProps {
  position: string;
  top: number;
  header: Slot;
  content: Slot;
}

/** Its sizes and colours. */
export interface FrontLayerVisuals extends SurfaceVisuals {
  divider: string;
  edge: string;
  cornerTL: number;
  cornerTR: number;
  headerHeight: number;
  fill: string;
  scrollThumb: string;
  scrollThumbWidth: number;
  scrollThumbMin: number;
  scrollThumbInset: number;
  scrollThumbRadius: number;
  scrollThumbHover: string;
  scrollThumbHoverWidth: number;
  scrollThumbHoverRadius: number;
  scrollThumbHit: number;
  collapseSlack: number;
  bodyOpacity: number;
}
export type FrontLayerState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'expanded' | 'partial' | 'full';
