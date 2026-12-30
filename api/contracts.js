// Backdrop Nav — SCHEMAS (single source, 18.0)
// Every drawn object has a schema: what it needs from whoever holds it, the thing itself (its entity), and its contract —
// the only part that crosses between core and a component. Written here as data, since the rules and core read it while
// running; api/gen-contracts.js writes the same as TypeScript into api/api.d.ts (section M2), where the paths are type-checked.
//
//   needs      what the holder's slot must give it: name → type ('?' at the end of the name: may be left out)
//   entity     config (written in app/app-config.json) · data (from the backend) · state (core keeps it) · statePolicy (how the state
//              behaves; written in app/app-config.json) · computed (core works it out, from what is written nowhere: name → type).
//              Only the parts it has.
//   contract   props: what the component is given, name → where it comes from (a path into needs or the entity). A written
//              value may be a rule (text, bind, derived, if): a path to one hands over its answer, and null where none is written
//              slots: holes other drawn objects go in → slot(what goes there, where it comes from, what it is given)
//              intents: what the component may ask core for ('action': the config's own action)
//
// A slot holds another drawn object, one with its own schema. A prop is a plain value about the object itself. Nothing
// crosses twice: not as a prop and a slot, not in a parent's prop and again in its child's. computed is only for what is
// written nowhere: neither config nor data.
//
// Whatever is pressed and drawn as a button is a button in a slot, and every one is written in the config of the object
// that has the slot. A shared one (SHARED_BUTTONS) may be left out there: it is then app-config.json's buttons one, which core puts
// in when it takes the config. In a button's binds, $here is where it sits: page · dataSource · param · params · placeholder.

// A base schema (base: true) is never drawn itself: nothing hires it and no node has it. It holds what the schemas that
// extend it share, and a slot that holds it takes any of them.
//
// slot(holds, from, gives?): one drawn object · slots(…): a list of them · maybe(slot): may be empty
// holds: a schema, a base schema, or a named union of schemas (UNIONS) · from: a path, or several that decide it together · gives: its need → my path
// A gives path may end in $key: the entry the held thing's config.key names. Of several paths, the first whose key it has is read
// maybe(slot, while): the slot holds nothing unless the thing at the path `while` is there (not false, null or missing)
const slot = (holds, from, gives = {}) => ({ holds, from: [].concat(from), gives });
const slots = (holds, from, gives) => ({ ...slot(holds, from, gives), list: true });
const maybe = (s, when) => ({ ...s, optional: true, ...(when ? { while: when } : {}) });
// computed parts that become props of the same name
// the spec of what the held control shows: its page param (bind), or its preference (pref)
const PARAM = ['needs.params.specs.$bind', 'needs.params.prefs.$pref'];
const computed = (...names) => Object.fromEntries(names.map(n => [n, 'computed.' + n]));

// The shared buttons: schema → the field (and slot) of its config → the app-config.json button it takes when left out
export const SHARED_BUTTONS = {
  frontHeader: { disclosure: 'disclosure' },
  find: { openFind: 'openFind', closeFind: 'closeFind' },
  paramControl: { openMore: 'openMore' },
  paramControlRow: { apply: 'applyParams', cancel: 'discardParams' },
  paramControlMore: { close: 'closeMore' },
  content: { retry: 'retry', more: 'more', move: 'move' },
};

export const UNIONS = {
  headerItem: ['button', 'logo', 'text', 'switch', 'find', 'paramControl'],
  bodyItem: ['button', 'text', 'detail', 'seek'],
};

