// Generated from nowPlaying.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps, SurfaceVisuals } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** What is playing, as one 48px row: art, title over subtitle (mono), transport controls. The same component is the compact peek, the wide floating card and the bar above an expanded Up next sheet — they look identical.
 *  Extends surface. */
export interface NowPlayingProps extends SurfaceProps {
  art: string;
  title: string;
  subtitle: string;
  controls: Slot;
}

/** Its sizes and colours. */
export interface NowPlayingVisuals extends SurfaceVisuals {
  fill: string;
  controlsDirection: string;
  height: number;
  artSize: number;
  artRadius: number;
  gap: number;
  padStart: number;
  padEnd: number;
  textGap: number;
  titleSize: number;
  titleWeight: number;
  subFamily: string;
  subSize: number;
  subColor: string;
  controlGap: number;
  bodyPadX: number;
  bodyGap: number;
}
export type NowPlayingState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
