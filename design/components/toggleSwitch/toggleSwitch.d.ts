// Generated from toggleSwitch.json by design/build.js — edit the .json, not this file.
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** An on/off setting or filter: its label, and a switch at the end. The whole row presses it. */
export interface ToggleSwitchProps {
  value: ParamValue;
  label: string;
  text: string;
}
