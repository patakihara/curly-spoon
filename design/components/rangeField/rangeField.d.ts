// Generated from rangeField.json by design/build.js — edit the .json, not this file.
import type { InteractiveProps, InteractiveVisuals } from '../interactive/interactive';
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** Two number fields (from – to) for a number range param, clamped to the param's min / max. Commits on blur / enter.
 *  Extends interactive. */
export interface RangeFieldProps extends InteractiveProps {
  value: ParamValue;
  options: { value: string; label: string; selected: boolean }[];
  fromLabel: string;
  toLabel: string;
  min: number;
  max: number;
  step: number;
}

/** Its sizes and colours. */
export interface RangeFieldVisuals extends InteractiveVisuals {
  height: number;
  fill: string;
  ink: string;
  width: number;
  gap: number;
  fontSize: number;
  padX: number;
  separatorOpacity: number;
}
export type RangeFieldState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
