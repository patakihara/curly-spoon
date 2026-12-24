// Backdrop Nav — CONTRACTS (single source, 18.0)
// What each drawn config object offers whatever draws it, as data: its config type, its values (current, computed by core from
// State, queries and Layout), the intents it may send ('action': the item's own config action) and its children (config fields
// holding other drawn objects). Only config types listed here are drawn; every other config type is engine-only.
// Used by: the rules (composition checks), core (values / children), api/gen-contracts.js (the TS block in api/api.d.ts, section M2).

// a child: one contract, or a named union of contracts (UNIONS); list: an array; optional: may be absent
const one = (contract, optional = false) => ({ contract, ...(optional ? { optional } : {}) });
const list = (contract, optional = false) => ({ contract, list: true, ...(optional ? { optional } : {}) });
// extends: a contract that is another plus more (its values, intents and children added to the other's); placements
// within the other also hold within it (core/compose.js)

export const UNIONS = {
  headerItem: ['button', 'logo', 'text', 'switch', 'find'],
  bodyItem: ['button', 'text', 'detail', 'seek'],
  page: ['backdropPage', 'appBarPage', 'playerPage'],
};

export const CONTRACTS = {
  // items
  button: { config: 'ButtonItem', values: { label: 'string', checked: 'boolean | null', state: 'string | null', interaction: 'InteractionView' }, intents: ['action'] },
  logo: { config: 'LogoItem', values: { label: 'string', playing: 'boolean' }, intents: ['action'] },
  text: { config: 'TextItem', values: { text: 'string' }, intents: [] },
  switch: { config: 'SwitchItem', values: { label: 'string', value: 'ParamValue | null', next: 'ParamValue | null', options: 'ParamOption[]' }, intents: ['setParams'], note: 'steps its param to the next option' },
  find: { config: 'FindItem', values: { open: 'boolean', value: 'string', placeholder: 'string', closeLabel: 'string' }, intents: ['openFind', 'closeFind', 'setParams'], note: 'closeLabel: text find.close' },
  detail: { config: 'DetailConfig | DetailItem', values: { title: 'string', subtitle: 'string | null', image: 'string | null', meta: 'string | null' }, intents: [] },
  seek: { config: 'SeekItem', values: { label: 'string', positionMs: 'number', durationMs: 'number | null' }, intents: ['seek'] },
  // headers: the back layer's, an app-bar page's, the peek's (composition tells them apart by the contract they sit in)
  header: { config: 'HeaderConfig', values: { title: 'string | null', progress: 'number' }, intents: ['scroll'], children: { items: list('headerItem'), detail: one('detail', true) }, note: 'progress: collapse 0 … 1 (Layout.barView) · scroll: dragging its detail scrolls the surface below it (the panel while revealed, else the content)' },
  // param controls: one control for one page param, in rows
  paramControl: { config: 'ParamControlConfig', values: { value: 'ParamValue | null', options: 'ParamControlOption[]', pending: 'boolean', label: 'string | null', placeholder: 'string | null', min: 'number | null', max: 'number | null', more: 'boolean' }, intents: ['setParams', 'toggleParam', 'applyParams', 'discardParams', 'openMore'], note: "value: the pending one if any, else applied · options: every choice, in config order (empty for plain text or a range) · label / placeholder: the param's, resolved · min / max: a number param's · more: it offers More (config more)" },
  paramControlRow: { config: 'ParamControlRowConfig', values: { label: 'string | null' }, intents: [], children: { controls: list('paramControl') }, note: "its controls whose when holds · label: its first control's (design decides whether the row draws it)" },
  paramControlMore: { config: 'ParamControlMoreConfig', values: { title: 'string | null' }, intents: ['closeMore'], children: { paramControls: list('paramControlRow') }, note: "the open More: title: its param's label · paramControls: its rows (default: one row, a control for the same param)" },
  // content
  item: { config: 'PresentationConfig', values: { title: 'string', subtitle: 'string | null', image: 'string | null', shape: 'ItemShape', current: 'boolean', navigable: 'boolean', placeholder: 'boolean' }, intents: ['action'], children: { entries: list('item', true) }, note: "action: open it (ItemData.opens), else the presentation's itemAction · entries: a shelf's (absent on other items)" },
  contentState: { config: 'ContentConfig', values: { state: 'ContentViewState', retry: 'boolean' }, intents: ['retry'], note: 'empty · error · offline · offlineStale (the banner) · its words are design texts of the free component' },
  content: { config: 'ContentConfig', values: { view: 'ContentView', presentation: 'PresentationKey', groups: 'ItemGroup[]', index: 'boolean', placeholders: 'number' }, intents: [], children: { items: list('item'), state: one('contentState', true), banner: one('contentState', true) } },
  // backdrop page
  backLayer: { config: 'BackLayerConfig', values: { expanded: 'boolean', headerHidden: 'boolean', regions: 'BackLayerRegionView[]' }, intents: ['toggleExpanded', 'scroll'], children: { header: one('header'), actions: list('button'), controls: list('paramControlRow'), panel: list('paramControlRow'), more: one('paramControlMore', true) }, note: 'toggle only while toggleOnTap · scroll: its panel scrolled (always the panel surface) · more: the newest open More (BackLayerState.more)' },
  frontHeader: { config: 'FrontHeaderConfig', values: { title: 'string', expanded: 'boolean', disclosureLabel: 'string' }, intents: ['toggleExpanded'], children: { items: list('headerItem') }, note: 'the built-in disclosure: the back layer\'s expanded + its label (texts backLayer.reveal / backLayer.conceal)' },
  frontLayer: { config: 'FrontLayerConfig', values: { position: 'FrontPosition', top: 'number', contentOffset: 'number' }, intents: ['scroll'], children: { header: one('frontHeader'), content: one('content') }, note: 'top: Layout.frontLayer · contentOffset: Layout.contentOffset' },
  backdropPage: { config: 'BackdropPageConfig', values: {}, intents: [], children: { back: one('backLayer'), front: one('frontLayer') } },
  // app-bar page
  pageSheet: { config: 'PageSheetConfig', values: { expanded: 'boolean' }, intents: ['toggleExpanded'], children: { paramControl: one('paramControl', true), content: one('content') } },
  appBarPage: { config: 'AppBarPageConfig', values: { contentOffset: 'number' }, intents: ['scroll'], children: { header: one('header'), content: one('content', true), body: list('bodyItem') } },
  playerPage: { extends: 'appBarPage', config: 'PlayerPageConfig', values: {}, intents: [], children: { sheet: one('pageSheet') }, note: 'an app-bar page with an inner sheet (Now playing: Up next / Lyrics / Related)' },
  // layers: each draws its open page; stacks and state policies are engine-only
  sheetLayer: { config: 'LayerConfig', values: { open: 'boolean', form: 'SheetForm', side: 'SideMode | null', peek: 'Rect | null' }, intents: ['openLayer', 'closeLayer'], children: { peek: one('header'), page: one('page') }, note: 'open: the peek was tapped · peek: Layout.peekPlacement' },
  drawerLayer: { config: 'LayerConfig', values: { open: 'boolean', form: 'DrawerForm' }, intents: ['closeLayer'], children: { page: one('page') }, note: 'close: the scrim was tapped' },
  fullscreenLayer: { config: 'LayerConfig', values: { open: 'boolean' }, intents: [], children: { page: one('page') } },
  // app
  destination: { config: 'DeckConfig', values: { deck: 'DeckId', label: 'string', selected: 'boolean' }, intents: ['switchDeck', 'reselectDeck'] },
  navigation: { config: 'NavigationConfig', values: { selected: 'DeckId', expanded: 'boolean' }, intents: [], children: { destinations: list('destination'), items: list('button', true) }, note: 'selected: the active deck · expanded: a rail-form drawer is open · items: drawn where a form has room (the rail)' },
  splash: { config: 'LaunchConfig', values: { label: 'string' }, intents: [] },
  overlay: { config: 'OverlaySpec', values: { title: 'string | null', body: 'string | null', confirm: 'string | null', cancel: 'string | null', text: 'string | null', action: 'string | null', openedAt: 'Rect | null' }, intents: ['closeOverlay'], children: { items: list('button', true) }, note: 'items: a menu\'s' },
};

