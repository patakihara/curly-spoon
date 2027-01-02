// What a person would still write: each thing, and nothing of its contract. Types are api.d.ts's own names.
//   config, data, state, computed   the thing (computed: which one is shown, or a value written nowhere)
//   needs    what it shows of what is around it · offers   what the things inside it may find (a path in itself)
//   reads    a state field that is kept elsewhere, and that this thing is there to change
export const ENTITIES = {
  button: { config: 'ButtonConfig' },
  logo: { config: 'LogoConfig', computed: { playing: 'boolean' } },
  text: { config: 'TextConfig' },
  switch: { config: 'SwitchConfig', computed: { value: 'ParamValue', next: 'ParamValue', options: 'ParamOption[]' }, reads: ['page.params'] },
  find: { config: 'FindConfig', computed: { open: 'boolean', value: 'string' }, reads: ['page.params'] },
  detail: { config: 'DetailConfig' },
  seek: { config: 'SeekConfig', computed: { positionMs: 'number', durationMs: 'number | null' }, reads: ['player.positionMs'] },
  header: { config: 'HeaderConfig', needs: { title: 'string | null', progress: 'number' }, reads: ['frontLayer.scroll', 'appBarPage.scroll', 'backLayer.scroll'] },
  paramControl: { config: 'ParamControlConfig', spec: 'ParamSpec', computed: { value: 'ParamValue', options: 'ParamControlOption[]', pending: 'boolean', summary: 'string' }, reads: ['page.params', 'page.pending', 'app.overlays'] },
  paramControlRow: { config: 'ParamControlRowConfig', computed: { label: 'string | null' } },
  paramControlMore: { config: 'ParamControlMoreConfig', computed: { title: 'string | null', rows: 'ParamControlRowConfig[]' } },
  item: { data: 'ItemData', needs: { action: 'Actions | null', more: 'ButtonConfig | null', actions: 'ButtonConfig[] | null', move: 'ButtonConfig | null' },
    computed: { placeholder: 'boolean', current: 'boolean', ahead: 'boolean', title: 'string', subtitle: 'string | null', badge: 'BadgeView | null', dot: 'string | null', label: 'string | null', reason: 'string | null', opens: 'string | null' } },
  contentState: { data: 'ContentNotice' },
  content: { config: 'ContentConfig', data: 'ContentData', computed: { groups: 'GroupCount[]', index: 'boolean', items: 'ItemData[]', groupActions: 'ButtonConfig[] | null', state: 'ContentNotice | null', banner: 'ContentNotice | null', itemAction: 'Actions', itemMove: 'ButtonConfig' },
    offers: { action: 'computed.itemAction', more: 'config.more', actions: 'config.rowActions', move: 'computed.itemMove' } },
  backLayer: { config: 'BackLayerConfig', state: 'BackLayerState', computed: { regions: 'BackLayerRegionView[]', headerProgress: 'number', more: 'ParamControlMoreConfig | null' }, offers: { progress: 'computed.headerProgress' } },
  frontHeader: { config: 'FrontHeaderConfig', reads: ['backLayer.expanded'] },
  frontLayer: { config: 'FrontLayerConfig', state: 'FrontLayerState', computed: { position: 'FrontPosition', top: 'number' } },
  pageSheet: { config: 'PageSheetConfig', state: 'PageSheetState', computed: { follows: 'boolean', follow: 'ButtonConfig | null' } },
  page: { base: true, config: 'PageConfig', state: 'PageState', offers: { title: 'config.title' } },
  backdropPage: { extends: 'page', config: 'BackdropPageConfig', state: 'BackdropPageState' },
  appBarPage: { extends: 'page', config: 'AppBarPageConfig', state: 'AppBarPageState', computed: { headerProgress: 'number' }, offers: { progress: 'computed.headerProgress' } },
  playerPage: { extends: 'appBarPage', config: 'PlayerPageConfig', state: 'PlayerPageState' },
  layer: { base: true, config: 'LayerConfig', state: 'LayerState', computed: { label: 'string', page: 'AnyPageConfig' } },
  sheetLayer: { extends: 'layer', config: 'SheetLayerConfig', computed: { form: 'SheetForm', side: 'SideMode | null', peekPlace: 'Rect | null' } },
  drawerLayer: { extends: 'layer', config: 'DrawerLayerConfig' },
  fullscreenLayer: { extends: 'layer', config: 'FullscreenLayerConfig' },
  destination: { config: 'DeckConfig', computed: { selected: 'boolean' }, reads: ['app.activeDeck', 'deck.stack'] },
  navigation: { config: 'NavigationConfig', state: 'NavigationState', computed: { visible: 'boolean' }, needs: { decks: 'DeckConfig[]' } },
  splash: { config: 'SplashConfig' },
  overlay: { config: 'AnyOverlayConfig', state: 'OverlayEntry', reads: ['app.overlays'] },
  app: { config: 'AppConfig', state: 'AppState', computed: { dir: 'Direction', covered: 'Covered', deck: 'AnyPageConfig', under: 'BackdropPageConfig | null', splash: 'SplashConfig | null', gate: 'AnyPageConfig | null' }, offers: { decks: 'config.decks' } },
};
// R1's marks: types whose values are core's own wherever they stand, and single fields that are
export const OWN_TYPES = ['ItemName', 'ParamName', 'PrefName', 'PageId', 'LayerId', 'ItemId', 'SourceRef', 'Condition', 'SessionPredicate', 'StatePath', 'PageTemplateId', 'LinkTarget', 'ItemLink', 'Source', 'ContentParam', 'PresentationConfig', 'FindState', 'LayerPages', 'FrontCollapse', 'BottomSheetForm', 'HistoryMode', 'HistoryByLayout', 'OverlayHistory', 'Params', 'PageStatePolicy', 'StatePolicy'];
export const OWN_FIELDS = ['ButtonConfig.id', 'ParamControlShared.more', 'ParamControlShared.action', 'ContentConfig.emptyAction', 'ContentConfig.retry', 'ContentConfig.move', 'FrontLayerConfig.collapse', 'LayerConfig.history', 'LayerState.stack', 'ContentConfig.empty', 'ContentData.status', 'ContentData.total', 'ContentData.stale', 'ContentData.error', 'PageState.config', 'PageState.opener', 'PageState.params', 'PageState.pending', 'PlayerPageState.config', 'BackdropPageConfig.params',
  'LayerConfig.name', 'OverlayConfig.id', 'OverlayConfig.blocking', 'MenuConfig.item', 'SnackbarConfig.timeoutMs', 'OverlayEntry.spec', 'SplashConfig.minMs', 'DeckConfig.page', 'BackLayerState.scroll', 'FrontLayerState.scroll', 'AppBarPageState.scroll', 'ItemData.at', 'ItemData.movable',
  'ParamSpec.type', 'ParamSpec.apply', 'ParamSpec.axis', 'ParamSpec.motion', 'ParamSpec.range', 'ParamSpec.url', 'ParamSpec.history', 'ParamSpec.data', 'ParamSpec.filter', 'ContentNotice.state'];
// the app is the root: what it has is for core, but for these
export const APP_SHOWS = ['navigation', 'layers', 'overlays'];
