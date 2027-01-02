// Every thing, in the shape it has today: config, data, state, statePolicy, computed, contract. Only the parts it has.
// What is new: `needs` and what a slot `gives` are gone, `slots` are `children`, and a button that is always there is no child:
// its component draws it and sends the intent.
import type * as A from './today';
import type { From, Child, Sends } from './check';

// ── what a list of things may hold, and what a page must have ──
/** Anything with a name can be put in a list of things. */
export interface Named { config: { kind: string; name: A.ItemName; when?: A.Condition }; contract: {} }

// ── items ──
export interface Button {
  config: A.ButtonConfig;
  contract: {
    props: { label: From<'config.label'>; text: From<'config.text'>; checked: From<'config.checked'>; state: From<'config.state'>; announce: From<'config.announce'> };
    intents: Sends<'action'>;
  };
}
export interface Logo {
  config: A.LogoConfig;
  computed: { playing: boolean };
  contract: { props: { label: From<'config.label'>; playing: From<'computed.playing'> }; intents: Sends<'action'> };
}
export interface Text {
  config: A.TextConfig;
  contract: { props: { text: From<'config.text'> } };
}
export interface Switch {
  config: A.SwitchConfig;
  computed: { value: A.ParamValue; next: A.ParamValue; options: A.ParamOption[] };
  contract: {
    props: { label: From<'config.label'>; value: From<'computed.value'>; next: From<'computed.next'>; options: From<'computed.options'> };
    intents: Sends<'setParams'>;
  };
}
export interface Find {
  config: Omit<A.FindConfig, 'openFind' | 'closeFind'>;
  computed: { open: boolean; value: string };
  contract: {
    props: { open: From<'computed.open'>; value: From<'computed.value'>; placeholder: From<'config.placeholder'> };
    intents: Sends<'openFind' | 'closeFind' | 'setParams'>;
  };
}
export interface Detail {
  config: A.DetailItemConfig['detail'];
  contract: {
    props: { heading: From<'config.heading'>; title: From<'config.title'>; subtitle: From<'config.subtitle'>; image: From<'config.image'>; meta: From<'config.meta'>; progress: From<'config.progress'>; badge: From<'config.badge'> };
    children: { link?: Child<Button, 'config.link'> };
  };
}
export interface DetailItem {   // a detail in a list of things: a name for it
  config: A.DetailItemConfig;
  contract: { children: { detail: Child<Detail, 'config.detail'> } };
}
export interface Seek {
  config: A.SeekConfig;
  computed: { positionMs: number; durationMs: number | null };
  contract: {
    props: { label: From<'config.label'>; positionMs: From<'computed.positionMs'>; durationMs: From<'computed.durationMs'> };
    intents: Sends<'seek'>;
  };
}

// ── headers ──
export interface Header {
  config: A.HeaderConfig;
  computed: { progress: number };          // how far it has shrunk, 0 … 1
  contract: {
    props: { progress: From<'computed.progress'> };
    children: { items: Child<Named, 'config.items'>[]; detail?: Child<Detail, 'config.detail'> };
    intents: Sends<'scroll'>;
  };
}
export interface FrontHeader {
  config: Omit<A.FrontHeaderConfig, 'disclosure'>;
  contract: {
    props: { title: From<'config.title'>; expanded: From<'backdropPage.state.back.expanded'> };
    children: { items: Child<Named, 'config.items'>[] };
    intents: Sends<'toggleExpanded'>;
  };
}

