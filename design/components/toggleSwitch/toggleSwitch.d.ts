// Generated from toggleSwitch.json by design/build.js — edit the .json, not this file.
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** A setting's row: its label, a line under it (`text`, optional), and a switch at the end. The whole row presses it. Where its value is no flag there is no switch: the line says what is chosen, and the press opens the choices. */
export interface ToggleSwitchProps {
  value: ParamValue;
  label: string;
  text?: string;
}
