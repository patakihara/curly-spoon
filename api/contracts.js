// Backdrop Nav — SCHEMAS (single source, 18.0)
// Every drawn object has a schema: what it needs from whoever holds it, the thing itself (its entity), and its contract —
// the only part that crosses between core and a component. Written here as data, since the rules and core read it while
// running; api/gen-contracts.js writes the same as TypeScript into api/api.d.ts (section M2), where the paths are type-checked.
//
//   needs      what the holder's slot must give it: name → type ('?' at the end of the name: may be left out)
//   entity     config (written in app/app.json) · data (from the backend) · state (core keeps it) · statePolicy (how the state
//              behaves; written in app/app.json) · computed (core works it out, from what is written nowhere: name → type).
//              Only the parts it has.
//   contract   props: what the component is given, name → where it comes from (a path into needs or the entity). A config
//              value may be a rule (text, bind, derived, if): a path to one (config.…) hands over its answer
//              slots: holes other drawn objects go in → slot(what goes there, where it comes from, what it is given)
//              intents: what the component may ask core for ('action': the config's own action)
//
// A slot holds another drawn object, one with its own schema. A prop is a plain value about the object itself. Nothing
// crosses twice: not as a prop and a slot, not in a parent's prop and again in its child's. computed is only for what is
// written nowhere: neither config nor data.

// slot(holds, from, gives?): one drawn object · slots(…): a list of them · maybe(slot): may be empty
// holds: a schema, or a named union of them (UNIONS) · from: a path, or several that decide it together · gives: its need → my path
const slot = (holds, from, gives = {}) => ({ holds, from: [].concat(from), gives });
const slots = (holds, from, gives) => ({ ...slot(holds, from, gives), list: true });
const maybe = s => ({ ...s, optional: true });
// computed parts that become props of the same name
const computed = (...names) => Object.fromEntries(names.map(n => [n, 'computed.' + n]));

export const UNIONS = {
  headerItem: ['button', 'logo', 'text', 'switch', 'find'],
  bodyItem: ['button', 'text', 'detail', 'seek'],
  page: ['backdropPage', 'appBarPage', 'playerPage'],
};

