// Generated from toggleSwitch.json by design/build.js — edit the .json, not this file.
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** A setting's row: its label, a line under it (`text`, optional), and a switch at the end. The whole row presses it. Where its value is no flag there is no switch: the line says what is chosen, and the press opens the choices. */
export interface ToggleSwitchProps {
  value: ParamValue;
  label: string;
  text?: string;
}

/** Its sizes and colours. */
export interface ToggleSwitchVisuals {
  height: number;
  gap: number;
  padY: number;
  lineGap: number;
  textSize: number;
  textInk: string;
  fontSize: number;
  padX: number;
  radius: number;
  trackWidth: number;
  trackHeight: number;
  trackRadius: number;
  trackOff: string;
  trackOn: string;
  thumbSize: number;
  thumbInset: number;
  thumbFill: string;
  thumbOnFill: string;
}
