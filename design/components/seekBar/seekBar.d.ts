// Generated from seekBar.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** Track position with elapsed / total times. Bound to player state (`bind: { player: positionMs }`): dragging seeks.
 *  Extends interactive. */
export interface SeekBarProps extends InteractiveProps {
  value: ParamValue;
  options?: { value: string; label: string; selected: boolean }[];
  durationMs: number;
  label: string;
}

/** Its sizes and colours. */
export interface SeekBarVisuals extends InteractiveVisuals {
  direction: string;
  track: string;
  fill: string;
  thumb: number;
  timeSize: number;
  timeColor: string;
  gap: number;
  trackHeight: number;
}
export type SeekBarState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
