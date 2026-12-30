// Generated from splash.json by design/build.js — edit the .json, not this file.

/** Shown while the app starts (AppConfig.launch): the logo in the accent colour (logo, logoSize) on the back-layer colour, its levels loop running as the loading indicator. It appears from state entering (logoOpacity 0, logoScale 0.8) to enabled. No visible text; label is the accessible name. Gives way to the app by the app.launch steps of the choreography: the logo stops and fades with the splash (signed out, it moves onto the sign-in page's). */
export interface SplashProps {
  label: string;
}

/** Its sizes and colours. */
export interface SplashVisuals {
  logo: string;
  logoSize: number;
  logoOpacity: number;
  logoScale: number;
  fill: string;
}
export type SplashState = 'entering' | 'enabled';