// ── controls ──
type Each<C, K extends string> = C extends unknown ? Omit<C, K> : never;
type ControlShared = Each<A.ParamControlConfig, 'openMore' | 'more'> & { more?: ParamControlMore['config'] };
/** One choice of a control: a chip, a tab, a row of a list. */
export interface Option {
  computed: A.ParamControlOption;
  contract: { props: { value: From<'computed.value'>; label: From<'computed.label'>; selected: From<'computed.selected'> }; intents: Sends<'setParams' | 'toggleParam'> };
}
export interface ParamControl {
  config: ControlShared;
  // param: what it controls, its bind's or its pref's spec
  computed: { param: A.ParamSpec; value: A.ParamValue; options: A.ParamControlOption[]; pending: boolean; summary: string; more: boolean };
  contract: {
    props: {
      type: From<'computed.param.type'>; axis: From<'computed.param.axis'>;
      value: From<'computed.value'>; pending: From<'computed.pending'>; summary: From<'computed.summary'>; more: From<'computed.more'>;
      label: From<'computed.param.label'>; description: From<'computed.param.description'>; placeholder: From<'computed.param.placeholder'>;
      min: From<'computed.param.min'>; max: From<'computed.param.max'>; step: From<'computed.param.step'>;
    };
    children: { options?: Child<Option, 'computed.options'>[] };
    intents: Sends<'setParams' | 'toggleParam' | 'applyParams' | 'discardParams' | 'editParam' | 'openOverlay' | 'openMore'>;
  };
}
export interface ParamControlItem {   // a control in a list of things: a name for it
  config: A.ParamItemConfig;
  computed: ParamControl['computed'];
  contract: ParamControl['contract'];
}
export interface ParamControlRow {
  config: { controls: ControlShared[]; when?: A.Condition };
  computed: { label: string | null; pending: boolean };
  contract: {
    props: { label: From<'computed.label'>; pending: From<'computed.pending'> };
    children: { controls: Child<ParamControl, 'config.controls'>[] };
    intents: Sends<'applyParams' | 'discardParams'>;
  };
}
export interface ParamControlMore {
  config: { rows?: ParamControlRow['config'][] };
  computed: { title: string | null; rows: ParamControlRow['config'][] };
  contract: {
    props: { title: From<'computed.title'> };
    children: { rows: Child<ParamControlRow, 'computed.rows'>[] };
    intents: Sends<'closeMore'>;
  };
}

// ── content ──
export interface Item {
  data: A.ItemData;
  computed: {
    placeholder: boolean; current: boolean; ahead: boolean; movable: boolean;
    title: string; subtitle: string | null; badge: A.BadgeView | null; dot: string | null; label: string | null; reason: string | null;
  };
  contract: {
    props: {
      image: From<'data.image'>; description: From<'data.description'>; shape: From<'data.shape'>; number: From<'data.number'>; done: From<'data.done'>;
      opens: From<'data.opens.kind'>; progress: From<'data.progress'>; dimmed: From<'data.dimmed'>; layout: From<'data.layout'>; featured: From<'data.featured'>; past: From<'data.past'>; note: From<'data.note'>;
      placeholder: From<'computed.placeholder'>; current: From<'computed.current'>; ahead: From<'computed.ahead'>; movable: From<'computed.movable'>;
      title: From<'computed.title'>; subtitle: From<'computed.subtitle'>; badge: From<'computed.badge'>; dot: From<'computed.dot'>; label: From<'computed.label'>; reason: From<'computed.reason'>;
    };
    children: { entries?: Child<Item, 'data.entries'>[]; actions?: Child<Button, 'content.config.rowActions'>[]; more?: Child<Button, 'content.config.more'> };
    intents: Sends<'action' | 'move'>;
  };
}
export interface ContentState {
  computed: { state: A.ContentViewState; retry: boolean };
  contract: {
    props: { state: From<'computed.state'>; retry: From<'computed.retry'>; text: From<'content.config.empty'> };
    children: { action?: Child<Button, 'content.config.emptyAction'> };
    intents: Sends<'retry'>;
  };
}
/** Items under one heading, each group with its own. A list that isn't grouped has one, without a name. */
export interface Group {
  computed: { name: string; items: A.ItemData[]; action: A.ButtonConfig | null };
  contract: { props: { name: From<'computed.name'> }; children: { items: Child<Item, 'computed.items'>[]; action?: Child<Button, 'computed.action'> } };
}
export interface Content {
  config: Omit<A.ContentConfig, 'retry' | 'move'>;
  data: A.ContentData;
  computed: {
    presentation: A.PresentationKey; groups: Group['computed'][]; index: boolean; letters: string[];   // letters: the groups' names, for the index
   
    state: ContentState['computed'] | null; banner: ContentState['computed'] | null;
  };
  contract: {
    props: { presentation: From<'computed.presentation'>; status: From<'data.status'>; index: From<'computed.index'>; letters: From<'computed.letters'> };
    children: { groups: Child<Group, 'computed.groups'>[]; state?: Child<ContentState, 'computed.state'>; banner?: Child<ContentState, 'computed.banner'> };
  };
}

