// Every thing. Nobody writes a contract here: it follows from the parts (rules.ts).
//   config   what the app says of it, and is shown      data      what the backend sends of it     state    what changes while it runs
//   computed what core works out, written nowhere       needs     what it finds around it          offers   what others may find here
//   inner    core's own: where to look, when to show, what to remember. Never shown
// A field that holds another thing names that thing. app-config.json stays flat: config and inner.config together (ConfigOf).
import type * as A from './today';
import type { Thing, By } from './rules';

type Words = A.PropValue<string>;
type Flag = A.PropValue<boolean>;
interface Listed<K extends string> { kind: K; name: A.ItemName; when?: A.Condition }      // what a thing in a list of things must say
/** Anything with a name can be in a list of things. */
export interface Named extends Thing { inner: { config: { kind: string; name: A.ItemName } } }

// ── items ──
export interface Button extends Thing<'button'> {
  config: { label: Words; text?: Words; checked?: Flag; state?: Words; announce?: Words; action: A.Actions | A.IfActions };
  inner: { config: Listed<'button'> & { id?: string } };
}
export interface Logo extends Thing<'logo'> { config: { label: Words; action?: A.Actions }; computed: { playing: boolean }; inner: { config: Listed<'logo'> } }
export interface Text extends Thing<'text'> { config: { text: Words }; inner: { config: Listed<'text'> } }
export interface Switch extends Thing<'switch'> {
  config: { label: Words };
  computed: { value: By<A.ParamValue, 'setParams'>; next: A.ParamValue; options: A.ParamOption[] };
  inner: { config: Listed<'switch'> & { param: A.ParamName } };
}
export interface Find extends Thing<'find'> {
  config: { placeholder: Words };
  computed: { open: By<boolean, 'openFind' | 'closeFind'>; value: By<string, 'setParams'> };
  inner: { config: Listed<'find'> & { param: A.ParamName }; state: A.FindState };
}
export interface Detail extends Thing<'detail'> {
  config: { title: Words; subtitle?: Words; image?: A.PropValue<A.ImageRef>; meta?: Words; progress?: A.PropValue<number>; badge?: Words; heading?: Words; link?: Button };
}
export interface DetailItem extends Thing<'detailItem'> { config: { detail: Detail }; inner: { config: Listed<'detail'> } }   // a detail in a list: a name for it
export interface Seek extends Thing<'seek'> { config: { label: Words }; computed: { positionMs: By<number, 'seek'>; durationMs?: number }; inner: { config: Listed<'seek'> } }

// ── headers ──
export interface Header extends Thing<'header'> {
  config: { items: Named[]; detail?: Detail };
  needs: { title?: string; progress: By<number, 'scroll'> };
}
export interface FrontHeader extends Thing<'frontHeader'> {
  config: { title: Words; items: Named[] };
  needs: { expanded: By<boolean, 'toggleExpanded'> };
}

// ── controls ──
/** What a param is called and what may be chosen: its control looks it up by name. */
interface ParamShown { type: A.ParamType; axis?: boolean; label?: Words; description?: Words; placeholder?: Words; min?: number; max?: number; step?: number }
type Choice = By<A.ParamValue, 'setParams' | 'toggleParam' | 'applyParams' | 'discardParams' | 'editParam'>;
export interface Option extends Thing<'option'> { computed: { value: string; label: string; selected: By<boolean, 'setParams' | 'toggleParam'> } }
export interface ParamControl extends Thing<'paramControl'> {
  computed: ParamShown & { value: Choice; options: Option[]; pending: boolean; summary: string; more?: By<boolean, 'openMore'> };
  asks: 'openOverlay';                                       // a dropdown opens its options as a menu
  inner: { config: { bind?: A.ParamName; pref?: A.PrefName; options?: A.Source<A.ParamOption[]>; when?: A.Condition; more?: A.ParamControlMoreConfig; action?: A.Action; kind?: 'paramControl'; name?: A.ItemName } };
}
export interface ParamControlItem extends Thing<'paramControlItem'> { computed: ParamControl['computed']; asks: 'openOverlay'; inner: { config: Listed<'paramControl'> & { bind: A.ParamName } } }
export interface ParamControlRow extends Thing<'paramControlRow'> {
  config: { controls: ParamControl[] };
  computed: { label?: string; pending: By<boolean, 'applyParams' | 'discardParams'> };
  inner: { config: { when?: A.Condition } };
}
export interface ParamControlMore extends Thing<'paramControlMore'> { computed: { title?: string; rows: ParamControlRow[] }; asks: 'closeMore' }

