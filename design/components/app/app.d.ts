// Generated from app.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)
export type ParamValue = string | string[] | boolean | number | [number, number] | [string, string] | null;   // api.d.ts §1

/** The app itself (role `app`): the current deck's page, the navigation beside or under it, the layers and overlays over them, and the covers (splash, a gate's page) over all of it. Its look is only what text and native controls inherit: the ink, the font size and the colour scheme (light or dark). */
export interface AppProps {
  navigation: Slot;
  deck: Slot;
  under: Slot;
  layers: Slot;
  overlays: Slot;
  splash: Slot;
  gate: Slot;
  dir: string;
  covered: ParamValue;
}

/** Its sizes and colours. */
export interface AppVisuals {
  ink: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  frameHeight: number;
  placeholders: number;
  scheme: string;
}
