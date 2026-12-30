// Generated from gridCard.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** One item in a grid. Composition hires it for the item contract, like listRow.
 *  Extends listItem. */
export interface GridCardProps extends ListItemProps {
  title: string;
  subtitle: string;
  image: string;
  placeholder: boolean;
  shape: string;
  progress: number;
  badge: ParamValue;
  dot: string;
  dimmed: boolean;
  label: string;
}

/** Its sizes and colours. */
export interface GridCardVisuals extends ListItemVisuals {
  artRadius: number;
  artRadiusCircle: number;
  width: number | string;
  artInsetCircle: string;
  artFill: string;
  textAlignCircle: string;
  bodyPad: string;
  bodyGap: number;
  titleSize: number;
  titleWeight: number;
  subSize: number;
  subColor: string;
  titleLines: number;
}
export type GridCardState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
