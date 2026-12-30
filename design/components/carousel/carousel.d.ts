// Generated from carousel.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** A titled, horizontally scrolling row of entries (artwork + title). Activating it opens the item (e.g. the full shelf, a backdrop child).
 *  Extends listItem. */
export interface CarouselProps extends ListItemProps {
  title: string;
  subtitle: string;
  image: string;
  placeholder: boolean;
  entries: Slot;
  opens: string;
}

/** Its sizes and colours. */
export interface CarouselVisuals extends ListItemVisuals {
  entrySize: number;
  snap: string;
  itemPadding: number;
  itemRadius: number;
  inset: number;
  gap: number;
  headingHeight: number;
  subSize: number;
  subColor: string;
  entryGap: number;
  entrySubGap: number;
  entryFontSize: number;
  entryTitleWeight: number;
  entryArtRadius: number;
  entryArtRadiusCircle: number;
  entryAlignCircle: string;
  entryTitleLines: number;
}
export type CarouselState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