// extends: another schema plus more (its needs, entity and contract added to the other's); placements within the other also
// hold within it (core/compose.js)
export const SCHEMAS = {
  // ── items
  button: {
    entity: {
      config: 'ButtonConfig',
    },
    contract: {
      props: { label: 'config.label', checked: 'config.checked', state: 'config.state' },
      intents: ['action'],
    },
  },
  logo: {
    entity: {
      config: 'LogoConfig',
      computed: { playing: 'boolean' },   // the player's
    },
    contract: {
      props: { label: 'config.label', ...computed('playing') },
      intents: ['action'],
    },
  },
  text: {
    entity: {
      config: 'TextConfig',
    },
    contract: {
      props: { text: 'config.text' },
    },
  },
  switch: {
    note: 'steps its param to the next option',
    needs: { params: 'PageParams' },
    entity: {
      config: 'SwitchConfig',
      computed: { value: 'ParamValue', next: 'ParamValue', options: 'ParamOption[]' },
    },
    contract: {
      props: { label: 'config.label', ...computed('value', 'next', 'options') },
      intents: ['setParams'],
    },
  },
  find: {
    needs: { params: 'PageParams', 'findOpen?': 'boolean' },
    entity: {
      config: 'FindConfig',
      computed: { value: 'string', closeLabel: 'string' },   // closeLabel: text find.close
    },
    contract: {
      props: { open: 'needs.findOpen', placeholder: 'config.placeholder', ...computed('value', 'closeLabel') },
      intents: ['openFind', 'closeFind', 'setParams'],
    },
  },
  detail: {
    entity: {
      config: 'DetailConfig',
    },
    contract: {
      props: { title: 'config.title', subtitle: 'config.subtitle', image: 'config.image', meta: 'config.meta' },
    },
  },
  seek: {
    entity: {
      config: 'SeekConfig',
      computed: { positionMs: 'number', durationMs: 'number | null' },   // the player's
    },
    contract: {
      props: { label: 'config.label', ...computed('positionMs', 'durationMs') },
      intents: ['seek'],
    },
  },

  // ── headers: the back layer's, an app-bar page's, the peek's (composition tells them apart by what they sit in)
  header: {
    note: 'progress: how far it has shrunk, 0 … 1 · scroll: dragging its detail scrolls what is below it (the panel while revealed, else the content)',
    needs: { title: 'string | null', progress: 'number', params: 'PageParams', 'findOpen?': 'boolean' },
    entity: {
      config: 'HeaderConfig',
    },
    contract: {
      props: { title: 'needs.title', progress: 'needs.progress' },
      slots: {
        items: slots('headerItem', 'config.items', { params: 'needs.params', findOpen: 'needs.findOpen' }),
        detail: maybe(slot('detail', 'config.detail')),
      },
      intents: ['scroll'],
    },
  },

  // ── param controls: one control for one page param, in rows
  paramControl: {
    note: "value: the pending one if any, else applied · options: every choice, in config order (empty for plain text or a range) · label / placeholder / min / max / step: the param's · more: it offers More",
    needs: { params: 'PageParams' },
    entity: {
      config: 'ParamControlConfig',
      computed: { value: 'ParamValue', options: 'ParamControlOption[]', pending: 'boolean', label: 'string | null', placeholder: 'string | null', min: 'number | null', max: 'number | null', step: 'number | null', more: 'boolean' },
    },
    contract: {
      props: computed('value', 'options', 'pending', 'label', 'placeholder', 'min', 'max', 'step', 'more'),
      intents: ['setParams', 'toggleParam', 'applyParams', 'discardParams', 'openMore'],
    },
  },
  paramControlRow: {
    note: "its controls whose when holds · label: its first control's (design decides whether the row draws it)",
    needs: { params: 'PageParams' },
    entity: {
      config: 'ParamControlRowConfig',
      computed: { label: 'string | null' },
    },
    contract: {
      props: computed('label'),
      slots: {
        controls: slots('paramControl', 'config.controls', { params: 'needs.params' }),
      },
    },
  },
  paramControlMore: {
    note: "the open More · title: its param's label · rows: its own, or one row with a control for the same param",
    needs: { params: 'PageParams', openMore: 'ParamName[]' },
    entity: {
      config: 'ParamControlMoreConfig',
      computed: { title: 'string | null', rows: 'ParamControlRowConfig[]' },
    },
    contract: {
      props: computed('title'),
      slots: {
        paramControls: slots('paramControlRow', 'computed.rows', { params: 'needs.params' }),
      },
      intents: ['closeMore'],
    },
  },

  // ── content
  item: {
    note: "opens: the kind of what it opens, null: nothing · action: open it (its data's opens), else the presentation's itemAction · entries: a shelf's",
    needs: { 'itemAction?': 'Actions' },
    entity: {
      data: 'ItemData',
      computed: { placeholder: 'boolean' },   // core makes the stand-ins of a loading list
    },
    contract: {
      props: { title: 'data.title', subtitle: 'data.subtitle', image: 'data.image', shape: 'data.shape', current: 'data.current', opens: 'data.opens.kind', ...computed('placeholder') },
      slots: {
        entries: maybe(slots('item', 'data.entries', { itemAction: 'needs.itemAction' })),
      },
      intents: ['action'],
    },
  },
  contentState: {
    note: "empty · error · offline · offlineStale (the banner) · text: the list's own words; null: design's",
    needs: { state: 'ContentViewState', retry: 'boolean', text: 'string | null' },
    entity: {},
    contract: {
      props: { state: 'needs.state', retry: 'needs.retry', text: 'needs.text' },
      intents: ['retry'],
    },
  },
  content: {
    note: 'items: the ones to draw, the loading stand-ins among them · stateRetry: an empty list offers none · bannerState: offlineStale',
    needs: { params: 'PageParams' },
    entity: {
      config: 'ContentConfig',
      data: 'ContentData',
      computed: { view: 'ContentView', presentation: 'PresentationKey', groups: 'ItemGroup[]', index: 'boolean', items: 'ItemData[]', 'itemAction?': 'Actions', stateRetry: 'boolean', bannerState: 'ContentViewState' },
    },
    contract: {
      props: { ...computed('view', 'presentation', 'groups', 'index'), placeholders: 'computed.view.placeholders' },
      slots: {
        items: slots('item', 'computed.items', { itemAction: 'computed.itemAction' }),
        state: maybe(slot('contentState', 'computed.view', { state: 'computed.view.state', retry: 'computed.stateRetry', text: 'config.empty' })),
        banner: maybe(slot('contentState', 'computed.view', { state: 'computed.bannerState', retry: 'computed.view.retry', text: 'config.empty' })),
      },
    },
  },

  // ── backdrop page
  backLayer: {
    note: "scroll: its panel scrolled · more: the newest open More",
    needs: { title: 'string', params: 'PageParams' },
    entity: {
      config: 'BackLayerConfig',
      state: 'BackLayerState',
      statePolicy: 'BackLayerStatePolicy',
      computed: { regions: 'BackLayerRegionView[]', headerProgress: 'number' },
    },
    contract: {
      props: { expanded: 'state.expanded', headerHidden: 'state.headerHidden', regions: 'computed.regions' },
      slots: {
        header: slot('header', 'config.header', { title: 'needs.title', progress: 'computed.headerProgress', params: 'needs.params' }),
        actions: slots('button', 'config.actions'),
        controls: slots('paramControlRow', 'config.controls', { params: 'needs.params' }),
        panel: slots('paramControlRow', 'config.panel', { params: 'needs.params' }),
        more: maybe(slot('paramControlMore', ['state.openMore', 'config.controls', 'config.panel'], { params: 'needs.params', openMore: 'state.openMore' })),
      },
      intents: ['toggleExpanded', 'scroll'],
    },
  },
  frontHeader: {
    note: "the built-in disclosure: expanded, and its label (texts backLayer.reveal / backLayer.conceal)",
    needs: { expanded: 'boolean', params: 'PageParams', 'findOpen?': 'boolean' },
    entity: {
      config: 'FrontHeaderConfig',
      computed: { disclosureLabel: 'string' },
    },
    contract: {
      props: { title: 'config.title', expanded: 'needs.expanded', disclosureLabel: 'computed.disclosureLabel' },
      slots: {
        items: slots('headerItem', 'config.items', { params: 'needs.params', findOpen: 'needs.findOpen' }),
      },
      intents: ['toggleExpanded'],
    },
  },
  frontLayer: {
    needs: { expanded: 'boolean', params: 'PageParams' },   // expanded: the back layer's
    entity: {
      config: 'FrontLayerConfig',
      state: 'FrontLayerState',
      statePolicy: 'FrontLayerStatePolicy',
      computed: { position: 'FrontPosition', top: 'number', contentOffset: 'number', findOpen: 'boolean' },
    },
    contract: {
      props: computed('position', 'top', 'contentOffset'),
      slots: {
        header: slot('frontHeader', 'config.header', { expanded: 'needs.expanded', params: 'needs.params', findOpen: 'computed.findOpen' }),
        content: slot('content', 'config.content', { params: 'needs.params' }),
      },
      intents: ['scroll'],
    },
  },
  backdropPage: {
    entity: {
      config: 'BackdropPageConfig',
      state: 'BackdropPageState',
      statePolicy: 'BackdropPageStatePolicy',
      computed: { params: 'PageParams' },
    },
    contract: {
      slots: {
        back: slot('backLayer', 'config.back', { title: 'config.title', params: 'computed.params' }),
        front: slot('frontLayer', 'config.front', { expanded: 'state.back.expanded', params: 'computed.params' }),
      },
    },
  },

  // ── app-bar page
  pageSheet: {
    needs: { params: 'PageParams' },
    entity: {
      config: 'PageSheetConfig',
      state: 'PageSheetState',
      statePolicy: 'PageSheetStatePolicy',
    },
    contract: {
      props: { expanded: 'state.expanded' },
      slots: {
        paramControl: maybe(slot('paramControl', 'config.paramControl', { params: 'needs.params' })),
        content: slot('content', 'config.content', { params: 'needs.params' }),
      },
      intents: ['toggleExpanded'],
    },
  },
  appBarPage: {
    entity: {
      config: 'AppBarPageConfig',
      state: 'AppBarPageState',
      statePolicy: 'AppBarPageStatePolicy',
      computed: { params: 'PageParams', headerProgress: 'number', contentOffset: 'number', findOpen: 'boolean' },
    },
    contract: {
      props: computed('contentOffset'),
      slots: {
        header: slot('header', 'config.header', { title: 'config.title', progress: 'computed.headerProgress', params: 'computed.params', findOpen: 'computed.findOpen' }),
        content: maybe(slot('content', 'config.content', { params: 'computed.params' })),
        body: slots('bodyItem', 'config.body'),
      },
      intents: ['scroll'],
    },
  },
  playerPage: {
    extends: 'appBarPage',
    note: 'an app-bar page with an inner sheet (Now playing: Up next / Lyrics / Related)',
    entity: {
      config: 'PlayerPageConfig',
      state: 'PlayerPageState',
      statePolicy: 'PlayerPageStatePolicy',
    },
    contract: {
      slots: {
        sheet: slot('pageSheet', 'config.sheet', { params: 'computed.params' }),
      },
    },
  },

  // ── layers: each draws the newest page of its stack
  sheetLayer: {
    note: 'openLayer: the peek was tapped · peek: where it sits (Layout.peekPlacement)',
    entity: {
      config: 'SheetLayerConfig',
      state: 'LayerState',
      statePolicy: 'LayerStatePolicy',
      computed: { form: 'SheetForm', side: 'SideMode | null', peek: 'Rect | null', peekTitle: 'null', peekProgress: 'number', params: 'PageParams' },   // params: its open page's
    },
    contract: {
      props: { open: 'state.open', form: 'computed.form', side: 'computed.side', peek: 'computed.peek' },
      slots: {
        peek: slot('header', ['config.compact.peek', 'config.wide.peek'], { title: 'computed.peekTitle', progress: 'computed.peekProgress', params: 'computed.params' }),
        page: slot('page', 'state.stack'),
      },
      intents: ['openLayer', 'closeLayer'],
    },
  },
  drawerLayer: {
    note: 'closeLayer: the scrim was tapped',
    entity: {
      config: 'DrawerLayerConfig',
      state: 'LayerState',
      statePolicy: 'LayerStatePolicy',
      computed: { form: 'DrawerForm' },
    },
    contract: {
      props: { open: 'state.open', form: 'computed.form' },
      slots: { page: slot('page', 'state.stack') },
      intents: ['closeLayer'],
    },
  },
  fullscreenLayer: {
    entity: {
      config: 'FullscreenLayerConfig',
      state: 'LayerState',
      statePolicy: 'LayerStatePolicy',
    },
    contract: {
      props: { open: 'state.open' },
      slots: { page: slot('page', 'state.stack') },
    },
  },

  // ── app: core gives these what they need
  destination: {
    needs: { activeDeck: 'DeckId' },
    entity: {
      config: 'DeckConfig',
      computed: { label: 'string', selected: 'boolean' },
    },
    contract: {
      props: { deck: 'config.id', label: 'computed.label', selected: 'computed.selected' },
      intents: ['switchDeck', 'reselectDeck'],
    },
  },
  navigation: {
    note: 'expanded: a rail-form drawer is open · visible: not covered by an open sheet · items: drawn where a form has room (the rail)',
    needs: { activeDeck: 'DeckId', decks: 'DeckConfig[]' },
    entity: {
      config: 'NavigationConfig',
      computed: { expanded: 'boolean', visible: 'boolean' },
    },
    contract: {
      props: { selected: 'needs.activeDeck', expanded: 'computed.expanded', visible: 'computed.visible' },
      slots: {
        destinations: slots('destination', 'needs.decks', { activeDeck: 'needs.activeDeck' }),
        items: maybe(slots('button', 'config.items')),
      },
    },
  },
  splash: {
    entity: {
      config: 'LaunchConfig',
      computed: { label: 'string' },
    },
    contract: {
      props: computed('label'),
    },
  },
  overlay: {
    note: "items: a menu's",
    entity: {
      config: 'OverlaySpec',
      state: 'OverlayEntry',
    },
    contract: {
      props: { title: 'config.texts.title', body: 'config.texts.body', confirm: 'config.texts.confirm', cancel: 'config.texts.cancel', text: 'config.texts.text', action: 'config.texts.action', sentBy: 'state.sentBy' },
      slots: { items: maybe(slots('button', 'config.items')) },
      intents: ['closeOverlay'],
    },
  },
};

