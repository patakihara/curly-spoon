// Generated from tile.json by design/build.js — edit the .json, not this file.
import type { ListItemProps } from '../listItem/listItem';

/** One small item: its cover beside its title and subtitle, on a raised fill. `tileGrid` holds them.
 *  Extends listItem. */
export interface TileProps extends ListItemProps {
  title: string;
  subtitle: string;
  image: string;
  progress: number;
  dot: string;
  dimmed: boolean;
  label: string;
}
export type TileState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
