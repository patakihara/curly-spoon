// Generated from checkRow.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';

/** One option of a checklist: its label, and a check at the end while it is selected.
 *  Extends listItem. */
export interface CheckRowProps extends ListItemProps {
  text: string;
  selected: boolean;
}

/** Its sizes and colours. */
export interface CheckRowVisuals extends ListItemVisuals {
  height: number;
  gap: number;
  fontSize: number;
  padX: number;
  icon: string;
  iconSize: number;
  iconOpacity: number;
  iconColor: string;
}
export type CheckRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error' | 'selected';
