// Generated from signInPage.json by design/build.js — edit the .json, not this file.
import type { SurfaceProps } from '../surface/surface';
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** Shown by the sign-in gate instead of the decks: the logo in the accent colour (logo, logoSize, at rest), title, text and the action: the gate's page, its header's title, its body's text and button. Signing in plays the app.session steps, much like launch: the logo moves onto the app's logo.
 *  Extends surface. */
export interface SignInPageProps extends SurfaceProps {
  header: Slot;
  body: Slot;
}
export type SignInPageState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus' | 'busy' | 'error';
