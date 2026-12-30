// Generated from chipRow.json by design/build.js — edit the .json, not this file.
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** What multiSelectChips and singleSelectChips share: a row of chips, one per option, and its spacing. */
export interface ChipRowProps {
  value: ParamValue;
  options: { value: string; label: string; selected: boolean }[];
}

/** Its sizes and colours. */
export interface ChipRowVisuals {
  height: number;
  gap: number;
  inset: number;
}
