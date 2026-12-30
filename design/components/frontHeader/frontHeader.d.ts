// Generated from frontHeader.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** The front layer's header (role `frontHeader`): always shown, starts with the caret. */
export interface FrontHeaderProps {
  start: Slot;
  title: Slot;
  end: Slot;
}

/** Its sizes and colours. */
export interface FrontHeaderVisuals {
  height: number;
  padding: string;
  fill: string;
  ink: string;
  align: string;
  spanInset: number;
  spanKeepsStart: boolean;
}