// ── pages ──
/** What a page must have. Anything that has it can be opened, put in a deck or in a layer. */
export interface Page {
  config: A.PageConfig;
  state: A.PageState<A.PageConfig>;
  statePolicy: A.PageStatePolicy;
  contract: { props: { title: From<'config.title'> } };
}
type Region = Omit<A.BackLayerRegionView, 'region'>;
export interface BackLayer {
  config: { header: Header['config']; actions?: A.ButtonConfig[]; controls?: ParamControlRow['config'][]; panel?: ParamControlRow['config'][]; panelActions?: A.ButtonConfig[] };
  state: A.BackLayerState;
  statePolicy: A.BackLayerStatePolicy;
  computed: { regions: { header: Region; actions: Region; controls: Region; panel: Region }; more: ParamControlMore['config'] | null };   // more: the newest open one's
  contract: {
    props: { expanded: From<'state.expanded'>; headerHidden: From<'state.headerHidden'>; regions: From<'computed.regions'> };
    children: {
      header: Child<Header, 'config.header'>; actions?: Child<Button, 'config.actions'>[]; controls?: Child<ParamControlRow, 'config.controls'>[];
      panel?: Child<ParamControlRow, 'config.panel'>[]; panelActions?: Child<Button, 'config.panelActions'>[]; more?: Child<ParamControlMore, 'computed.more'>;
    };
    intents: Sends<'toggleExpanded' | 'scroll'>;
  };
}
export interface FrontLayer {
  config: { header: FrontHeader['config']; content: Content['config']; collapse: A.FrontLayerConfig['collapse'] };
  state: A.FrontLayerState;
  statePolicy: A.FrontLayerStatePolicy;
  computed: { position: A.FrontPosition; top: number };
  contract: {
    props: { position: From<'computed.position'>; top: From<'computed.top'> };
    children: { header: Child<FrontHeader, 'config.header'>; content: Child<Content, 'config.content'> };
    intents: Sends<'scroll'>;
  };
}
export interface BackdropPage extends Page {
  config: Omit<A.BackdropPageConfig, 'back' | 'front'> & { back: BackLayer['config']; front: FrontLayer['config'] };
  state: A.BackdropPageState;
  statePolicy: A.BackdropPageStatePolicy;
  contract: Page['contract'] & { children: { back: Child<BackLayer, 'config.back'>; front: Child<FrontLayer, 'config.front'> } };
}
interface AppBarChildren { header: Child<Header, 'config.header'>; content?: Child<Content, 'config.content'>; body?: Child<Named, 'config.body'>[]; controls?: Child<ParamControlRow, 'config.controls'>[] }
type AppBarPageConfig<C> = Omit<C, 'content' | 'controls'> & { content?: Content['config']; controls?: ParamControlRow['config'][] };
export interface AppBarPage extends Page {
  config: AppBarPageConfig<A.AppBarPageConfig>;
  state: A.AppBarPageState;
  statePolicy: A.AppBarPageStatePolicy;
  contract: Page['contract'] & { children: AppBarChildren; intents: Sends<'scroll'> };
}
export interface PageSheet {
  config: { paramControl?: ControlShared; content: Content['config'] };
  state: A.PageSheetState;
  statePolicy: A.PageSheetStatePolicy;
  computed: { follows: boolean; follow: A.ButtonConfig | null };
  contract: {
    props: { expanded: From<'state.expanded'>; away: From<'state.away'>; follows: From<'computed.follows'> };
    children: { paramControl?: Child<ParamControl, 'config.paramControl'>; content: Child<Content, 'config.content'>; follow?: Child<Button, 'computed.follow'> };
    intents: Sends<'toggleExpanded' | 'setFollow'>;
  };
}
export interface PlayerPage extends Page {
  config: Omit<AppBarPageConfig<A.PlayerPageConfig>, 'sheet'> & { sheet: PageSheet['config'] };
  state: A.PlayerPageState;
  statePolicy: A.PlayerPageStatePolicy;
  contract: Page['contract'] & { children: AppBarChildren & { sheet: Child<PageSheet, 'config.sheet'> }; intents: Sends<'scroll'> };
}

// ── layers ──
/** What a layer must have. */
export interface Layer {
  config: A.LayerConfig;
  state: A.LayerState;
  statePolicy: A.LayerStatePolicy;
  computed: { page: A.AnyPageState };      // the newest of its stack
  contract: { props: { open: From<'state.open'>; label: From<'config.name'> }; children: { page: Child<Page, 'computed.page'> } };
}
/** What a sheet shows while it is closed: the little player. What its config says of its detail, and its buttons. */
export interface Peek {
  config: A.PeekConfig;
  contract: {
    props: { title: From<'config.header.detail.title'>; subtitle: From<'config.header.detail.subtitle'>; image: From<'config.header.detail.image'> };
    children: { items: Child<Named, 'config.header.items'>[] };
    intents: Sends<'openLayer'>;
  };
}
export interface SheetLayer extends Layer {
  config: A.SheetLayerConfig;
  computed: { page: A.AnyPageState; form: A.SheetForm; side: A.SideMode | null; peekPlace: A.Rect | null };
  contract: {
    props: Layer['contract']['props'] & { form: From<'computed.form'>; side: From<'computed.side'>; peekPlace: From<'computed.peekPlace'> };
    children: Layer['contract']['children'] & { peek: Child<Header, 'config.peek.header'> };
    intents: Sends<'openLayer' | 'closeLayer'>;
  };
}
export interface DrawerLayer extends Layer { config: A.DrawerLayerConfig; contract: Layer['contract'] & { intents: Sends<'closeLayer'> } }
export interface FullscreenLayer extends Layer { config: A.FullscreenLayerConfig }