// ── lists ──
/** What every item has: a card shows just this. */
interface ItemShown { title: A.ItemText; subtitle?: A.ItemText[] | A.ItemText; image?: A.ImageRef; shape: A.ItemShape; progress?: number; badge?: A.BadgeView; dot?: A.ItemText; dimmed?: boolean }
interface FromList { action?: A.Actions }                    // open it, else what the list says
interface ItemInner { data: { id: A.ItemId; opens?: A.ItemLink; at?: number; marked?: boolean } }
export interface Card extends Thing<'card'> { data: ItemShown; computed: FromList & { label?: string; placeholder: boolean }; inner: ItemInner }
export interface Row extends Thing<'row'> {
  data: ItemShown & { number?: number; done?: boolean; past?: boolean; note?: boolean };
  computed: FromList & { label?: string; placeholder: boolean; current: boolean; move?: A.Actions };
  needs: { more?: Button; actions?: Button[] };              // the list's, for each of its rows
  inner: ItemInner;
}
export interface Feature extends Thing<'feature'> { data: ItemShown & { description?: string; reason?: A.ItemText }; computed: FromList & { label?: string; placeholder: boolean }; needs: { more?: Button; actions?: Button[] }; inner: ItemInner }
export interface Shelf extends Thing<'shelf'> { data: { title: A.ItemText; subtitle?: A.ItemText[] | A.ItemText; entries: (Card | Row | Feature)[] }; computed: FromList & { placeholder: boolean }; inner: ItemInner }
export interface Line extends Thing<'line'> { data: { title: A.ItemText; note?: boolean }; computed: FromList & { current: boolean; ahead: boolean }; inner: ItemInner }
type AnyItem = Card | Row | Feature | Shelf | Line;
export interface Group extends Thing<'group'> { computed: { title: string; items: AnyItem[]; action?: Button } }
export interface ContentState extends Thing<'contentState'> { computed: { state: A.ContentViewState; text?: string; retry?: By<boolean, 'retry'>; action?: Button } }
export interface Content extends Thing<'content'> {
  computed: { groups: Group[]; index: boolean; state?: ContentState; banner?: ContentState };
  offers: { more?: Button; actions?: Button[] };
  inner: { config: Omit<A.ContentConfig, 'retry' | 'move'>; data: A.ContentData };
}

// ── pages ──
/** What a page must have. Anything that has it can be opened, put in a deck or in a layer. */
export interface Page extends Thing {
  offers: { title: string; params: A.PageParams };
  inner: { config: { id: A.PageId; kind: string; title: A.Title }; state: { params: Record<A.ParamName, A.Scoped<A.ParamValue>> } };
}
interface PageInner<K extends string> { config: { id: A.PageId; kind: K; title: A.Title; params?: A.Params; statePolicy?: unknown }; state: { opener?: A.ItemData; template?: A.PageTemplateId; params: Record<A.ParamName, A.Scoped<A.ParamValue>>; pending?: Record<A.ParamName, A.ParamValue> } }
export interface BackLayer extends Thing<'backLayer'> {
  config: { header: Header; actions?: Button[]; controls?: ParamControlRow[]; panel?: ParamControlRow[]; panelActions?: Button[] };
  state: { expanded: By<boolean, 'toggleExpanded'>; headerHidden: boolean; scroll: By<number, 'scroll'> };   // scroll: its panel's
  computed: { regions: A.BackLayerRegionView[]; more?: ParamControlMore };
  offers: { progress: By<number, 'scroll'> };
  inner: { state: { openMore: A.ParamName[] } };
}
export interface FrontLayer extends Thing<'frontLayer'> {
  config: { header: FrontHeader; content: Content };
  state: { scroll: By<number, 'scroll'> };
  computed: { position: A.FrontPosition; top: number };
  inner: { config: { collapse: A.PropValue<A.FrontCollapse> } };
}
export interface BackdropPage extends Thing<'backdropPage'> {
  config: { back: BackLayer; front: FrontLayer };
  offers: Page['offers'] & { expanded: BackLayer['state']['expanded'] };
  inner: PageInner<'backdrop'>;
}
interface BarPage { header: Header; content?: Content; body?: Named[]; controls?: ParamControlRow[] }
type BarOffers = Page['offers'] & { progress: By<number, 'scroll'> };
type BarState = { scroll: By<number, 'scroll'> };
export interface AppBarPage extends Thing<'appBarPage'> { config: BarPage; state: BarState; offers: BarOffers; inner: PageInner<'appBar'> }
export interface PlayerPage extends Thing<'playerPage'> { config: BarPage & { sheet: PageSheet }; state: BarState; offers: BarOffers; inner: PageInner<'appBar'> }
export interface PageSheet extends Thing<'pageSheet'> {
  config: { paramControl?: ParamControl; content: Content };
  state: { expanded: By<boolean, 'toggleExpanded'>; away?: By<boolean, 'setFollow'> };
  computed: { follows: boolean; follow?: Button };
}

