// Generated from appBarPage.json by design/build.js — edit the .json, not this file.
export type Slot = unknown;   // a ComponentRef list (api.d.ts §1)

/** An app-bar page (role `appBarPage`): the app bar (`appBar`) over scrolling content or a fixed body. Parts come from the page config (`header`, `content` | `body`); a body without an inner sheet is a centred column (bodyPadding, bodyGap). Its look is the app bar's (page / layer form). A page with an inner sheet is a `playerPage`, which extends this. */
export interface AppBarPageProps {
  header: Slot;
  content: Slot;
  body: Slot;
  controls: Slot;
}

/** Its sizes and colours. */
export interface AppBarPageVisuals {
  surface: string;
  bodyPadding: string;
  controlsPadding: string;
  controlsGap: number;
  bodyAlign: string;
  bodyGap: number;
  scrollThumb: string;
  scrollThumbWidth: number;
  scrollThumbMin: number;
  scrollThumbInset: number;
  scrollThumbRadius: number;
  scrollThumbHover: string;
  scrollThumbHoverWidth: number;
  scrollThumbHoverRadius: number;
  scrollThumbHit: number;
}