// extends: another schema plus more. Its needs, entity, computed, props, slots and intents are added to the other's; it may
// narrow a type, never remove or change what the other means. Placements within the other also hold within it (core/compose.js)
export const SCHEMAS = {
  // ── items
  button: {
    entity: {
      config: 'ButtonConfig',
    },
    contract: {
      props: { label: 'config.label', text: 'config.text', checked: 'config.checked', state: 'config.state', announce: 'config.announce' },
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
    needs: { params: 'PageParams', 'findOpen?': 'boolean | null' },
    entity: {
      config: 'FindConfig',
      computed: { value: 'string' },
    },
    contract: {
      props: { open: 'needs.findOpen', placeholder: 'config.placeholder', ...computed('value') },
      slots: {
        openFind: slot('button', 'config.openFind'),
        closeFind: slot('button', 'config.closeFind'),
      },
      intents: ['setParams'],
    },
  },
  detail: {
    entity: {
      config: 'DetailConfig',
    },
    contract: {
      props: { heading: 'config.heading', title: 'config.title', subtitle: 'config.subtitle', image: 'config.image', meta: 'config.meta', progress: 'config.progress', badge: 'config.badge' },
      slots: {
        link: maybe(slot('button', 'config.link')),
      },
      intents: [],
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
    note: 'title: none when not given · progress: how far it has shrunk, 0 … 1 (0 when not given) · scroll: dragging its detail scrolls what is below it (the panel while revealed, else the content)',
    needs: { 'title?': 'string | null', 'progress?': 'number', params: 'PageParams', 'findOpen?': 'boolean | null' },
    entity: {
      config: 'HeaderConfig',
    },
    contract: {
      props: { title: 'needs.title', progress: 'needs.progress' },
      slots: {
        items: slots('headerItem', 'config.items', { params: 'needs.params', findOpen: 'needs.findOpen', param: PARAM }),
        detail: maybe(slot('detail', 'config.detail')),
      },
      intents: ['scroll'],
    },
  },

  // ── param controls: one control for one page param, in rows
  paramControl: {
    note: "value: the pending one if any, else applied · options: every choice, in config order (empty for plain text or a range) · param: what it controls, its bind's or its pref's spec · openMore: only where it has a More",
    needs: { param: 'ParamSpec' },
    entity: {
      config: 'ParamControlConfig',
      computed: { value: 'ParamValue', options: 'ParamControlOption[]', pending: 'boolean', summary: 'string' },
    },
    contract: {
      props: {
        ...computed('value', 'options', 'pending', 'summary'),
        description: 'needs.param.description', label: 'needs.param.label', placeholder: 'needs.param.placeholder', min: 'needs.param.min', max: 'needs.param.max', step: 'needs.param.step',
      },
      slots: { openMore: maybe(slot('button', 'config.openMore'), 'config.more') },
      intents: ['setParams', 'toggleParam', 'applyParams', 'discardParams', 'editParam', 'openOverlay'],
    },
  },
  paramControlRow: {
    note: "its controls whose when holds · label: its first control's param's, computed because core picks that control from those drawn (design decides whether the row draws it; none for a flag, whose switch says it) · apply / cancel: only while one of its controls holds a pending value (computed.pending; a text param applies on submit)",
    needs: { params: 'PageParams' },
    entity: {
      config: 'ParamControlRowConfig',
      computed: { label: 'string | null', pending: 'boolean' },
    },
    contract: {
      props: computed('label'),
      slots: {
        controls: slots('paramControl', 'config.controls', { param: PARAM }),
        apply: maybe(slot('button', 'config.apply'), 'computed.pending'),
        cancel: maybe(slot('button', 'config.cancel'), 'computed.pending'),
      },
    },
  },
  paramControlMore: {
    note: "the open More · title: its param's label, computed because its config names no param (state.openMore does) · rows: its own, or one row with a control for the same param",
    needs: { params: 'PageParams', openMore: 'ParamName[]' },
    entity: {
      config: 'ParamControlMoreConfig',
      computed: { title: 'string | null', rows: 'ParamControlRowConfig[]' },
    },
    contract: {
      props: computed('title'),
      slots: {
        close: slot('button', 'config.close'),
        rows: slots('paramControlRow', 'computed.rows', { params: 'needs.params' }),
      },
    },
  },

  // ── content
  item: {
    note: "opens: the kind of what it opens, null: nothing · action: open it (its data's opens), else the presentation's itemAction · entries: a shelf's, layout: how it lays them out · more: its own menu's button, in a list · actions: the buttons the list gives its rows · featured: shown large · title, subtitle, badge, dot: the item's own words, TextRefs worded · current: marked by its data, or its track is the player's current one, or it is the last one reached of those placed in the track (data.at) · ahead: placed later in it · label: all it says to a screen reader, null where the title does · description: what it is about · reason: why it is suggested",
    needs: { 'itemAction?': 'Actions | null', 'itemMore?': 'ButtonConfig | null', 'itemActions?': 'ButtonConfig[] | null', 'itemMove?': 'ButtonConfig | null' },
    entity: {
      data: 'ItemData',
      // placeholder: core makes the stand-ins of a loading list
      computed: { placeholder: 'boolean', current: 'boolean', ahead: 'boolean', title: 'string', subtitle: 'string | null', badge: 'BadgeView | null', dot: 'string | null', label: 'string | null', reason: 'string | null' },
    },
    contract: {
      props: { image: 'data.image', description: 'data.description', shape: 'data.shape', number: 'data.number', done: 'data.done', opens: 'data.opens.kind', progress: 'data.progress', dimmed: 'data.dimmed', layout: 'data.layout', featured: 'data.featured', past: 'data.past', note: 'data.note', ...computed('placeholder', 'current', 'ahead', 'title', 'subtitle', 'badge', 'dot', 'label', 'reason') },
      slots: {
        entries: maybe(slots('item', 'data.entries', { itemAction: 'needs.itemAction', itemMore: 'needs.itemMore', itemActions: 'needs.itemActions' })),
        actions: maybe(slots('button', 'needs.itemActions')),
        more: maybe(slot('button', 'needs.itemMore')),
        move: maybe(slot('button', 'needs.itemMove'), 'data.movable'),
      },
      intents: ['action'],
    },
  },
  contentState: {
    note: "what a list shows when it is empty, failed or offline, and the stale banner (offlineStale) · text: the list's own words; null: design's · retry: drawn only where loading again is offered (offersRetry) · action: what an empty list offers to do",
    needs: { retry: 'ButtonConfig', offersRetry: 'boolean', text: 'string | null', 'action?': 'ButtonConfig | null' },
    entity: {},
    contract: {
      props: { text: 'needs.text' },
      slots: { retry: maybe(slot('button', 'needs.retry'), 'needs.offersRetry'), action: maybe(slot('button', 'needs.action'), 'needs.action') },
    },
  },
  content: {
    note: 'items: the ones to draw, the loading stand-ins among them · groups: how many of them each group holds, in order, and whether its header has a button · groupActions: those buttons, in order · move: the button a movable row is moved by · state: an empty, failed or offline list (empty offers no retry) · banner: the stale one',
    needs: { params: 'PageParams' },
    entity: {
      config: 'ContentConfig',
      data: 'ContentData',
      computed: { groups: 'GroupCount[]', index: 'boolean', items: 'ItemData[]', 'itemAction?': 'Actions', 'itemMove?': 'ButtonConfig', 'groupActions?': 'ButtonConfig[]', state: 'ContentNotice | null', banner: 'ContentNotice | null' },
    },
    contract: {
      props: computed('groups', 'index'),
      slots: {
        items: slots('item', 'computed.items', { itemAction: 'computed.itemAction', itemMore: 'config.more', itemActions: 'config.rowActions', itemMove: 'computed.itemMove' }),
        groupActions: maybe(slots('button', 'computed.groupActions')),
        state: maybe(slot('contentState', 'computed.state', { retry: 'config.retry', offersRetry: 'computed.state.retry', text: 'config.empty', action: 'computed.state.action' })),
        banner: maybe(slot('contentState', 'computed.banner', { retry: 'config.retry', offersRetry: 'computed.banner.retry', text: 'config.empty' })),
      },
    },
  },

  // ── a page's two layers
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
        panelActions: slots('button', 'config.panelActions'),
        more: maybe(slot('paramControlMore', ['state.openMore', 'config.controls', 'config.panel'], { params: 'needs.params', openMore: 'state.openMore' })),
      },
      intents: ['toggleExpanded', 'scroll'],
    },
  },
  frontHeader: {
    note: "every front header has a disclosure button (app-config.json buttons.disclosure) · toggleExpanded: the row was pressed",
    needs: { params: 'PageParams', 'findOpen?': 'boolean | null' },
    entity: {
      config: 'FrontHeaderConfig',
    },
    contract: {
      props: { title: 'config.title' },
      slots: {
        disclosure: slot('button', 'config.disclosure'),
        items: slots('headerItem', 'config.items', { params: 'needs.params', findOpen: 'needs.findOpen', param: PARAM }),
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
      computed: { position: 'FrontPosition', top: 'number', findOpen: 'boolean' },
    },
    contract: {
      props: computed('position', 'top'),
      slots: {
        header: slot('frontHeader', 'config.header', { params: 'needs.params', findOpen: 'computed.findOpen' }),
        content: slot('content', 'config.content', { params: 'needs.params' }),
      },
      intents: ['scroll'],
    },
  },
  // ── an app-bar page's inner sheet
  pageSheet: {
    needs: { params: 'PageParams' },
    entity: {
      config: 'PageSheetConfig',
      state: 'PageSheetState',
      statePolicy: 'PageSheetStatePolicy',
      computed: { follows: 'boolean', follow: 'ButtonConfig | null' },   // of the presentation in use
    },
    contract: {
      props: { expanded: 'state.expanded', away: 'state.away', ...computed('follows') },
      slots: {
        paramControl: maybe(slot('paramControl', 'config.paramControl', { param: PARAM })),
        content: slot('content', 'config.content', { params: 'needs.params' }),
        follow: maybe(slot('button', 'computed.follow'), 'computed.follow'),
      },
      intents: ['toggleExpanded', 'setFollow'],
    },
  },
  // ── pages
  page: {
    base: true,
    entity: {
      config: 'PageConfig',
      state: 'PageState<PageConfig>',
      statePolicy: 'PageStatePolicy',
      computed: { params: 'PageParams' },
    },
    contract: {},
  },
  backdropPage: {
    extends: 'page',
    entity: {
      config: 'BackdropPageConfig',
      state: 'BackdropPageState',
      statePolicy: 'BackdropPageStatePolicy',
    },
    contract: {
      slots: {
        back: slot('backLayer', 'config.back', { title: 'config.title', params: 'computed.params' }),
        front: slot('frontLayer', 'config.front', { expanded: 'state.back.expanded', params: 'computed.params' }),
      },
    },
  },

  appBarPage: {
    extends: 'page',
    entity: {
      config: 'AppBarPageConfig',
      state: 'AppBarPageState',
      statePolicy: 'AppBarPageStatePolicy',
      computed: { headerProgress: 'number', findOpen: 'boolean' },
    },
    contract: {
      slots: {
        header: slot('header', 'config.header', { title: 'config.title', progress: 'computed.headerProgress', params: 'computed.params', findOpen: 'computed.findOpen' }),
        content: maybe(slot('content', 'config.content', { params: 'computed.params' })),
        body: slots('bodyItem', 'config.body'),
        controls: maybe(slots('paramControlRow', 'config.controls', { params: 'computed.params' })),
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
  layer: {
    base: true,
    entity: {
      config: 'LayerConfig',
      state: 'LayerState',
      statePolicy: 'LayerStatePolicy',
      computed: { label: 'string' },   // its name, in the current language
    },
    contract: {
      props: { open: 'state.open', label: 'computed.label' },
      slots: { page: slot('page', 'state.stack') },
    },
  },
  sheetLayer: {
    extends: 'layer',
    note: 'openLayer: the peek was tapped · peekPlace: where the peek sits (Layout.peekPlacement)',
    entity: {
      config: 'SheetLayerConfig',
      computed: { form: 'SheetForm', side: 'SideMode | null', peekPlace: 'Rect | null', params: 'PageParams' },   // params: its open page's
    },
    contract: {
      props: { form: 'computed.form', side: 'computed.side', peekPlace: 'computed.peekPlace' },
      slots: {
        peek: slot('header', 'config.peek', { params: 'computed.params' }),
      },
      intents: ['openLayer', 'closeLayer'],
    },
  },
  drawerLayer: {
    extends: 'layer',
    note: 'closeLayer: the scrim was tapped',
    entity: {
      config: 'DrawerLayerConfig',
    },
    contract: {
      intents: ['closeLayer'],
    },
  },
  fullscreenLayer: {
    extends: 'layer',
    entity: {
      config: 'FullscreenLayerConfig',
    },
    contract: {},
  },

  // ── app: core gives these what they need
  destination: {
    needs: { activeDeck: 'DeckId' },
    entity: {
      config: 'DeckConfig',
      computed: { selected: 'boolean' },
    },
    contract: {
      props: { deck: 'config.id', label: 'config.label', selected: 'computed.selected' },
      intents: ['switchDeck', 'reselectDeck'],
    },
  },
  navigation: {
    note: 'expanded: the rail shows its labels (the bar of a narrow screen has no such form) · labelsHidden: the bar shows its icons only (the rail has no such form) · visible: not covered by an open sheet · items: drawn where a form has room (the rail)',
    needs: { activeDeck: 'DeckId', decks: 'DeckConfig[]' },
    entity: {
      config: 'NavigationConfig',
      state: 'NavigationState',
      statePolicy: 'NavigationStatePolicy',
      computed: { visible: 'boolean' },
    },
    contract: {
      props: { expanded: 'state.expanded', labelsHidden: 'state.labelsHidden', ...computed('visible') },
      slots: {
        destinations: slots('destination', 'needs.decks', { activeDeck: 'needs.activeDeck' }),
        items: maybe(slots('button', 'config.items')),
      },
    },
  },
  splash: {
    entity: {
      config: 'SplashConfig',
    },
    contract: {},
  },
  overlay: {
    note: "items: a menu's · confirm / cancel: a dialog's buttons · action: a snackbar's · closeOverlay: the dialog's scrim was pressed, or a menu closed",
    entity: {
      config: 'AnyOverlayConfig',
      state: 'OverlayEntry',
    },
    contract: {
      props: { title: 'config.texts.title', body: 'config.texts.body', text: 'config.texts.text', sentBy: 'state.sentBy' },
      slots: {
        confirm: maybe(slot('button', 'config.confirm')),
        cancel: maybe(slot('button', 'config.cancel')),
        action: maybe(slot('button', 'config.action')),
        items: maybe(slots('button', 'config.items')),
      },
      intents: ['closeOverlay'],
    },
  },

  // ── the app itself: the tree's root
  app: {
    note: "deck: the current deck's page · under: the backdrop page under it, while that is an app-bar page · gate: the page of the gate that applies · splash: while starting",
    entity: {
      config: 'AppConfig',
      state: 'AppState',
      computed: { dir: 'Direction', covered: 'Covered' },   // dir: the current locale's
    },
    contract: {
      props: computed('dir', 'covered'),
      slots: {
        navigation: slot('navigation', 'config.navigation', { activeDeck: 'state.activeDeck', decks: 'config.decks' }),
        deck: slot('page', 'state.decks'),
        under: maybe(slot('backdropPage', 'state.decks')),
        layers: slots('layer', 'config.layers'),
        overlays: slots('overlay', 'state.overlays'),
        splash: maybe(slot('splash', 'config.launch')),
        gate: maybe(slot('page', 'config.session.gates')),
      },
    },
  },
};

// id is base, or extends it (directly or further up)
export const contractIs = (id, base) => { for (let c = id; c; c = (SCHEMAS[c] || {}).extends) if (c === base) return true; return false; };
// every drawn schema that extends a base: what a slot holding the base takes
Object.assign(UNIONS, Object.fromEntries(Object.keys(SCHEMAS).filter(b => SCHEMAS[b].base)
  .map(b => [b, Object.keys(SCHEMAS).filter(id => !SCHEMAS[id].base && contractIs(id, b))])));

// every drawn schema whole: what it extends is merged in, however far up, and the parts it has none of are empty
export const resolvedSchemas = (defs = SCHEMAS) => {
  const NONE = { needs: {}, entity: { computed: {} }, contract: { props: {}, slots: {}, intents: [] } };
  const whole = id => {
    const S = defs[id], B = S.extends ? whole(S.extends) : NONE, E = S.entity, C = S.contract;
    return {
      ...S, needs: { ...B.needs, ...S.needs }, entity: { ...B.entity, ...E, computed: { ...B.entity.computed, ...E.computed } },
      contract: { props: { ...B.contract.props, ...C.props }, slots: { ...B.contract.slots, ...C.slots }, intents: [...new Set([...B.contract.intents, ...(C.intents || [])])] },
    };
  };
  return Object.fromEntries(Object.keys(defs).filter(id => !defs[id].base).map(id => [id, whole(id)]));
};

// intent types → their TS names ('action' is the config's own Actions)
export const INTENT_TS = {
  action: 'Actions', setParams: 'SetParamsIntent', toggleExpanded: 'ToggleExpandedIntent', setFollow: 'SetFollowIntent', scroll: 'ScrollIntent',
  openLayer: 'OpenLayerIntent', closeLayer: 'CloseLayerIntent', closeOverlay: 'CloseOverlayIntent',
  switchDeck: 'SwitchDeckIntent', reselectDeck: 'ReselectDeckIntent', seek: 'Seek',
  editParam: 'EditParamIntent', toggleParam: 'ToggleParamIntent', applyParams: 'ApplyParamsIntent', discardParams: 'DiscardParamsIntent',
};
