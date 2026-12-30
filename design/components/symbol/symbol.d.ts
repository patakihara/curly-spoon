// Generated from symbol.json by design/build.js — edit the .json, not this file.

/** A Material Symbol (variable font: fill, weight, grade, optical size). Every icon in the app is a symbol except the logo. When a control's glyph changes, or another control takes its place with another glyph (Play → Last), the new one turns and grows in (motion `icon`, or the component's own); a selected or checked glyph's fill changes over a short time (motion `fill`). Icon-bearing components (iconButton, fab, navItem, drawerItem, menu items) draw their icon with it. */
export interface SymbolProps {
  icon: string;
  fill: number;
  weight: number;
  grade: number;
  opticalSize: number;
}

/** Its sizes and colours. */
export interface SymbolVisuals {
  font: string;
  fill: number;
  weight: number;
  grade: number;
  size: number;
  color: string;
  mirrored: number[];
  padEnd: number;
  slotMaxWidth: number;
}
export type SymbolState = 'selected' | 'checked';