// every schema whole: the parts it leaves out are empty, and what it extends is merged in
export const resolvedSchemas = (defs = SCHEMAS) => {
  const whole = S => ({
    ...S, needs: S.needs || {}, entity: { ...S.entity, computed: (S.entity || {}).computed || {} },
    contract: { props: S.contract.props || {}, slots: S.contract.slots || {}, intents: S.contract.intents || [] },
  });
  return Object.fromEntries(Object.entries(defs).map(([id, S]) => {
    const W = whole(S); if (!S.extends) return [id, W];
    const B = whole(defs[S.extends]);
    return [id, {
      ...W, needs: { ...B.needs, ...W.needs }, entity: { ...B.entity, ...W.entity, computed: { ...B.entity.computed, ...W.entity.computed } },
      contract: { props: { ...B.contract.props, ...W.contract.props }, slots: { ...B.contract.slots, ...W.contract.slots }, intents: [...B.contract.intents, ...W.contract.intents] },
    }];
  }));
};
// id is base, or extends it (directly or further up)
export const contractIs = (id, base) => { for (let c = id; c; c = (SCHEMAS[c] || {}).extends) if (c === base) return true; return false; };

// intent types → their TS names ('action' is the config's own Actions)
export const INTENT_TS = {
  action: 'Actions', setParams: 'SetParamsIntent', toggleExpanded: 'ToggleExpandedIntent', scroll: 'ScrollIntent',
  retry: 'RetryIntent', openLayer: 'OpenLayerIntent', closeLayer: 'CloseLayerIntent', closeOverlay: 'CloseOverlayIntent',
  switchDeck: 'SwitchDeckIntent', reselectDeck: 'ReselectDeckIntent', seek: 'Seek', openFind: 'OpenFindIntent', closeFind: 'CloseFindIntent',
  toggleParam: 'ToggleParamIntent', applyParams: 'ApplyParamsIntent', discardParams: 'DiscardParamsIntent', openMore: 'OpenMoreIntent', closeMore: 'CloseMoreIntent',
};
