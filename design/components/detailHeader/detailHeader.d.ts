// Generated from detailHeader.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** The info of a detail page (art, title, link, subtitle, meta, badge, progress bar) in a bar's `expanded` slot, or, as facts, in the page's body. Fades and scales down as the bar collapses (progress); its art is the target of the shared image motion from the opening card. Layouts: column (a person), row (a collection), peek (the mini player: small art beside the text) and player (Now playing: large art filling the width between artMin and artMax, one-line title, centred text; an empty subtitle keeps its line) and facts (no art; what there is of the rest, at the start). */
export interface DetailHeaderProps {
  title: string;
  subtitle: string;
  image: string;
  meta: string;
  progress?: number;
  badge?: ParamValue;
  link?: Slot;
  heading?: string;
}