// ── what opens over everything ──
/** What an overlay must have. */
export interface Overlay {
  config: A.OverlayConfig;
  state: A.OverlayEntry;
  contract: { props: { sentBy: From<'state.sentBy'> }; intents: Sends<'closeOverlay'> };
}
export interface Dialog extends Overlay {
  config: A.OverlayConfig & { kind: 'dialog'; texts: A.DialogTexts; confirm: { label: A.PropValue<string>; action: A.Actions } };   // closing it is always there
  contract: { props: Overlay['contract']['props'] & { title: From<'config.texts.title'>; body: From<'config.texts.body'>; confirm: From<'config.confirm.label'> }; intents: Sends<'confirm' | 'closeOverlay'> };
}
export interface Menu extends Overlay {
  config: A.MenuConfig;
  contract: Overlay['contract'] & { children: { items: Child<Button, 'config.items'>[] } };
}
export interface Snackbar extends Overlay {
  config: A.SnackbarConfig;
  contract: { props: Overlay['contract']['props'] & { text: From<'config.texts.text'> }; children: { action?: Child<Button, 'config.action'> }; intents: Sends<'closeOverlay'> };
}

// ── around the app ──
export interface Destination {
  config: A.DeckConfig;
  computed: { selected: boolean };
  contract: { props: { deck: From<'config.id'>; label: From<'config.label'>; selected: From<'computed.selected'> }; intents: Sends<'switchDeck' | 'reselectDeck'> };
}
export interface Navigation {
  config: A.NavigationConfig;
  state: A.NavigationState;
  statePolicy: A.NavigationStatePolicy;
  computed: { visible: boolean };
  contract: {
    props: { expanded: From<'state.expanded'>; labelsHidden: From<'state.labelsHidden'>; visible: From<'computed.visible'> };
    children: { destinations: Child<Destination, 'app.config.decks'>[]; items?: Child<Button, 'config.items'>[] };
  };
}
export interface Splash { config: A.SplashConfig; contract: {} }
export interface App {
  config: A.AppConfig;
  state: A.AppState;
  // deck: the page on top of the current deck · under: the backdrop page under it · gate: the page of the gate that applies
  computed: { dir: A.Direction; covered: A.Covered; deck: A.AnyPageState; under: A.BackdropPageState | null; gate: A.AnyPageState | null };
  contract: {
    props: { dir: From<'computed.dir'>; covered: From<'computed.covered'> };
    children: {
      navigation: Child<Navigation, 'config.navigation'>; deck: Child<Page, 'computed.deck'>; under?: Child<BackdropPage, 'computed.under'>; layers: Child<Layer, 'config.layers'>[];
      overlays: Child<Overlay, 'state.overlays'>[]; splash?: Child<Splash, 'config.launch'>; gate?: Child<Page, 'computed.gate'>;
    };
  };
}

/** Every thing, by name. A path may start at any of them that is around the thing. */
export interface Things {
  button: Button; logo: Logo; text: Text; switch: Switch; find: Find; detail: Detail; detailItem: DetailItem; seek: Seek; option: Option; group: Group; peek: Peek; header: Header; frontHeader: FrontHeader;
  paramControl: ParamControl; paramControlItem: ParamControlItem; paramControlRow: ParamControlRow; paramControlMore: ParamControlMore;
  item: Item; contentState: ContentState; content: Content; backLayer: BackLayer; frontLayer: FrontLayer; backdropPage: BackdropPage; appBarPage: AppBarPage; pageSheet: PageSheet; playerPage: PlayerPage;
  sheetLayer: SheetLayer; drawerLayer: DrawerLayer; fullscreenLayer: FullscreenLayer; dialog: Dialog; menu: Menu; snackbar: Snackbar;
  destination: Destination; navigation: Navigation; splash: Splash; app: App;
}
/** What several things share. A path may start here too. */
export interface Shared { named: Named; page: Page; layer: Layer; overlay: Overlay }
