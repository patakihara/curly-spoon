// Generated from suggestionRow.json by design/build.js — edit the .json, not this file.
import type { ListItemProps, ListItemVisuals } from '../listItem/listItem';

/** One suggestion in a panel (search predictions, popular searches): a search icon and the text; activating it runs its action (usually setParams on the query).
 *  Extends listItem. */
export interface SuggestionRowProps extends ListItemProps {
  text: string;
}

/** Its sizes and colours. */
export interface SuggestionRowVisuals extends ListItemVisuals {
  height: number;
  gap: number;
  fontSize: number;
  padX: number;
  icon: string;
  iconSize: number;
  iconOpacity: number;
}
export type SuggestionRowState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
