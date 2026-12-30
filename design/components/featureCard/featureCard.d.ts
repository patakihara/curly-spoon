// Generated from featureCard.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** One thing to look at closer: its cover beside its title and facts, what it is about, why it is suggested (reason), its menu, and what can be done with it (actions, such as Request). The whole card opens it; the buttons are their own.
 *  Extends listItem. */
export interface FeatureCardProps extends ListItemProps {
  title: string;
  subtitle: string;
  image: string;
  description: string;
  reason: string;
  badge: ParamValue;
  more: Slot;
  actions: Slot;
}

/** Its sizes and colours. */
export interface FeatureCardVisuals extends ListItemVisuals {
  fill: string;
  pad: number;
  gap: number;
  art: number;
  artRadius: number;
  artFill: string;
  textGap: number;
  titleSize: number;
  titleWeight: number;
  titleLines: number;
  subSize: number;
  subColor: string;
  subLines: number;
  aboutSize: number;
  aboutLines: number;
  aboutColor: string;
  aboutLineHeight: number;
  reasonSize: number;
  reasonColor: string;
  reasonLines: number;
}
export type FeatureCardState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
