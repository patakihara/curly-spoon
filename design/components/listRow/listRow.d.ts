// Generated from listRow.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** One item in a list. Composition hires it for the item contract: its values (title, subtitle, opens) come from the engine, and it opens the item. A person's artwork (shape circle) is round, any other square. The icon at its end (trailing) says what it opens; without one, the hire's. Rows with nothing to open and nothing to play are not pressable: disabled, dimmed unless the hire says otherwise. A numbered item shows its number where its art would be; the one in use is marked (tint, title and icon in the colour of playback); a finished one has a check before its subtitle; one already gone by (past) is fainter; a note is one line of words. A movable row has a handle: dragged, or moved by the arrow keys on it, the row lifts and the others make room.
 *  Extends listItem. */
export interface ListRowProps extends ListItemProps {
  title: string;
  subtitle: string;
  image: string;
  opens: string;
  trailing?: string;
  placeholder: boolean;
  shape: string;
  progress: number;
  badge: ParamValue;
  dot: string;
  dimmed: boolean;
  label: string;
  current: boolean;
  number?: number;
  done?: boolean;
  more?: Slot;
  featured: boolean;
  actions?: Slot;
  past?: boolean;
  note?: boolean;
  move?: Slot;
  ahead?: boolean;
}

/** Its sizes and colours. */
export interface ListRowVisuals extends ListItemVisuals {
  artRadiusCircle: number;
  thumbRadius: number;
  thumb: number;
  trailing: string;
  padY: number;
  divider: string;
  gap: number;
  padX: number;
  textGap: number;
  titleSize: number;
  titleWeight: number;
  subGap: number;
  subSize: number;
  subColor: string;
  subIconSize: number;
  trailingSize: number;
  trailingColor: string;
  dividerColor: string;
  artFill: string;
  dividerOpacity: number;
  currentFill: string;
  currentIcon: string;
  currentInk: string;
  doneIcon: string;
  numberSize: number;
  figures: string;
  moreEnd: number;
  featuredThumb: number;
  featuredTitleSize: number;
  actionGap: number;
  pastOpacity: number;
  notePadY: number;
  dragFill: string;
  dragShadow: string;
  dragEdge: number;
  dragSpeed: number;
  currentTitleSize: null;
  aheadOpacity: number;
  numberedSub: string;
  numberWidth: number;
}
export type ListRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