// id is base, or extends it (directly or further up)
// every contract with what it extends merged in (values, intents, children): what a hire of it may use
export const resolvedContracts = (defs = CONTRACTS) => Object.fromEntries(Object.entries(defs).map(([id, C]) => {
  const B = C.extends ? defs[C.extends] : null; if (!B) return [id, C];
  return [id, { ...C, values: { ...B.values, ...C.values }, intents: [...B.intents, ...C.intents], children: { ...(B.children || {}), ...(C.children || {}) } }];
}));
export const contractIs = (id, base) => { for (let c = id; c; c = (CONTRACTS[c] || {}).extends) if (c === base) return true; return false; };

// intent types → their TS names ('action' is the item's own Actions)
export const INTENT_TS = {
  action: 'Actions', setParams: 'SetParamsIntent', toggleExpanded: 'ToggleExpandedIntent', scroll: 'ScrollIntent',
  retry: 'RetryIntent', openLayer: 'OpenLayerIntent', closeLayer: 'CloseLayerIntent', closeOverlay: 'CloseOverlayIntent',
  switchDeck: 'SwitchDeckIntent', reselectDeck: 'ReselectDeckIntent', seek: 'Seek', openFind: 'OpenFindIntent', closeFind: 'CloseFindIntent',
  toggleParam: 'ToggleParamIntent', applyParams: 'ApplyParamsIntent', discardParams: 'DiscardParamsIntent', openMore: 'OpenMoreIntent', closeMore: 'CloseMoreIntent',
};
