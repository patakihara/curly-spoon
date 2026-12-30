// Generated from menuSheet.json by design/build.js — edit the .json, not this file.
import type { MenuProps, MenuVisuals } from '../menu/menu';

/** A menu that is a bottom sheet on a phone, with a handle and a scrim: what a ⋮ button opens. On wide screens it is a popup, as any menu.
 *  Only restyles menu, whose code draws it. */
export interface MenuSheetProps extends MenuProps {
}

/** Its sizes and colours. */
export interface MenuSheetVisuals extends MenuVisuals {
}
export type MenuSheetState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