// ── layers ──
/** What a layer must have. */
export interface Layer extends Thing { config: { label: Words }; state: { open: By<boolean, 'openLayer' | 'closeLayer'> }; computed: { page: Page }; inner: { config: { id: A.LayerId } } }
interface LayerInner<K extends string> { config: { id: A.LayerId; kind: K; pages: { base: A.PageId; set: unknown[] }; linkTarget?: A.LinkTarget; history: A.HistoryMode | A.HistoryByLayout; statePolicy: unknown }; state: { stack: A.StackEntry[] } }
/** What a sheet shows while closed: the little player. */
export interface SheetLayer extends Thing<'sheetLayer'> {
  config: Layer['config'] & { peek: Peek };
  state: Layer['state'];
  computed: Layer['computed'] & { form: A.SheetForm; side?: A.SideMode; peekPlace?: A.Rect };
  offers: { open: Layer['state']['open'] };
  inner: LayerInner<'sheet'> & { config: { compact: A.BottomSheetForm } };
}
export interface Peek extends Thing<'peek'> { config: { header: Header }; needs: { open: Layer['state']['open'] } }
export interface DrawerLayer extends Thing<'drawerLayer'> { config: Layer['config']; state: Layer['state']; computed: Layer['computed']; inner: LayerInner<'drawer'> }
export interface FullscreenLayer extends Thing<'fullscreenLayer'> { config: Layer['config']; state: Layer['state']; computed: Layer['computed']; inner: LayerInner<'fullscreen'> }

// ── what opens over everything ──
export interface Overlay extends Thing { asks: 'closeOverlay'; inner: { config: { id: string; blocking: boolean } } }
interface OverlayInner<K extends string> { config: { id: string; kind: K; blocking: boolean; history?: A.OverlayHistory } }
export interface Dialog extends Thing<'dialog'> { config: { title?: Words; body?: Words; confirm: Words; action: A.Actions }; asks: 'closeOverlay'; inner: OverlayInner<'dialog'> }   // closing it is always there
export interface Menu extends Thing<'menu'> { config: { items: Button[] }; state: { sentBy?: A.NodeKey }; asks: 'closeOverlay'; inner: OverlayInner<'menu'> & { config: { item?: A.Bind | A.ItemData } } }
export interface Snackbar extends Thing<'snackbar'> { config: { text: Words; action?: Button }; asks: 'closeOverlay'; inner: OverlayInner<'snackbar'> & { config: { timeoutMs?: number } } }

// ── around the app ──
export interface Destination extends Thing<'destination'> {
  config: { label: Words };
  computed: { selected: By<boolean, 'switchDeck' | 'reselectDeck'> };
  inner: { config: { id: A.DeckId; page: unknown; linkTarget?: A.LinkTarget; statePolicy?: A.DeckStatePolicy } };
}
export interface Navigation extends Thing<'navigation'> {
  config: { items?: Button[] };
  state: { expanded: By<boolean, 'toggleNavigation'>; labelsHidden: boolean };
  computed: { visible: boolean; destinations: Destination[] };
  inner: { config: { statePolicy: unknown } };
}
export interface Splash extends Thing<'splash'> { inner: { config: { minMs?: number } } }
export interface App extends Thing<'app'> {
  config: { navigation: Navigation; layers: Layer[] };
  computed: { dir: A.Direction; covered: A.Covered; deck: Page; under?: BackdropPage; overlays: Overlay[]; splash?: Splash; gate?: Page };
  inner: { config: Omit<A.AppConfig, 'navigation' | 'layers'>; state: A.AppState };
}

/** Every thing, by name. */
export interface Things {
  button: Button; logo: Logo; text: Text; switch: Switch; find: Find; detail: Detail; detailItem: DetailItem; seek: Seek; header: Header; frontHeader: FrontHeader;
  option: Option; paramControl: ParamControl; paramControlItem: ParamControlItem; paramControlRow: ParamControlRow; paramControlMore: ParamControlMore;
  card: Card; row: Row; feature: Feature; shelf: Shelf; line: Line; group: Group; contentState: ContentState; content: Content;
  backLayer: BackLayer; frontLayer: FrontLayer; backdropPage: BackdropPage; appBarPage: AppBarPage; playerPage: PlayerPage; pageSheet: PageSheet;
  sheetLayer: SheetLayer; peek: Peek; drawerLayer: DrawerLayer; fullscreenLayer: FullscreenLayer; dialog: Dialog; menu: Menu; snackbar: Snackbar;
  destination: Destination; navigation: Navigation; splash: Splash; app: App;
}
