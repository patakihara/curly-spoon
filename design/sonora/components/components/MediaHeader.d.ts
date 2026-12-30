import { ReactNode } from 'react';

/**
 * Detail-page header for an album, book, podcast or artist: large art, kind label,
 * title, a subtitle that can link onward (artist/author), meta line and two actions.
 */
export interface MediaHeaderProps {
  /**
   * Layout override. Omit it and the header measures itself, going compact (art on top,
   * centred, smaller type) below `compactAt` — a real breakpoint on its own width, so the
   * same header adapts inside a phone frame or a narrow desktop pane without being told.
   */
  platform?: 'desktop' | 'mobile';
  /** Cover art URL. Falls back to the generated gradient when omitted. */
  image?: string;
  /**
   * A collection with no `image` of its own, a list or a digest: its items' covers, four different
   * ones as a 2×2 mosaic, fewer as the first alone, none as the plain tile (CoverArt's `covers`).
   */
  covers?: string[];
  /** Width in px below which the compact layout takes over. Default 600. */
  compactAt?: number;
  /** Uppercase kind line above the title, e.g. "Album", "Audiobook". */
  kindLabel?: string;
  /**
   * The item's name. Omit it when the page's own heading already names the item. With no title
   * and no action row (a person), the kind and meta are a caption: beside the art in a wide pane,
   * centred on it, the meta at the subtitle's size.
   */
  title?: string;
  subtitle?: string;
  meta?: string;
  /** Label on the play button. Default "Play"; null leaves the button out. */
  playLabel?: string | null;
  /**
   * Label on the play-next button. Default "Next"; null leaves the button out, for an item whose
   * one queue button goes to the end of the queue and plays next on a long press.
   */
  nextLabel?: string | null;
  /** Label on the play-last button. Default "Last"; null leaves the button out. */
  lastLabel?: string | null;
  /** Circular art, for artist/author pages. */
  round?: boolean;
  /** Without it its button is drawn disabled. */
  onPlay?: () => void;
  /** Without it its button is drawn disabled. */
  onPlayNext?: () => void;
  /** Without it its button is drawn disabled. */
  onPlayLast?: () => void;
  /** Makes the subtitle an accent-ink link. Without it the subtitle is plain text. */
  onSubtitle?: () => void;
  /** What the item is one part of, under the subtitle: a book's series and its number. */
  partOf?: string;
  /** Makes `partOf` an accent-ink link to the whole it names. Without it the series is plain text. */
  onPartOf?: () => void;
  /** Under the meta line: a `Rating`, the item's community rating, as a book or a podcast carries one. */
  rating?: ReactNode;
  /**
   * Replaces the default Play / Next / Last cluster entirely — a page whose verbs aren't a
   * queue (a podcast's Follow/notify/settings/overflow, an episode's saved/downloaded/share/
   * overflow). The default cluster renders exactly as it does today when this is absent.
   */
  actions?: ReactNode;
  /** After the actions: an `OverflowMenu` with the verbs that get no button, such as Add to library. */
  menu?: ReactNode;
  /** 0–1 resume position; draws a thin rule under the meta line. Omit or pass null for none. */
  progress?: number | null;
  /**
   * On a phone, a DownloadButton after the buttons in this state, keeping the item offline. A
   * desktop keeps nothing offline and never draws it. Omit or pass null for none.
   */
  download?: 'idle' | 'downloading' | 'done' | null;
  /** Starts, cancels or removes the download, depending on `download`. Without it the download control is drawn disabled. */
  onDownload?: () => void;
  /**
   * The accessible name of a round add-to-a-list button after the queue buttons, such as "Add to a
   * list". Null (the default) leaves it out.
   */
  addLabel?: string | null;
  /** Opens the choice of list to add the item to. Without it the add button is drawn disabled. */
  onAdd?: () => void;
}
export declare function MediaHeader(props: MediaHeaderProps): JSX.Element;
