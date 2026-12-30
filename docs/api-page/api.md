# Backdrop Nav: the API

Every thing on screen has a schema. It says what the thing is made of, and the one part of it that a component gets to see: its contract. Core fills the contracts, components draw them, and neither knows anything else about the other.

## The files

Five folders, each with one job.

### `api/` The rules

What can exist and what shape it has. No app in it, no colours, no code that runs the app.

- `contracts.js`: every schema
- `api.d.ts`: the same in TypeScript, with every other type
- `invariants.js`: checks any app must pass

### `app/` This app

Which pages there are, what is on them, and which component draws each thing.

- `app.json`: the app-config: pages, items, the buttons that are the same everywhere, state policies, data types, data handshakes
- `hires/`: one folder per hire: a component, and the contract it fills
- `composition.json`: which hire goes where
- `texts/`: every word, per language

### `core/` The engine

Reads the app-config, keeps the state, answers intents, fills the contracts. It never draws.

- `navigation.js`: the state, and what changes it
- `contracts.js`: fills every contract
- `layout.js`: works out sizes and places
- `player.js`: the queue, speed and sleep timer

### `design/` The look and the motion

The components, as data. It knows nothing of this app.

- `tokens.json`: colours, sizes, times
- `components/`: one folder per component
- `choreography.json`: which change plays which animation

### `platforms/` What makes it run somewhere

Only the web so far.

- `web/`: draws the components in a browser, and plays the animations
- `web.json`: which components the web has

## How they connect

Core sits in the middle. The app-config and the backend tell it what there is, and the contract is where it meets the components.

Drawing: The app-config and the backend feed core; core and a component meet at the contract; design gives the component its look.

- app-config
- app/app.json
- the backend
- songs, albums, options
- pages, state policies
- a data handshake
- core
- keeps the state, answers intents
- props and slots
- intents
- the contract
- the only thing that crosses
- a hire connects them
- a component
- Its look and motion come from design/.
- The web draws it, from platforms/web/.

A **hire** is the app's choice of component for a contract. It says which prop of the component takes which prop of the contract, where the names differ. That is how one contract, such as the button's, can be drawn as an icon in one place and a menu row in another. A hire has no look of its own: every size and colour is in the component.

## The shape of a thing

All 29 objects have this shape. A thing only has the parts it uses. Things that share parts extend one schema: each then writes only what it adds or narrows.

Drawing: A schema holds needs, an entity and a contract.

- schema
- needs
- what whoever holds it must give it
- entity
- the thing itself
- config
- you write it, in the app-config
- data
- it comes from the backend
- state
- core keeps it while the app runs
- statePolicy
- how the state behaves; yours too
- computed
- core works it out
- contract
- what crosses to the component
- props
- what it is given
- slots
- holes other objects go in
- intents
- what it may ask core for

Every prop and slot in a contract says where it comes from, as a path into the same schema: `From<'state.expanded'>`. A path that doesn't exist is an error when the types are checked. So is a slot that forgets something its object needs.

A slot's button is a field of the same name in the config, such as `disclosure` or `retry`. One that is the same everywhere may be left out there: core then puts in app.json's one from `buttons` when it reads the config, so the slot always has its button. Where a button is offered only sometimes, its slot says while what.

What a slot passes on may depend on what is in it. A path ending in `$bind` reads the entry that the held thing's own `bind` names: a control bound to `genre` is handed `needs.params.specs.genre`. Where a slot offers two such paths, the one whose key the held thing has is read.

A value in the app-config may be a rule, such as one label while playing and another while paused. A path to it, such as `From<'config.label'>` or `From<'needs.param.label'>`, hands the component the rule's answer. **computed** is only for what is written nowhere.

## How something changes

A component can't change anything. It sends an **intent**, and core decides.

Drawing: A tap becomes an intent, core changes the state, reactions follow, the change starts an animation and the component gets new props.

- you tap the back layer
- an intent
- { type: 'toggleExpanded' }
- sentBy: this back layer
- core looks at the state policy
- state.expanded
- false → true
- new props
- the component is told
- expanded: true
- the animation
- choreography's rule
- for backLayer.expanded
- The component never changes the state itself.
- It asks, and is told what came of it.

What a state field does is written in its **state policy**, in the app-config: a default, and a list of **reactions**. Each one says `on` what, `set` to what.

```ts
expanded: {
  default: false,
  reactions: [
    // an intent: you tapped it
    { on: { type: 'toggleExpanded' }, set: 'toggle' },
    // something happened: you picked another tab
    { on: { type: 'paramChange', name: 'tab' }, set: true },
    // something happened: you went to another deck
    { on: { type: 'deckSwitch' }, set: 'default' }
  ]
}
```

### Which intents change which state

- `app.activeDeck`: `switchDeck`
- `app.overlays`: `closeOverlay`
- `appBarPage.scroll`: `scroll`
- `backLayer.expanded`: `toggleExpanded`
- `backLayer.scroll`: `scroll`
- `deck.stack`: `reselectDeck`
- `frontLayer.scroll`: `scroll`
- `layer.open`: `openLayer`, `closeLayer`
- `page.params`: `setParams`, `toggleParam`, `applyParams`, `editParam`
- `page.pending`: `setParams`, `toggleParam`, `applyParams`, `discardParams`
- `pageSheet.away`: `setFollow`
- `pageSheet.expanded`: `toggleExpanded`
- `player.positionMs`: `seek`

### What a button can do

A button's `action` is one of these, or a list of them that runs in order.

```ts
// change something in the app: open a page, switch tabs, show a menu
interface NavAction {
  nav: Intent
}

// ask the player: play, skip, add to the queue
interface PlayerAction {
  player: PlayerIntent
}

// ask the phone or browser: copy a link
interface ShellAction {
  shell: ShellActionId
  done?: Actions        // run when the shell has done it
  failed?: Actions      // run when it could not (copyLink: the browser refuses the clipboard)
}

// ask the backend: request an album, reorder a playlist
interface DataAction {
  data: string                        // what the data source is asked to do (DataSource.send)
  params?: Record<string, PropValue>
  done?: Actions                      // run when it has been done; shown lists are read again
  failed?: Actions                    // run when it could not be
}
```

The last one is how the app asks the backend for something. This is “Remove” on a failed request: it asks, and then shows a message with Undo.

```ts
{
  data: 'removeRequest',
  params: { id: { bind: '$item.id' } },
  done: [
    // a message: "Request removed", with Undo
    { nav: { type: 'openOverlay', overlay: { … } } }
  ],
  failed: [
    // a message: "That did not work"
    { nav: { type: 'openOverlay', overlay: { … } } }
  ]
}
```

## The objects

### The backdrop page

The page the whole app is named after: a back layer you can reveal, and a front layer that slides over it.

#### What every page shares

A title and params in its config, a state that keeps the params, and a state policy.

Shared by backdrop page, app-bar page and player page.

The schema they extend:

```ts
// ── page: a base, never drawn itself
// extended by backdropPage, appBarPage
export interface PageComputed {
  params: PageParams;
}
export interface PageEntity {
  config: PageConfig;
  state: PageState<PageConfig>;
  statePolicy: PageStatePolicy;
  computed: PageComputed;
}
export interface PageContract {}
export interface PageSchema {
  entity: PageEntity;
  contract: PageContract;
}
```

#### Back layer

The coloured layer behind the page. Concealed, it shows its header and a row or two. Revealed, it also shows its panel, such as the genre filter in Library.

Sits in backdrop page.

What it can ask for:

- `toggleExpanded`: asks core to change `backLayer.expanded`
- `scroll`: asks core to change `backLayer.scroll`

The schema:

```ts
// ── backLayer
// scroll: its panel scrolled
// more: the newest open More
export interface BackLayerNeeds {
  title: string;
  params: PageParams;
}
export interface BackLayerComputed {
  regions: BackLayerRegionView[];
  headerProgress: number;
}
export interface BackLayerEntity {
  config: BackLayerConfig;
  state: BackLayerState;
  statePolicy: BackLayerStatePolicy;
  computed: BackLayerComputed;
}
export interface BackLayerProps {
  expanded: From<'state.expanded'>;
  headerHidden: From<'state.headerHidden'>;
  regions: From<'computed.regions'>;
}
export interface BackLayerSlots {
  header: Slot<HeaderGiven, 'config.header', {
    title: 'needs.title';
    progress: 'computed.headerProgress';
    params: 'needs.params';
  }>;
  actions: Slot<ButtonGiven[], 'config.actions'>;
  controls: Slot<ParamControlRowGiven[], 'config.controls', { params: 'needs.params' }>;
  panel: Slot<ParamControlRowGiven[], 'config.panel', { params: 'needs.params' }>;
  panelActions: Slot<ButtonGiven[], 'config.panelActions'>;
  more: Slot<ParamControlMoreGiven | null, 'state.openMore' | 'config.controls' | 'config.panel', {
    params: 'needs.params';
    openMore: 'state.openMore';
  }>;
}
export interface BackLayerIntents {
  toggleExpanded: ToggleExpandedIntent;
  scroll: ScrollIntent;
}
export interface BackLayerContract {
  props: BackLayerProps;
  slots: BackLayerSlots;
  intents: BackLayerIntents;
}
export interface BackLayerSchema {
  needs: BackLayerNeeds;
  entity: BackLayerEntity;
  contract: BackLayerContract;
}
export interface BackLayerGiven extends GivenOf<BackLayerSchema> {}
```

The types in it:

```ts
interface BackLayerConfig {
  header: HeaderConfig
  actions?: ButtonConfig[]
  controls?: ParamControlRowConfig[]  // param-control rows shown concealed and revealed, top to bottom
  panel?: ParamControlRowConfig[]     // param-control rows shown only revealed, top to bottom; they scroll when taller than the room
  panelActions?: ButtonConfig[]       // buttons under the panel's rows
}
```

```ts
interface BackLayerState {
  expanded: boolean
  headerHidden: boolean
  openMore: ParamName[]  // whose More is open, newest last (the panel shows the newest)
  scroll: number         // the panel's collapse-first scroll (0 … the header's distance collapses it, then the panel scrolls)
}
```

```ts
interface BackLayerStatePolicy {
  expanded: StatePolicy<boolean>      // tapping it toggles it only when a reaction to toggleExpanded says so
  headerHidden: StatePolicy<boolean>  // hides on scroll only when reactions to scrollDown / scrollUp say so
  openMore: StatePolicy<ParamName[]>
  scroll: StatePolicy<number>
}
```

In app.json: Library's back layer, with its state policy:

```ts
back: {
  header: {
    items: [
      {
        kind: 'button',
        name: 'menu',
        label: { text: 'drawer.open' },
        action: {
          nav: { type: 'openLayer', layer: 'menu' }
        },
        when: {
          all: [
            { env: 'layout', equals: 'compact' },
            {
              path: 'back.expanded',
              equals: false
            }
          ]
        }
      },
      {
        kind: 'button',
        name: 'search',
        label: { text: 'deck.search' },
        action: {
          nav: {
            type: 'switchDeck',
            deck: 'search',
            focus: 'q'
          }
        },
        when: {
          path: 'back.expanded',
          equals: false
        }
      },
      {
        kind: 'text',
        name: 'tab',
        text: {
          derived: 'summary',
          of: 'params.tab'
        },
        when: { path: 'back.expanded', equals: true }
      },
      {
        kind: 'button',
        name: 'account',
        label: {
          if: { path: 'back.expanded', equals: true },
          then: { text: 'action.close' },
          else: { text: 'account.open' }
        },
        action: {
          if: { path: 'back.expanded', equals: true },
          then: { nav: { type: 'toggleExpanded' } },
          else: {
            nav: { type: 'openLayer', layer: 'account' }
          }
        },
        state: {
          if: { path: 'back.expanded', equals: true },
          then: 'close',
          else: 'account'
        }
      }
    ]
  },
  controls: [
    {
      controls: [
        { bind: 'tab' }
      ],
      when: {
        path: 'back.expanded',
        equals: false
      }
    }
  ],
  panel: [
    {
      controls: [
        { bind: 'kind' }
      ],
      when: {
        not: {
          path: 'params.tab',
          equals: 'requests'
        }
      }
    },
    {
      controls: [
        { bind: 'from' }
      ],
      when: {
        path: 'params.tab',
        equals: 'requests'
      }
    },
    {
      controls: [
        { bind: 'view' }
      ],
      when: {
        not: {
          path: 'params.tab',
          equals: 'requests'
        }
      }
    },
    {
      controls: [
        { bind: 'sort' }
      ],
      when: {
        not: {
          path: 'params.tab',
          equals: 'requests'
        }
      }
    },
    {
      controls: [
        { bind: 'genre', more: {} }
      ],
      when: {
        all: [
          {
            not: {
              path: 'params.tab',
              equals: 'requests'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'playlists'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'series'
            }
          }
        ]
      }
    },
    {
      controls: [
        { bind: 'year' }
      ],
      when: {
        all: [
          {
            not: {
              path: 'params.tab',
              equals: 'requests'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'playlists'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'series'
            }
          }
        ]
      }
    },
    {
      controls: [
        { bind: 'years' }
      ],
      when: {
        all: [
          {
            path: 'params.year',
            equals: 'range'
          },
          {
            not: {
              path: 'params.tab',
              equals: 'podcasts'
            }
          },
          {
            not: {
              path: 'params.tab',
              equals: 'requests'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'playlists'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'series'
            }
          }
        ]
      }
    },
    {
      controls: [
        { bind: 'published' }
      ],
      when: {
        all: [
          {
            path: 'params.year',
            equals: 'range'
          },
          {
            path: 'params.tab',
            equals: 'podcasts'
          },
          {
            not: {
              path: 'params.tab',
              equals: 'requests'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'playlists'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'series'
            }
          }
        ]
      }
    },
    {
      controls: [
        { bind: 'downloaded' }
      ],
      when: {
        not: {
          path: 'params.tab',
          equals: 'requests'
        }
      }
    }
  ],
  panelActions: [
    {
      kind: 'button',
      name: 'clearFilters',
      label: { text: 'filters.clear' },
      action: {
        nav: {
          type: 'resetParams',
          names: ['genre', 'year', 'years', 'published', 'downloaded'],
          page: { bind: '$here.page' }
        }
      },
      when: {
        any: [
          {
            derived: 'changed',
            of: 'params.genre',
            equals: true
          },
          {
            derived: 'changed',
            of: 'params.year',
            equals: true
          },
          {
            derived: 'changed',
            of: 'params.downloaded',
            equals: true
          }
        ]
      }
    }
  ]
},

statePolicy: {
  back: {
    expanded: {
      default: false,
      reactions: [
        {
          on: { type: 'deckSwitch' },
          set: 'default'
        },
        {
          on: { type: 'reselect' },
          set: 'default'
        },
        {
          on: { type: 'paramReselect', name: 'tab' },
          set: 'toggle'
        },
        {
          on: { type: 'toggleExpanded' },
          set: 'toggle'
        }
      ],
      scope: null
    },
    headerHidden: {
      default: false,
      reactions: [
        {
          on: { type: 'return' },
          set: 'default'
        },
        {
          on: { type: 'paramChange' },
          set: 'default'
        }
      ],
      scope: null
    },
    openMore: {
      default: [],
      reactions: [
        {
          on: { type: 'conceal' },
          set: 'default'
        }
      ],
      scope: null
    },
    scroll: {
      default: 0,
      reactions: [
        {
          on: { type: 'conceal' },
          set: 'default'
        },
        {
          on: { type: 'scroll', surface: 'panel' },
          set: { use: 'top' }
        }
      ],
      scope: null
    }
  }
}
```

#### Front layer

The white sheet with the page's content. It slides down to reveal the back layer.

Sits in backdrop page.

What it can ask for:

- `scroll`: asks core to change `frontLayer.scroll`

The schema:

```ts
// ── frontLayer
export interface FrontLayerNeeds {
  expanded: boolean;
  params: PageParams;
}
export interface FrontLayerComputed {
  position: FrontPosition;
  top: number;
  findOpen: boolean;
}
export interface FrontLayerEntity {
  config: FrontLayerConfig;
  state: FrontLayerState;
  statePolicy: FrontLayerStatePolicy;
  computed: FrontLayerComputed;
}
export interface FrontLayerProps {
  position: From<'computed.position'>;
  top: From<'computed.top'>;
}
export interface FrontLayerSlots {
  header: Slot<FrontHeaderGiven, 'config.header', {
    params: 'needs.params';
    findOpen: 'computed.findOpen';
  }>;
  content: Slot<ContentGiven, 'config.content', { params: 'needs.params' }>;
}
export interface FrontLayerIntents {
  scroll: ScrollIntent;
}
export interface FrontLayerContract {
  props: FrontLayerProps;
  slots: FrontLayerSlots;
  intents: FrontLayerIntents;
}
export interface FrontLayerSchema {
  needs: FrontLayerNeeds;
  entity: FrontLayerEntity;
  contract: FrontLayerContract;
}
export interface FrontLayerGiven extends GivenOf<FrontLayerSchema> {}
```

The types in it:

```ts
interface FrontLayerConfig {
  header: FrontHeaderConfig
  collapse: PropValue<FrontCollapse>
  content: ContentConfig
}
```

```ts
interface FrontLayerState {
  scroll: Scoped<number>
  find?: FindState
}
```

```ts
interface FrontLayerStatePolicy {
  scroll: StatePolicy<number>
  find?: FindStatePolicy
}
```

#### Front header

The strip at the top of the front layer: a title, a few items, and the arrow that reveals or conceals.

Sits in front layer.

What it can ask for:

- `toggleExpanded`: asks core to change `backLayer.expanded` or `pageSheet.expanded`

The schema:

```ts
// ── frontHeader
// every front header has a disclosure button (app.json buttons.disclosure)
// toggleExpanded: the row was pressed
export interface FrontHeaderNeeds {
  params: PageParams;
  findOpen?: boolean | null;
}
export interface FrontHeaderEntity {
  config: Filled<FrontHeaderConfig, 'disclosure'>;
}
export interface FrontHeaderProps {
  title: From<'config.title'>;
}
export interface FrontHeaderSlots {
  disclosure: Slot<ButtonGiven, 'config.disclosure'>;
  items: Slot<HeaderItemGiven[], 'config.items', {
    params: 'needs.params';
    findOpen: 'needs.findOpen';
    param: 'needs.params.specs.$bind' | 'needs.params.prefs.$pref';
  }>;
}
export interface FrontHeaderIntents {
  toggleExpanded: ToggleExpandedIntent;
}
export interface FrontHeaderContract {
  props: FrontHeaderProps;
  slots: FrontHeaderSlots;
  intents: FrontHeaderIntents;
}
export interface FrontHeaderSchema {
  needs: FrontHeaderNeeds;
  entity: FrontHeaderEntity;
  contract: FrontHeaderContract;
}
export interface FrontHeaderGiven extends GivenOf<FrontHeaderSchema> {}
```

The types in it:

```ts
interface FrontHeaderConfig {
  title: PropValue<string>
  items: HeaderItemConfig[]
  disclosure?: ButtonConfig  // left out = app.json buttons.disclosure
}
```

In app.json: Library's front header:

```ts
{
  title: {
    text: 'library.header',
    args: {
      tab: { bind: 'params.tab' },
      kind: { bind: 'params.kind' },
      count: { derived: 'total' }
    }
  },
  items: [
    {
      kind: 'text',
      name: 'text',
      text: {
        text: 'filters.summary',
        args: { count: { derived: 'filters' } }
      },
      when: {
        all: [
          {
            path: 'back.expanded',
            equals: false
          },
          {
            not: { derived: 'filters', equals: 0 }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'playlists'
            }
          },
          {
            not: {
              path: 'params.kind',
              equals: 'series'
            }
          }
        ]
      }
    },
    {
      kind: 'button',
      name: 'filter',
      label: { text: 'filters.open' },
      action: { nav: { type: 'toggleExpanded' } },
      when: {
        path: 'back.expanded',
        equals: false
      }
    }
  ]
}
```

#### Backdrop page

The page itself. It holds the two layers and hands both of them the page's params.

Sits in sheet layer, drawer layer, fullscreen layer and app.

From every page: `params`.

The schema:

```ts
// ── backdropPage extends page
export interface BackdropPageEntity extends PageEntity {
  config: BackdropPageConfig;
  state: BackdropPageState;
  statePolicy: BackdropPageStatePolicy;
}
export interface BackdropPageSlots {
  back: Slot<BackLayerGiven, 'config.back', {
    title: 'config.title';
    params: 'computed.params';
  }>;
  front: Slot<FrontLayerGiven, 'config.front', {
    expanded: 'state.back.expanded';
    params: 'computed.params';
  }>;
}
export interface BackdropPageContract extends PageContract {
  slots: BackdropPageSlots;
}
export interface BackdropPageSchema extends PageSchema {
  entity: BackdropPageEntity;
  contract: BackdropPageContract;
}
export interface BackdropPageGiven extends GivenOf<BackdropPageSchema> {}
```

The types in it:

```ts
interface BackdropPageConfig {
  id: PageId
  title: Title
  kind: 'backdrop'
  params: Params
  back: BackLayerConfig
  front: FrontLayerConfig
  statePolicy: BackdropPageStatePolicy  // engine only: no contract reads it
}
```

```ts
interface BackdropPageState {
  config: C
  opener?: ItemData                   // an opened page: the item that opened it ($opener)
  template?: PageTemplateId           // an opened page: its template (composition's page exceptions name it)
  params: Record<ParamName, Scoped<ParamValue>>  // applied values: what the content fetches with
  pending?: Record<ParamName, ParamValue>  // set but not applied ('onApply' params); the path 'pending.<name>' reads it, else the applied value
  back: BackLayerState
  front: FrontLayerState
}
```

```ts
interface BackdropPageStatePolicy {
  params: ParamStatePolicies
  back: BackLayerStatePolicy
  front: FrontLayerStatePolicy
}
```

### Headers and what sits in them

One header shape serves the back layer, the app bar and the little player. It holds small items.

#### Header

A row of items with a title. It can also hold one large detail, which shrinks as you scroll.

Sits in back layer, app-bar page, player page and sheet layer.

What it can ask for:

- `scroll`: asks core to change `frontLayer.scroll`, `appBarPage.scroll` or `backLayer.scroll`

The schema:

```ts
// ── header
// title: none when not given
// progress: how far it has shrunk, 0 … 1 (0 when not given)
// scroll: dragging its detail scrolls what is below it (the panel while revealed, else the content)
export interface HeaderNeeds {
  title?: string | null;
  progress?: number;
  params: PageParams;
  findOpen?: boolean | null;
}
export interface HeaderEntity {
  config: HeaderConfig;
}
export interface HeaderProps {
  title: From<'needs.title'>;
  progress: From<'needs.progress'>;
}
export interface HeaderSlots {
  items: Slot<HeaderItemGiven[], 'config.items', {
    params: 'needs.params';
    findOpen: 'needs.findOpen';
    param: 'needs.params.specs.$bind' | 'needs.params.prefs.$pref';
  }>;
  detail: Slot<DetailGiven | null, 'config.detail'>;
}
export interface HeaderIntents {
  scroll: ScrollIntent;
}
export interface HeaderContract {
  props: HeaderProps;
  slots: HeaderSlots;
  intents: HeaderIntents;
}
export interface HeaderSchema {
  needs: HeaderNeeds;
  entity: HeaderEntity;
  contract: HeaderContract;
}
export interface HeaderGiven extends GivenOf<HeaderSchema> {}
```

The types in it:

```ts
interface HeaderConfig {
  items: HeaderItemConfig[]
  detail?: DetailConfig
}
```

#### Button

Anything you press that does one thing. It never knows whether it is a filled button, an icon or a menu row: the hire decides.

Sits in find, detail, header, param control, param control row, more, item, content state, content, back layer, front header, page sheet, app-bar page, player page, navigation and overlay.

What it can ask for:

- its own action: does whatever its config says

The schema:

```ts
// ── button
export interface ButtonEntity {
  config: ButtonConfig;
}
export interface ButtonProps {
  label: From<'config.label'>;
  text: From<'config.text'>;
  checked: From<'config.checked'>;
  state: From<'config.state'>;
  announce: From<'config.announce'>;
}
export interface ButtonIntents {
  action: Actions;
}
export interface ButtonContract {
  props: ButtonProps;
  intents: ButtonIntents;
}
export interface ButtonSchema {
  entity: ButtonEntity;
  contract: ButtonContract;
}
export interface ButtonGiven extends GivenOf<ButtonSchema> {}
```

The types in it:

```ts
interface ButtonConfig {
  kind: 'button'
  name: ItemName
  label: PropValue<string>
  action: Actions | IfActions
  when?: Condition
  checked?: PropValue<boolean>  // a toggle's on / off (shuffle, repeat)
  id?: string                   // tells apart buttons of one name in one list (presets)
  text?: PropValue<string>      // words it shows that are not its label (the speed, the time left)
  state?: PropValue<string>     // a name for what the button shows now ('pause' | 'playNow', 'repeat' | 'repeatOne'); composition picks tokens by it
  announce?: PropValue<string>  // what a screen reader is told once it has done its work; buttons.move: where the row is now ('$place' { position, count })
}
```

In app.json: a button:

```ts
{
  kind: 'button',
  name: 'menu',
  label: { text: 'drawer.open' },
  action: {
    nav: { type: 'openLayer', layer: 'menu' }
  },
  when: {
    all: [
      { env: 'layout', equals: 'compact' },
      {
        path: 'back.expanded',
        equals: false
      }
    ]
  }
}
```

#### Logo

The app's mark. It moves with the music while something plays.

Sits in header and front header.

What it can ask for:

- its own action: does whatever its config says

The schema:

```ts
// ── logo
export interface LogoComputed {
  playing: boolean;
}
export interface LogoEntity {
  config: LogoConfig;
  computed: LogoComputed;
}
export interface LogoProps {
  label: From<'config.label'>;
  playing: From<'computed.playing'>;
}
export interface LogoIntents {
  action: Actions;
}
export interface LogoContract {
  props: LogoProps;
  intents: LogoIntents;
}
export interface LogoSchema {
  entity: LogoEntity;
  contract: LogoContract;
}
export interface LogoGiven extends GivenOf<LogoSchema> {}
```

The types in it:

```ts
interface LogoConfig {
  kind: 'logo'
  name: ItemName
  label: PropValue<string>
  action?: Actions
  when?: Condition
}
```

In app.json: the logo:

```ts
{
  kind: 'logo',
  name: 'logo',
  label: { text: 'app.name' }
}
```

#### Text

A line of words in a header or a body, such as the count of what is listed.

Sits in header, front header, app-bar page and player page.

The schema:

```ts
// ── text
export interface TextEntity {
  config: TextConfig;
}
export interface TextProps {
  text: From<'config.text'>;
}
export interface TextContract {
  props: TextProps;
}
export interface TextSchema {
  entity: TextEntity;
  contract: TextContract;
}
export interface TextGiven extends GivenOf<TextSchema> {}
```

The types in it:

```ts
interface TextConfig {
  kind: 'text'
  name: ItemName
  text: PropValue<string>
  when?: Condition
}
```

#### Switch

A button that steps a param to its next option, such as list or grid.

Sits in header and front header.

What it can ask for:

- `setParams`: asks core to change `page.params` or `page.pending`

The schema:

```ts
// ── switch
// steps its param to the next option
export interface SwitchNeeds {
  params: PageParams;
}
export interface SwitchComputed {
  value: ParamValue;
  next: ParamValue;
  options: ParamOption[];
}
export interface SwitchEntity {
  config: SwitchConfig;
  computed: SwitchComputed;
}
export interface SwitchProps {
  label: From<'config.label'>;
  value: From<'computed.value'>;
  next: From<'computed.next'>;
  options: From<'computed.options'>;
}
export interface SwitchIntents {
  setParams: SetParamsIntent;
}
export interface SwitchContract {
  props: SwitchProps;
  intents: SwitchIntents;
}
export interface SwitchSchema {
  needs: SwitchNeeds;
  entity: SwitchEntity;
  contract: SwitchContract;
}
export interface SwitchGiven extends GivenOf<SwitchSchema> {}
```

The types in it:

```ts
interface SwitchConfig {
  kind: 'switch'
  name: ItemName
  param: ParamName
  label: PropValue<string>
  when?: Condition
}
```

In app.json: a switch:

```ts
{
  kind: 'switch',
  name: 'view',
  param: 'view',
  label: {
    if: { path: 'params.view', equals: 'list' },
    then: { text: 'view.grid' },
    else: { text: 'view.list' }
  },
  when: {
    path: 'back.expanded',
    equals: false
  }
}
```

#### Find

Search within what is on the page. It opens by itself when you scroll.

Sits in header and front header.

What it can ask for:

- `setParams`: asks core to change `page.params` or `page.pending`

The schema:

```ts
// ── find
export interface FindNeeds {
  params: PageParams;
  findOpen?: boolean | null;
}
export interface FindComputed {
  value: string;
}
export interface FindEntity {
  config: Filled<FindConfig, 'openFind' | 'closeFind'>;
  computed: FindComputed;
}
export interface FindProps {
  open: From<'needs.findOpen'>;
  placeholder: From<'config.placeholder'>;
  value: From<'computed.value'>;
}
export interface FindSlots {
  openFind: Slot<ButtonGiven, 'config.openFind'>;
  closeFind: Slot<ButtonGiven, 'config.closeFind'>;
}
export interface FindIntents {
  setParams: SetParamsIntent;
}
export interface FindContract {
  props: FindProps;
  slots: FindSlots;
  intents: FindIntents;
}
export interface FindSchema {
  needs: FindNeeds;
  entity: FindEntity;
  contract: FindContract;
}
export interface FindGiven extends GivenOf<FindSchema> {}
```

The types in it:

```ts
interface FindConfig {
  kind: 'find'                    // a local search over the content; open / closed is engine state (FindState)
  name: ItemName                  // a local search over the content; open / closed is engine state (FindState)
  param: ParamName                // a local search over the content; open / closed is engine state (FindState)
  placeholder: PropValue<string>  // a local search over the content; open / closed is engine state (FindState)
  when?: Condition                // a local search over the content; open / closed is engine state (FindState)
  openFind?: ButtonConfig         // left out = app.json buttons.openFind
  closeFind?: ButtonConfig        // left out = app.json buttons.closeFind
}
```

In app.json: a find:

```ts
{
  kind: 'find',
  name: 'find',
  param: 'find',
  placeholder: {
    text: 'find.in',
    args: { what: { derived: 'pageTitle' } }
  },
  when: {
    not: {
      all: [
        {
          path: '$content.empty',
          equals: true
        },
        { path: 'params.find', equals: '' }
      ]
    }
  }
}
```

#### Detail

One thing shown large: the album you opened, the song that is playing, your account.

Sits in header, app-bar page and player page.

The schema:

```ts
// ── detail
export interface DetailEntity {
  config: DetailConfig;
}
export interface DetailProps {
  heading: From<'config.heading'>;
  title: From<'config.title'>;
  subtitle: From<'config.subtitle'>;
  image: From<'config.image'>;
  meta: From<'config.meta'>;
  progress: From<'config.progress'>;
  badge: From<'config.badge'>;
}
export interface DetailSlots {
  link: Slot<ButtonGiven | null, 'config.link'>;
}
export interface DetailContract {
  props: DetailProps;
  slots: DetailSlots;
}
export interface DetailSchema {
  entity: DetailEntity;
  contract: DetailContract;
}
export interface DetailGiven extends GivenOf<DetailSchema> {}
```

The types in it:

```ts
interface DetailConfig {
  title: PropValue<string>      // empty: no title line
  subtitle?: PropValue<string>
  image?: PropValue<ImageRef>
  meta?: PropValue<string>      // a line of facts
  progress?: PropValue<number>  // how far it is begun, 0 to 1
  badge?: PropValue<string>     // a bind to an ItemBadge: the pill that names its state
  heading?: PropValue<string>   // a line over the title: what kind of card this is
  link?: ButtonConfig           // a link under its title (its author, its show)
}
```

In app.json: a detail:

```ts
{
  kind: 'detail',
  name: 'track',
  detail: {
    title: {
      if: { player: 'status', equals: 'idle' },
      then: { text: 'player.nothing' },
      else: { bind: '$player.current.title' }
    },
    subtitle: { bind: '$player.current.subtitle' },
    image: { bind: '$player.current.image' }
  }
}
```

#### Seek bar

Where the song is, and a way to move it.

Sits in app-bar page and player page.

What it can ask for:

- `seek`: asks core to change `player.positionMs`

The schema:

```ts
// ── seek
export interface SeekComputed {
  positionMs: number;
  durationMs: number | null;
}
export interface SeekEntity {
  config: SeekConfig;
  computed: SeekComputed;
}
export interface SeekProps {
  label: From<'config.label'>;
  positionMs: From<'computed.positionMs'>;
  durationMs: From<'computed.durationMs'>;
}
export interface SeekIntents {
  seek: Seek;
}
export interface SeekContract {
  props: SeekProps;
  intents: SeekIntents;
}
export interface SeekSchema {
  entity: SeekEntity;
  contract: SeekContract;
}
export interface SeekGiven extends GivenOf<SeekSchema> {}
```

The types in it:

```ts
interface SeekConfig {
  kind: 'seek'
  name: ItemName
  label: PropValue<string>
  when?: Condition
}
```

In app.json: the seek bar:

```ts
{
  kind: 'seek',
  name: 'seek',
  label: { text: 'player.seek' }
}
```

### Filters, tabs and search

All of these are one thing: a control for one of the page's params.

#### Param control

One control for one param. Genre chips, the tabs, the sort dropdown and the search field all use it. Which one you see is the hire's choice.

Sits in header, param control row, front header and page sheet.

What it can ask for:

- `setParams`: asks core to change `page.params` or `page.pending`
- `toggleParam`: asks core to change `page.params` or `page.pending`
- `applyParams`: asks core to change `page.params` or `page.pending`
- `discardParams`: asks core to change `page.pending`
- `editParam`: says that the text cursor came in or left: changes nothing itself, the page's reactions do
- `openOverlay`: asks core to open a menu of its options

The schema:

```ts
// ── paramControl
// value: the pending one if any, else applied
// options: every choice, in config order (empty for plain text or a range)
// param: what it controls, its bind's or its pref's spec
// openMore: only where it has a More
export interface ParamControlNeeds {
  param: ParamSpec;
}
export interface ParamControlComputed {
  value: ParamValue;
  options: ParamControlOption[];
  pending: boolean;
  summary: string;
}
export interface ParamControlEntity {
  config: Filled<ParamControlConfig, 'openMore'>;
  computed: ParamControlComputed;
}
export interface ParamControlProps {
  value: From<'computed.value'>;
  options: From<'computed.options'>;
  pending: From<'computed.pending'>;
  summary: From<'computed.summary'>;
  description: From<'needs.param.description'>;
  label: From<'needs.param.label'>;
  placeholder: From<'needs.param.placeholder'>;
  min: From<'needs.param.min'>;
  max: From<'needs.param.max'>;
  step: From<'needs.param.step'>;
}
export interface ParamControlSlots {
  openMore: Slot<ButtonGiven | null, 'config.openMore', {}, 'config.more'>;
}
export interface ParamControlIntents {
  setParams: SetParamsIntent;
  toggleParam: ToggleParamIntent;
  applyParams: ApplyParamsIntent;
  discardParams: DiscardParamsIntent;
  editParam: EditParamIntent;
  openOverlay: undefined;
}
export interface ParamControlContract {
  props: ParamControlProps;
  slots: ParamControlSlots;
  intents: ParamControlIntents;
}
export interface ParamControlSchema {
  needs: ParamControlNeeds;
  entity: ParamControlEntity;
  contract: ParamControlContract;
}
export interface ParamControlGiven extends GivenOf<ParamControlSchema> {}
```

The types in it:

```ts
type ParamControlConfig = ParamBindConfig | ParamPrefConfig

interface ParamControlShared {
  options?: Source<ParamOption[]>  // the choices this control shows; default: the param's own (search suggestions, a popular subset)
  when?: Condition                 // shown only while this holds
  more?: ParamControlMoreConfig    // offers "More"; at most one control per page param has one
  openMore?: ButtonConfig          // the button that offers it; left out = app.json buttons.openMore
  action?: Action                  // what else choosing a value does ('$value': the chosen one)
}

interface ParamBindConfig extends ParamControlShared {
  bind: ParamName  // the page param it shows and changes
  pref?: never
}

interface ParamPrefConfig extends ParamControlShared {
  pref: PrefName  // the preference it shows and changes (AppConfig.prefs)
  bind?: never
}
```

In app.json: Library's params, which its controls point at:

```ts
{
  tab: {
    type: 'choice',
    axis: true,
    options: [
      {
        value: 'music',
        label: { text: 'library.music' }
      },
      {
        value: 'audiobooks',
        label: { text: 'library.audiobooks' }
      },
      {
        value: 'podcasts',
        label: { text: 'library.podcasts' }
      },
      {
        value: 'requests',
        label: { text: 'library.requests' }
      }
    ],
    url: true,
    motion: 'slide'
  },
  kind: {
    type: 'choice',
    options: {
      dataSource: 'options:library.kind',
      params: { tab: { bind: 'params.tab' } }
    },
    url: true,
    motion: 'swap',
    label: { text: 'library.show' }
  },
  from: {
    type: 'choice',
    options: [
      {
        value: 'all',
        label: { text: 'browse.all' }
      },
      {
        value: 'music',
        label: { text: 'library.music' }
      },
      {
        value: 'audiobooks',
        label: { text: 'library.audiobooks' }
      },
      {
        value: 'podcasts',
        label: { text: 'library.podcasts' }
      }
    ],
    url: true,
    motion: 'swap',
    label: { text: 'library.show' }
  },
  genre: {
    type: 'choices',
    filter: true,
    options: {
      dataSource: 'options:library.genre',
      params: { tab: { bind: 'params.tab' } }
    },
    url: true,
    motion: 'swap',
    label: { text: 'library.genre' }
  },
  year: {
    type: 'choice',
    filter: true,
    options: {
      dataSource: 'options:library.year',
      params: { tab: { bind: 'params.tab' } }
    },
    url: true,
    motion: 'swap',
    label: {
      if: { path: 'params.tab', equals: 'music' },
      then: { text: 'library.year' },
      else: { text: 'library.when' }
    }
  },
  sort: {
    type: 'choice',
    options: [
      {
        value: 'name',
        label: { text: 'sort.name' }
      },
      {
        value: 'year',
        label: { text: 'sort.year' }
      },
      {
        value: 'added',
        label: { text: 'sort.added' }
      }
    ],
    url: true,
    motion: 'swap',
    label: { text: 'panel.sort' }
  },
  view: {
    type: 'choice',
    data: false,
    options: [
      {
        value: 'grid',
        label: { text: 'view.gridShort' }
      },
      {
        value: 'list',
        label: { text: 'view.listShort' }
      }
    ],
    url: true,
    motion: 'swap',
    label: { text: 'library.layout' },
    defaultPref: 'libraryView'
  },
  years: {
    type: 'number',
    range: true,
    min: 1950,
    max: 2026,
    step: 1,
    url: true,
    motion: 'swap',
    apply: 'onApply'
  },
  published: {
    type: 'date',
    range: true,
    url: true,
    motion: 'swap',
    apply: 'onApply'
  },
  downloaded: {
    type: 'flag',
    filter: true,
    url: true,
    motion: 'swap',
    label: { text: 'library.downloaded' }
  }
}
```

#### Param control row

One line of controls.

Sits in more, back layer, app-bar page and player page.

The schema:

```ts
// ── paramControlRow
// its controls whose when holds
// label: its first control's param's, computed because core picks that control from those drawn (design decides whether the row draws it; none for a flag, whose switch says it)
// apply / cancel: only while one of its controls holds a pending value (computed.pending; a text param applies on submit)
export interface ParamControlRowNeeds {
  params: PageParams;
}
export interface ParamControlRowComputed {
  label: string | null;
  pending: boolean;
}
export interface ParamControlRowEntity {
  config: Filled<ParamControlRowConfig, 'apply' | 'cancel'>;
  computed: ParamControlRowComputed;
}
export interface ParamControlRowProps {
  label: From<'computed.label'>;
}
export interface ParamControlRowSlots {
  controls: Slot<ParamControlGiven[], 'config.controls', { param: 'needs.params.specs.$bind' | 'needs.params.prefs.$pref' }>;
  apply: Slot<ButtonGiven | null, 'config.apply', {}, 'computed.pending'>;
  cancel: Slot<ButtonGiven | null, 'config.cancel', {}, 'computed.pending'>;
}
export interface ParamControlRowContract {
  props: ParamControlRowProps;
  slots: ParamControlRowSlots;
}
export interface ParamControlRowSchema {
  needs: ParamControlRowNeeds;
  entity: ParamControlRowEntity;
  contract: ParamControlRowContract;
}
export interface ParamControlRowGiven extends GivenOf<ParamControlRowSchema> {}
```

The types in it:

```ts
interface ParamControlRowConfig {
  controls: ParamControlConfig[]  // one or more on this line, in order
  when?: Condition                // the whole line shows only while this holds
  apply?: ButtonConfig            // while a value waits; left out = app.json buttons.applyParams
  cancel?: ButtonConfig           // while a value waits; left out = app.json buttons.discardParams
}
```

#### More

What opens when a control has too many options to show: the panel turns into all of them.

Sits in back layer.

The schema:

```ts
// ── paramControlMore
// the open More
// title: its param's label, computed because its config names no param (state.openMore does)
// rows: its own, or one row with a control for the same param
export interface ParamControlMoreNeeds {
  params: PageParams;
  openMore: ParamName[];
}
export interface ParamControlMoreComputed {
  title: string | null;
  rows: ParamControlRowConfig[];
}
export interface ParamControlMoreEntity {
  config: Filled<ParamControlMoreConfig, 'close'>;
  computed: ParamControlMoreComputed;
}
export interface ParamControlMoreProps {
  title: From<'computed.title'>;
}
export interface ParamControlMoreSlots {
  close: Slot<ButtonGiven, 'config.close'>;
  rows: Slot<ParamControlRowGiven[], 'computed.rows', { params: 'needs.params' }>;
}
export interface ParamControlMoreContract {
  props: ParamControlMoreProps;
  slots: ParamControlMoreSlots;
}
export interface ParamControlMoreSchema {
  needs: ParamControlMoreNeeds;
  entity: ParamControlMoreEntity;
  contract: ParamControlMoreContract;
}
export interface ParamControlMoreGiven extends GivenOf<ParamControlMoreSchema> {}
```

The types in it:

```ts
interface ParamControlMoreConfig {
  rows?: ParamControlRowConfig[]  // what the More shows; default: one row, a control for the same param with all its options
  close?: ButtonConfig            // left out = app.json buttons.closeMore
}
```

### Lists and what is in them

The part of a page that comes from the backend.

#### Content

The list, grid or shelves of a page. It asks a data handshake for its items, using the page's params.

Sits in front layer, page sheet, app-bar page and player page.

The schema:

```ts
// ── content
// items: the ones to draw, the loading stand-ins among them
// groups: how many of them each group holds, in order, and whether its header has a button
// groupActions: those buttons, in order
// move: the button a movable row is moved by
// state: an empty, failed or offline list (empty offers no retry)
// banner: the stale one
export interface ContentNeeds {
  params: PageParams;
}
export interface ContentComputed {
  groups: GroupCount[];
  index: boolean;
  items: ItemData[];
  itemAction?: Actions;
  itemMove?: ButtonConfig;
  groupActions?: ButtonConfig[];
  state: ContentNotice | null;
  banner: ContentNotice | null;
}
export interface ContentEntity {
  config: Filled<ContentConfig, 'retry' | 'more' | 'move'>;
  data: ContentData;
  computed: ContentComputed;
}
export interface ContentProps {
  groups: From<'computed.groups'>;
  index: From<'computed.index'>;
}
export interface ContentSlots {
  items: Slot<ItemGiven[], 'computed.items', {
    itemAction: 'computed.itemAction';
    itemMore: 'config.more';
    itemActions: 'config.rowActions';
    itemMove: 'computed.itemMove';
  }>;
  groupActions: Slot<ButtonGiven[] | null, 'computed.groupActions'>;
  state: Slot<ContentStateGiven | null, 'computed.state', {
    retry: 'config.retry';
    offersRetry: 'computed.state.retry';
    text: 'config.empty';
    action: 'computed.state.action';
  }>;
  banner: Slot<ContentStateGiven | null, 'computed.banner', {
    retry: 'config.retry';
    offersRetry: 'computed.banner.retry';
    text: 'config.empty';
  }>;
}
export interface ContentContract {
  props: ContentProps;
  slots: ContentSlots;
}
export interface ContentSchema {
  needs: ContentNeeds;
  entity: ContentEntity;
  contract: ContentContract;
}
export interface ContentGiven extends GivenOf<ContentSchema> {}
```

The types in it:

```ts
interface ContentConfig {
  dataSource: SourceRef
  params?: ContentParam[]             // extra dataSource params ({ name: 'id', value: { bind: '$opener.id' } })
  view?: ParamName                    // the param that picks the presentation
  presentations: PresentationConfig[]
  empty?: TextRef                     // what it says when it has nothing to show; default: design's words
  emptyAction?: ButtonConfig          // what it offers to do then
  retry?: ButtonConfig                // where loading again is offered; left out = app.json buttons.retry
  more?: ButtonConfig                 // each row's menu; left out = app.json buttons.more
  move?: ButtonConfig                 // a movable row's handle; its action is the presentation's onMove; left out = app.json buttons.move
  rowActions?: ButtonConfig[]         // buttons a row may carry beside its menu, each where its when holds for '$item'
}
```

```ts
interface ContentData {
  status: Status
  items: ItemData[]
  total?: number
  stale?: boolean
  error?: DataError
}
```

In app.json: what Library lists:

```ts
{
  dataSource: 'content:library',
  presentations: [
    {
      key: 'grid',
      groups: [
        {
          by: '$item.title',
          key: 'initial',
          when: { path: 'params.sort', equals: 'name' },
          index: true
        },
        {
          by: '$item.year',
          key: 'decade',
          when: { path: 'params.sort', equals: 'year' }
        }
      ],
      itemAction: {
        player: {
          type: 'playQueue',
          tracks: [
            { bind: '$item.track' }
          ]
        }
      }
    },
    {
      key: 'list',
      groups: [
        {
          by: '$item.title',
          key: 'initial',
          when: { path: 'params.sort', equals: 'name' },
          index: true
        },
        {
          by: '$item.year',
          key: 'decade',
          when: { path: 'params.sort', equals: 'year' }
        }
      ],
      itemAction: {
        player: {
          type: 'playQueue',
          tracks: [
            { bind: '$item.track' }
          ]
        }
      }
    },
    {
      key: 'list',
      when: {
        path: 'params.tab',
        equals: 'requests'
      },
      groups: [
        { by: '$item.group', key: 'value' }
      ]
    }
  ],
  view: 'view',
  empty: {
    text: 'library.empty',
    args: { tab: { bind: 'params.tab' } }
  },
  emptyAction: {
    kind: 'button',
    name: 'goSearch',
    label: { text: 'requests.goSearch' },
    action: {
      nav: {
        type: 'switchDeck',
        deck: 'search',
        focus: 'q'
      }
    },
    when: {
      path: 'params.tab',
      equals: 'requests'
    }
  },
  params: [
    {
      name: 'everyone',
      value: { bind: '$prefs.showEveryone' }
    }
  ]
}
```

#### Item

One row or card. The song is the data in it; the item is what you see and press.

Sits in item and content.

What it can ask for:

- its own action: does whatever its config says

The schema:

```ts
// ── item
// opens: the kind of what it opens, null: nothing
// action: open it (its data's opens), else the presentation's itemAction
// entries: a shelf's, layout: how it lays them out
// more: its own menu's button, in a list
// actions: the buttons the list gives its rows
// featured: shown large
// title, subtitle, badge, dot: the item's own words, TextRefs worded
// current: marked by its data, or its track is the player's current one, or it is the last one reached of those placed in the track (data.at)
// ahead: placed later in it
// label: all it says to a screen reader, null where the title does
// description: what it is about
// reason: why it is suggested
export interface ItemNeeds {
  itemAction?: Actions | null;
  itemMore?: ButtonConfig | null;
  itemActions?: ButtonConfig[] | null;
  itemMove?: ButtonConfig | null;
}
export interface ItemComputed {
  placeholder: boolean;
  current: boolean;
  ahead: boolean;
  title: string;
  subtitle: string | null;
  badge: BadgeView | null;
  dot: string | null;
  label: string | null;
  reason: string | null;
}
export interface ItemEntity {
  data: ItemData;
  computed: ItemComputed;
}
export interface ItemProps {
  image: From<'data.image'>;
  description: From<'data.description'>;
  shape: From<'data.shape'>;
  number: From<'data.number'>;
  done: From<'data.done'>;
  opens: From<'data.opens.kind'>;
  progress: From<'data.progress'>;
  dimmed: From<'data.dimmed'>;
  layout: From<'data.layout'>;
  featured: From<'data.featured'>;
  past: From<'data.past'>;
  note: From<'data.note'>;
  placeholder: From<'computed.placeholder'>;
  current: From<'computed.current'>;
  ahead: From<'computed.ahead'>;
  title: From<'computed.title'>;
  subtitle: From<'computed.subtitle'>;
  badge: From<'computed.badge'>;
  dot: From<'computed.dot'>;
  label: From<'computed.label'>;
  reason: From<'computed.reason'>;
}
export interface ItemSlots {
  entries: Slot<ItemGiven[] | null, 'data.entries', {
    itemAction: 'needs.itemAction';
    itemMore: 'needs.itemMore';
    itemActions: 'needs.itemActions';
  }>;
  actions: Slot<ButtonGiven[] | null, 'needs.itemActions'>;
  more: Slot<ButtonGiven | null, 'needs.itemMore'>;
  move: Slot<ButtonGiven | null, 'needs.itemMove', {}, 'data.movable'>;
}
export interface ItemIntents {
  action: Actions;
}
export interface ItemContract {
  props: ItemProps;
  slots: ItemSlots;
  intents: ItemIntents;
}
export interface ItemSchema {
  needs: ItemNeeds;
  entity: ItemEntity;
  contract: ItemContract;
}
export interface ItemGiven extends GivenOf<ItemSchema> {}
```

The types in it:

```ts
interface ItemData {
  id: ItemId
  title: ItemText
  subtitle: ItemText[] | ItemText | null
  image: ImageRef | null
  shape: ItemShape
  current: boolean                    // marked as the one in use; an item whose track is the player's current one is marked too
  opens: ItemLink | null              // null: not navigable
  entries?: ItemData[]                // a shelf's
  layout?: ItemLayout                 // a shelf's
  number?: number                     // its place in a numbered list, shown where its art would be
  done?: boolean                      // finished
  progress?: number                   // how far it is begun, 0 to 1
  badge?: ItemBadge                   // a pill that names its state
  dot?: TextRef                       // something new in it, with the words for that
  past?: boolean                      // already gone by: shown fainter
  movable?: boolean                   // can be moved among the movable items of its group, where the list takes moves
  note?: boolean                      // a line of words in the list, not a thing: nothing to open, press or pick
  dimmed?: boolean                    // it cannot be used yet
  featured?: boolean                  // shown large: the one to look at first
  description?: string                // what it is about
  reason?: ItemText                   // why it is suggested
  at?: number                         // ms into the player's track where it belongs: the last reached is current
  [field: string]: unknown            // OPEN: the other fields are the backend's ('$item.<field>', '$opener.<field>')
}
```

#### Content state

What a list shows when it has nothing: empty, an error, or offline.

Sits in content.

The schema:

```ts
// ── contentState
// what a list shows when it is empty, failed or offline, and the stale banner (offlineStale)
// text: the list's own words; null: design's
// retry: drawn only where loading again is offered (offersRetry)
// action: what an empty list offers to do
export interface ContentStateNeeds {
  retry: ButtonConfig;
  offersRetry: boolean;
  text: string | null;
  action?: ButtonConfig | null;
}
export interface ContentStateEntity {}
export interface ContentStateProps {
  text: From<'needs.text'>;
}
export interface ContentStateSlots {
  retry: Slot<ButtonGiven | null, 'needs.retry', {}, 'needs.offersRetry'>;
  action: Slot<ButtonGiven | null, 'needs.action', {}, 'needs.action'>;
}
export interface ContentStateContract {
  props: ContentStateProps;
  slots: ContentStateSlots;
}
export interface ContentStateSchema {
  needs: ContentStateNeeds;
  entity: ContentStateEntity;
  contract: ContentStateContract;
}
export interface ContentStateGiven extends GivenOf<ContentStateSchema> {}
```

### The app-bar page

A plainer page with a bar at the top, such as an album. Now playing is one with a sheet inside.

#### App-bar page

A page with a bar at the top. Below it: a list, fixed items, or both, such as an album's facts above its songs.

Sits in sheet layer, drawer layer, fullscreen layer and app.

From every page: `params`.

What it can ask for:

- `scroll`: asks core to change `appBarPage.scroll`

The schema:

```ts
// ── appBarPage extends page
export interface AppBarPageComputed extends PageComputed {
  headerProgress: number;
  findOpen: boolean;
}
export interface AppBarPageEntity extends PageEntity {
  config: AppBarPageConfig;
  state: AppBarPageState;
  statePolicy: AppBarPageStatePolicy;
  computed: AppBarPageComputed;
}
export interface AppBarPageSlots {
  header: Slot<HeaderGiven, 'config.header', {
    title: 'config.title';
    progress: 'computed.headerProgress';
    params: 'computed.params';
    findOpen: 'computed.findOpen';
  }>;
  content: Slot<ContentGiven | null, 'config.content', { params: 'computed.params' }>;
  body: Slot<BodyItemGiven[], 'config.body'>;
  controls: Slot<ParamControlRowGiven[] | null, 'config.controls', { params: 'computed.params' }>;
}
export interface AppBarPageIntents {
  scroll: ScrollIntent;
}
export interface AppBarPageContract extends PageContract {
  slots: AppBarPageSlots;
  intents: AppBarPageIntents;
}
export interface AppBarPageSchema extends PageSchema {
  entity: AppBarPageEntity;
  contract: AppBarPageContract;
}
export interface AppBarPageGiven extends GivenOf<AppBarPageSchema> {}
```

The types in it:

```ts
interface AppBarPageConfig {
  id: PageId
  title: Title
  params?: Params
  kind: 'appBar'
  header: HeaderConfig
  content?: ContentConfig             // scrolling content (neither this nor a body: the page is its header)
  body?: BodyItemConfig[]             // items: alone a fixed body, on a deck page with content they scroll above it
  controls?: ParamControlRowConfig[]  // param-control rows under the header, scrolling (a settings page)
  statePolicy: AppBarPageStatePolicy
}
```

```ts
interface AppBarPageState {
  config: C
  opener?: ItemData                   // an opened page: the item that opened it ($opener)
  template?: PageTemplateId           // an opened page: its template (composition's page exceptions name it)
  params: Record<ParamName, Scoped<ParamValue>>  // applied values: what the content fetches with
  pending?: Record<ParamName, ParamValue>  // set but not applied ('onApply' params); the path 'pending.<name>' reads it, else the applied value
  scroll: Scoped<number>              // collapse-first scroll offset (15.0): see PageScroll below
  find?: FindState
}
```

```ts
interface AppBarPageStatePolicy {
  params?: ParamStatePolicies
  scroll: StatePolicy<number>
  find?: FindStatePolicy
}
```

#### Player page

An app-bar page with a sheet inside it: Now playing, with Up next, Lyrics and Related.

Sits in sheet layer, drawer layer, fullscreen layer and app.

From app-bar page: `headerProgress`, `findOpen`, `header`, `content`, `body`, `controls` and `scroll`. From every page: `params`.

What it can ask for:

- `scroll`: asks core to change `appBarPage.scroll`

The schema:

```ts
// ── playerPage extends appBarPage
// an app-bar page with an inner sheet (Now playing: Up next / Lyrics / Related)
export interface PlayerPageEntity extends AppBarPageEntity {
  config: PlayerPageConfig;
  state: PlayerPageState;
  statePolicy: PlayerPageStatePolicy;
}
export interface PlayerPageSlots extends AppBarPageSlots {
  sheet: Slot<PageSheetGiven, 'config.sheet', { params: 'computed.params' }>;
}
export interface PlayerPageContract extends AppBarPageContract {
  slots: PlayerPageSlots;
}
export interface PlayerPageSchema extends AppBarPageSchema {
  entity: PlayerPageEntity;
  contract: PlayerPageContract;
}
export interface PlayerPageGiven extends GivenOf<PlayerPageSchema> {}
```

The types in it:

```ts
interface PlayerPageConfig {
  id: PageId
  title: Title
  params?: Params
  kind: 'appBar'
  header: HeaderConfig
  content?: ContentConfig             // scrolling content (neither this nor a body: the page is its header)
  body?: BodyItemConfig[]             // items: alone a fixed body, on a deck page with content they scroll above it
  controls?: ParamControlRowConfig[]  // param-control rows under the header, scrolling (a settings page)
  sheet: PageSheetConfig
  statePolicy: PlayerPageStatePolicy
}
```

```ts
interface PlayerPageState {
  opener?: ItemData                   // an opened page: the item that opened it ($opener)
  template?: PageTemplateId           // an opened page: its template (composition's page exceptions name it)
  params: Record<ParamName, Scoped<ParamValue>>  // applied values: what the content fetches with
  pending?: Record<ParamName, ParamValue>  // set but not applied ('onApply' params); the path 'pending.<name>' reads it, else the applied value
  scroll: Scoped<number>              // collapse-first scroll offset (15.0): see PageScroll below
  find?: FindState
  config: PlayerPageConfig
  sheet: PageSheetState
}
```

```ts
interface PlayerPageStatePolicy {
  params?: ParamStatePolicies
  scroll: StatePolicy<number>
  find?: FindStatePolicy
  sheet: PageSheetStatePolicy
}
```

#### Page sheet

The sheet inside the player page: its tabs and their list.

Sits in player page.

What it can ask for:

- `toggleExpanded`: asks core to change `pageSheet.expanded`
- `setFollow`: asks core to change `pageSheet.away`

The schema:

```ts
// ── pageSheet
export interface PageSheetNeeds {
  params: PageParams;
}
export interface PageSheetComputed {
  follows: boolean;
  follow: ButtonConfig | null;
}
export interface PageSheetEntity {
  config: PageSheetConfig;
  state: PageSheetState;
  statePolicy: PageSheetStatePolicy;
  computed: PageSheetComputed;
}
export interface PageSheetProps {
  expanded: From<'state.expanded'>;
  away: From<'state.away'>;
  follows: From<'computed.follows'>;
}
export interface PageSheetSlots {
  paramControl: Slot<ParamControlGiven | null, 'config.paramControl', { param: 'needs.params.specs.$bind' | 'needs.params.prefs.$pref' }>;
  content: Slot<ContentGiven, 'config.content', { params: 'needs.params' }>;
  follow: Slot<ButtonGiven | null, 'computed.follow', {}, 'computed.follow'>;
}
export interface PageSheetIntents {
  toggleExpanded: ToggleExpandedIntent;
  setFollow: SetFollowIntent;
}
export interface PageSheetContract {
  props: PageSheetProps;
  slots: PageSheetSlots;
  intents: PageSheetIntents;
}
export interface PageSheetSchema {
  needs: PageSheetNeeds;
  entity: PageSheetEntity;
  contract: PageSheetContract;
}
export interface PageSheetGiven extends GivenOf<PageSheetSchema> {}
```

The types in it:

```ts
interface PageSheetConfig {
  paramControl?: ParamControlConfig
  content: ContentConfig
}
```

```ts
interface PageSheetState {
  expanded: boolean
  away?: boolean
}
```

```ts
interface PageSheetStatePolicy {
  expanded: StatePolicy<boolean>
}
```

In app.json: the sheet in Now playing:

```ts
{
  content: {
    dataSource: 'nowPlaying',
    presentations: [
      {
        key: 'queue',
        itemAction: {
          player: {
            type: 'playIndex',
            index: { bind: '$item.index' }
          }
        },
        groups: [
          {
            by: '$item.group',
            key: 'value',
            action: {
              kind: 'button',
              name: 'clearUpNext',
              label: { text: 'queue.clear' },
              action: [
                { player: { type: 'clearNext' } },
                {
                  nav: { type: 'closeOverlay', id: 'toast' }
                },
                {
                  nav: {
                    type: 'openOverlay',
                    overlay: {
                      id: 'toast',
                      kind: 'snackbar',
                      texts: { text: { text: 'menu.queueCleared' } },
                      blocking: false,
                      timeoutMs: 6000,
                      action: {
                        kind: 'button',
                        name: 'undo',
                        label: { text: 'common.undo' },
                        action: [
                          { player: { type: 'undoRemove' } },
                          {
                            nav: { type: 'closeOverlay', id: 'toast' }
                          }
                        ]
                      }
                    }
                  }
                }
              ],
              when: {
                all: [
                  {
                    path: '$item.section',
                    equals: 'next'
                  },
                  {
                    not: { path: '$item.note', equals: true }
                  }
                ]
              }
            }
          }
        ],
        onMove: {
          player: {
            type: 'move',
            from: { bind: '$item.index' },
            to: { bind: '$move.over.index' }
          }
        }
      },
      {
        key: 'lyrics',
        itemAction: [
          {
            player: {
              type: 'seek',
              positionMs: { bind: '$item.at' }
            }
          },
          {
            nav: { type: 'setFollow', follow: true }
          }
        ],
        follow: {
          kind: 'button',
          name: 'followSong',
          label: { text: 'player.follow' },
          action: {
            nav: { type: 'setFollow', follow: true }
          }
        }
      },
      {
        key: 'related',
        itemAction: {
          player: {
            type: 'playQueue',
            tracks: [
              { bind: '$item.track' }
            ]
          }
        }
      }
    ],
    view: 'tab',
    params: [
      {
        name: 'queue',
        value: { bind: '$player.queue' }
      },
      {
        name: 'index',
        value: { bind: '$player.index' }
      },
      {
        name: 'order',
        value: { bind: '$player.order' }
      }
    ],
    empty: {
      text: 'sheet.empty',
      args: {
        tab: {
          if: { player: 'status', equals: 'idle' },
          then: 'none',
          else: { bind: 'params.tab' }
        }
      }
    }
  },
  paramControl: { bind: 'tab' }
}
```

### Layers

Things that open over the whole app. Each keeps its own stack of pages.

#### What every layer shares

It is open or not, and draws the newest page of its stack.

Shared by sheet layer, drawer layer and fullscreen layer.

The schema they extend:

```ts
// ── layer: a base, never drawn itself
// extended by sheetLayer, drawerLayer, fullscreenLayer
export interface LayerComputed {
  label: string;
}
export interface LayerEntity {
  config: LayerConfig;
  state: LayerState;
  statePolicy: LayerStatePolicy;
  computed: LayerComputed;
}
export interface LayerProps {
  open: From<'state.open'>;
  label: From<'computed.label'>;
}
export interface LayerSlots {
  page: Slot<PageGiven, 'state.stack'>;
}
export interface LayerContract {
  props: LayerProps;
  slots: LayerSlots;
}
export interface LayerSchema {
  entity: LayerEntity;
  contract: LayerContract;
}
```

#### Sheet layer

A layer that leaves a small piece of itself showing, the peek. Now playing is one.

Sits in app.

From every layer: `state`, `statePolicy`, `label`, `open` and `page`.

What it can ask for:

- `openLayer`: asks core to change `layer.open`
- `closeLayer`: asks core to change `layer.open`

The schema:

```ts
// ── sheetLayer extends layer
// openLayer: the peek was tapped
// peekPlace: where the peek sits (Layout.peekPlacement)
export interface SheetLayerComputed extends LayerComputed {
  form: SheetForm;
  side: SideMode | null;
  peekPlace: Rect | null;
  params: PageParams;
}
export interface SheetLayerEntity extends LayerEntity {
  config: SheetLayerConfig;
  computed: SheetLayerComputed;
}
export interface SheetLayerProps extends LayerProps {
  form: From<'computed.form'>;
  side: From<'computed.side'>;
  peekPlace: From<'computed.peekPlace'>;
}
export interface SheetLayerSlots extends LayerSlots {
  peek: Slot<HeaderGiven, 'config.peek', { params: 'computed.params' }>;
}
export interface SheetLayerIntents {
  openLayer: OpenLayerIntent;
  closeLayer: CloseLayerIntent;
}
export interface SheetLayerContract extends LayerContract {
  props: SheetLayerProps;
  slots: SheetLayerSlots;
  intents: SheetLayerIntents;
}
export interface SheetLayerSchema extends LayerSchema {
  entity: SheetLayerEntity;
  contract: SheetLayerContract;
}
export interface SheetLayerGiven extends GivenOf<SheetLayerSchema> {}
```

The types in it:

```ts
interface SheetLayerConfig {
  id: LayerId
  name: string
  pages: LayerPages
  linkTarget?: LinkTarget
  history: HistoryMode | HistoryByLayout
  statePolicy: LayerStatePolicy
  kind: 'sheet'
  peek: PeekConfig                    // what it shows while closed; on a wide screen it floats as a card
  compact: BottomSheetForm
}
```

```ts
interface LayerState {
  open: boolean
  stack: StackEntry[]
}
```

```ts
interface LayerStatePolicy {
  stack: StackPolicy
  open: StatePolicy<boolean>
}
```

#### Drawer layer

A layer that slides in from the side: the menu.

Sits in app.

From every layer: `state`, `statePolicy`, `label`, `open` and `page`.

What it can ask for:

- `closeLayer`: asks core to change `layer.open`

The schema:

```ts
// ── drawerLayer extends layer
// closeLayer: the scrim was tapped
export interface DrawerLayerEntity extends LayerEntity {
  config: DrawerLayerConfig;
}
export interface DrawerLayerIntents {
  closeLayer: CloseLayerIntent;
}
export interface DrawerLayerContract extends LayerContract {
  intents: DrawerLayerIntents;
}
export interface DrawerLayerSchema extends LayerSchema {
  entity: DrawerLayerEntity;
  contract: DrawerLayerContract;
}
export interface DrawerLayerGiven extends GivenOf<DrawerLayerSchema> {}
```

The types in it:

```ts
interface DrawerLayerConfig {
  id: LayerId
  name: string
  pages: LayerPages
  linkTarget?: LinkTarget
  history: HistoryMode | HistoryByLayout
  statePolicy: LayerStatePolicy
  kind: 'drawer'
}
```

```ts
interface LayerState {
  open: boolean
  stack: StackEntry[]
}
```

```ts
interface LayerStatePolicy {
  stack: StackPolicy
  open: StatePolicy<boolean>
}
```

#### Fullscreen layer

A layer that covers everything: Settings and Account.

Sits in app.

From every layer: `state`, `statePolicy`, `label`, `open` and `page`.

The schema:

```ts
// ── fullscreenLayer extends layer
export interface FullscreenLayerEntity extends LayerEntity {
  config: FullscreenLayerConfig;
}
export interface FullscreenLayerContract extends LayerContract {}
export interface FullscreenLayerSchema extends LayerSchema {
  entity: FullscreenLayerEntity;
  contract: FullscreenLayerContract;
}
export interface FullscreenLayerGiven extends GivenOf<FullscreenLayerSchema> {}
```

The types in it:

```ts
interface FullscreenLayerConfig {
  id: LayerId
  name: string
  pages: LayerPages
  linkTarget?: LinkTarget
  history: HistoryMode | HistoryByLayout
  statePolicy: LayerStatePolicy
  kind: 'fullscreen'
}
```

```ts
interface LayerState {
  open: boolean
  stack: StackEntry[]
}
```

```ts
interface LayerStatePolicy {
  stack: StackPolicy
  open: StatePolicy<boolean>
}
```

#### Overlay

Something short that sits on top of everything: a dialog, a menu, a message at the bottom.

Sits in app.

What it can ask for:

- `closeOverlay`: asks core to change `app.overlays`

The schema:

```ts
// ── overlay
// items: a menu's
// confirm / cancel: a dialog's buttons
// action: a snackbar's
// closeOverlay: the dialog's scrim was pressed, or a menu closed
export interface OverlayEntity {
  config: AnyOverlayConfig;
  state: OverlayEntry;
}
export interface OverlayProps {
  title: From<'config.texts.title'>;
  body: From<'config.texts.body'>;
  text: From<'config.texts.text'>;
  sentBy: From<'state.sentBy'>;
}
export interface OverlaySlots {
  confirm: Slot<ButtonGiven | null, 'config.confirm'>;
  cancel: Slot<ButtonGiven | null, 'config.cancel'>;
  action: Slot<ButtonGiven | null, 'config.action'>;
  items: Slot<ButtonGiven[] | null, 'config.items'>;
}
export interface OverlayIntents {
  closeOverlay: CloseOverlayIntent;
}
export interface OverlayContract {
  props: OverlayProps;
  slots: OverlaySlots;
  intents: OverlayIntents;
}
export interface OverlaySchema {
  entity: OverlayEntity;
  contract: OverlayContract;
}
export interface OverlayGiven extends GivenOf<OverlaySchema> {}
```

The types in it:

```ts
type AnyOverlayConfig = DialogConfig | MenuConfig | SnackbarConfig

interface OverlayConfig {
  id: string
  kind: OverlayKind
  blocking: boolean
  history?: OverlayHistory
}

interface DialogConfig extends OverlayConfig {
  kind: 'dialog'
  texts: DialogTexts
  confirm: ButtonConfig
  cancel: ButtonConfig
}

interface MenuConfig extends OverlayConfig {
  kind: 'menu'
  item?: Bind | ItemData  // what the menu is about: its items read it as '$item'
  items: ButtonConfig[]
}

interface SnackbarConfig extends OverlayConfig {
  kind: 'snackbar'
  texts: SnackbarTexts
  action?: ButtonConfig
  timeoutMs?: number
}
```

```ts
interface OverlayEntry {
  spec: AnyOverlayConfig
  sentBy: NodeKey | null
}
```

### Around the app

What is there whichever page is open.

#### App

The root: it holds everything else on the screen.

Core places it itself.

The schema:

```ts
// ── app
// deck: the current deck's page
// under: the backdrop page under it, while that is an app-bar page
// gate: the page of the gate that applies
// splash: while starting
export interface AppComputed {
  dir: Direction;
  covered: Covered;
}
export interface AppEntity {
  config: AppConfig;
  state: AppState;
  computed: AppComputed;
}
export interface AppProps {
  dir: From<'computed.dir'>;
  covered: From<'computed.covered'>;
}
export interface AppSlots {
  navigation: Slot<NavigationGiven, 'config.navigation', {
    activeDeck: 'state.activeDeck';
    decks: 'config.decks';
  }>;
  deck: Slot<PageGiven, 'state.decks'>;
  under: Slot<BackdropPageGiven | null, 'state.decks'>;
  layers: Slot<LayerGiven[], 'config.layers'>;
  overlays: Slot<OverlayGiven[], 'state.overlays'>;
  splash: Slot<SplashGiven | null, 'config.launch'>;
  gate: Slot<PageGiven | null, 'config.session.gates'>;
}
export interface AppContract {
  props: AppProps;
  slots: AppSlots;
}
export interface AppSchema {
  entity: AppEntity;
  contract: AppContract;
}
export interface AppGiven extends GivenOf<AppSchema> {}
```

The types in it:

```ts
interface AppConfig {
  contractVersion: SemVer
  decks: DeckConfig[]
  layers: AnyLayerConfig[]
  startDeck: DeckId
  breakpoints: Breakpoints
  routes?: RouteTable
  persist?: PersistPolicy
  session?: SessionConfig
  shortcuts?: Shortcut[]
  launch?: SplashConfig
  locales: LocaleConfig
  prefs: PrefSpecs
  texts: Record<LocaleId, Record<TextId, string>>  // OPEN: still Records
  dataTypes: Record<DataTypeName, DataTypeConfig>
  dataHandshakes: Record<SourceRef, DataHandshakeConfig>
  navigation: NavigationConfig
  buttons: AppButtons
  pages?: Record<PageTemplateId, AnyPageConfig>  // OPEN: still a Record · the opened page's id = parent id + '/' + item id
}
```

```ts
interface AppState {
  launch: 'starting' | 'ready'
  device: Device
  prefs: Prefs
  session: SessionState
  overlays: OverlayEntry[]
  focusReturns: FocusReturn[]
  activeDeck: DeckId
  focus: DeckId | LayerId
  decks: Record<DeckId, DeckState>
  layers: Record<LayerId, LayerState>
  history: NavRecord[]                // pointer only; touch derives it
  marks: Marks
  navigation: NavigationState
}
```

#### Navigation

The bar at the bottom on a phone, the rail at the side on a wide screen.

Sits in app.

The schema:

```ts
// ── navigation
// expanded: the rail shows its labels (the bar of a narrow screen has no such form)
// labelsHidden: the bar shows its icons only (the rail has no such form)
// visible: not covered by an open sheet
// items: drawn where a form has room (the rail)
export interface NavigationNeeds {
  activeDeck: DeckId;
  decks: DeckConfig[];
}
export interface NavigationComputed {
  visible: boolean;
}
export interface NavigationEntity {
  config: NavigationConfig;
  state: NavigationState;
  statePolicy: NavigationStatePolicy;
  computed: NavigationComputed;
}
export interface NavigationProps {
  expanded: From<'state.expanded'>;
  labelsHidden: From<'state.labelsHidden'>;
  visible: From<'computed.visible'>;
}
export interface NavigationSlots {
  destinations: Slot<DestinationGiven[], 'needs.decks', { activeDeck: 'needs.activeDeck' }>;
  items: Slot<ButtonGiven[] | null, 'config.items'>;
}
export interface NavigationContract {
  props: NavigationProps;
  slots: NavigationSlots;
}
export interface NavigationSchema {
  needs: NavigationNeeds;
  entity: NavigationEntity;
  contract: NavigationContract;
}
export interface NavigationGiven extends GivenOf<NavigationSchema> {}
```

The types in it:

```ts
interface NavigationConfig {
  items: ButtonConfig[]               // buttons beside the decks (the rail's own toggle, Settings, Account)
  statePolicy: NavigationStatePolicy
}
```

```ts
interface NavigationState {
  expanded: boolean      // the rail shows its labels
  labelsHidden: boolean  // the bar shows its icons only
}
```

```ts
interface NavigationStatePolicy {
  expanded: StatePolicy<boolean>
  labelsHidden: StatePolicy<boolean>  // hides on scroll only when reactions to scrollDown / scrollUp say so
}
```

In app.json: the buttons beside the decks:

```ts
{
  items: [
    {
      kind: 'button',
      name: 'menu',
      label: { text: 'drawer.open' },
      action: { nav: { type: 'toggleNavigation' } },
      when: {
        path: '$navigation.expanded',
        equals: false
      }
    },
    {
      kind: 'button',
      name: 'menuClose',
      label: { text: 'drawer.close' },
      action: { nav: { type: 'toggleNavigation' } },
      when: {
        path: '$navigation.expanded',
        equals: true
      }
    },
    {
      kind: 'button',
      name: 'settings',
      label: { text: 'layer.settings' },
      action: {
        nav: { type: 'openLayer', layer: 'Dedede' }
      }
    },
    {
      kind: 'button',
      name: 'account',
      label: { text: 'layer.account' },
      action: {
        nav: { type: 'openLayer', layer: 'account' }
      }
    }
  ],
  statePolicy: {
    expanded: {
      default: false,
      reactions: [
        {
          on: { type: 'toggleNavigation' },
          set: 'toggle'
        }
      ]
    },
    labelsHidden: {
      default: false,
      reactions: [
        {
          on: { type: 'scrollDown' },
          set: true
        },
        {
          on: { type: 'scrollUp' },
          set: 'default'
        },
        {
          on: { type: 'scrollTop' },
          set: 'default'
        },
        {
          on: { type: 'deckSwitch' },
          set: 'default'
        },
        {
          on: { type: 'reselectDeck' },
          set: 'default'
        },
        {
          on: { type: 'open' },
          set: 'default'
        },
        {
          on: { type: 'back' },
          set: 'default'
        },
        {
          on: { type: 'setParams' },
          set: 'default'
        },
        {
          on: { type: 'toggleParam' },
          set: 'default'
        },
        {
          on: { type: 'toggleExpanded' },
          set: 'default'
        }
      ]
    }
  }
}
```

#### Destination

One of the places in it: Browse, Library, Search.

Sits in navigation.

What it can ask for:

- `switchDeck`: asks core to change `app.activeDeck`
- `reselectDeck`: asks core to change `deck.stack`

The schema:

```ts
// ── destination
export interface DestinationNeeds {
  activeDeck: DeckId;
}
export interface DestinationComputed {
  selected: boolean;
}
export interface DestinationEntity {
  config: DeckConfig;
  computed: DestinationComputed;
}
export interface DestinationProps {
  deck: From<'config.id'>;
  label: From<'config.label'>;
  selected: From<'computed.selected'>;
}
export interface DestinationIntents {
  switchDeck: SwitchDeckIntent;
  reselectDeck: ReselectDeckIntent;
}
export interface DestinationContract {
  props: DestinationProps;
  intents: DestinationIntents;
}
export interface DestinationSchema {
  needs: DestinationNeeds;
  entity: DestinationEntity;
  contract: DestinationContract;
}
export interface DestinationGiven extends GivenOf<DestinationSchema> {}
```

The types in it:

```ts
interface DeckConfig {
  id: DeckId
  label: PropValue<string>
  page: BackdropPageConfig
  linkTarget?: LinkTarget
  statePolicy: DeckStatePolicy
}
```

#### Splash

What you see while the app starts.

Sits in app.

The schema:

```ts
// ── splash
export interface SplashEntity {
  config: SplashConfig;
}
export interface SplashContract {}
export interface SplashSchema {
  entity: SplashEntity;
  contract: SplashContract;
}
export interface SplashGiven extends GivenOf<SplashSchema> {}
```

The types in it:

```ts
interface SplashConfig {
  minMs?: number
}
```

## The components

A contract says what a component is given and what it may ask for. The component itself is one JSON file in `design/components/`: what it looks like, what it is made of and how it moves. It knows no page, no song and no intent. A hire connects it to a contract.

There are 100 of them. This is all a component's file can hold, and each has only what it uses. The coloured boxes are where a hire connects it.

Drawing: What a component's file holds; what it is given and what it reports is where a hire connects it.

- component
- it starts from
- extends
- another component, copied
- picks
- settings of that one, fixed
- variant
- only its look differs from that one
- it is given
- props
- values, and slots for other components
- optional
- the props that may be left out
- it looks like
- visuals
- sizes and colours, by state
- variants
- its settings, such as size
- states
- hover, pressed, disabled, …
- stateFrom
- the prop that says its state
- statuses
- selected, busy, …
- placeholder
- its look while loading
- provides
- colours for what lies on it
- it is made of
- parts
- its pieces, and who draws each
- option
- what each of its options is drawn as
- it moves by
- motion
- its own small animations
- it reports
- events
- a tap, a scroll, …

### One of them, connected

The hire `gridCard` connects the item's contract, on the left, to the component `gridCard`, on the right. Names that match connect by themselves. What is grey, this card doesn't use.

The type, `ComponentDef`:

```ts
interface ComponentDef {
  // starts as a copy of this one: its props, look, states, motion, parts
  // and settings; what is written here is added, or wins
  extends?: ComponentName
  // a restyled version of the one it extends, which that one's code
  // draws, unless it has slots or parts of its own
  variant?: true
  // fixes a setting it inherits, which is then no longer offered
  picks?: VariantPicks
  // what its look can differ by: enabled, disabled, hover, pressed,
  // focus, … (inherited, unless listed here)
  states?: string[]
  // the prop whose value is its state (the front layer's position)
  stateFrom?: PropName
  // what it is given; a slot is a hole for other components
  props?: Record<string, PropType>
  // its settings, each with its options (gridCard's size: grid or
  // carousel); a hire picks one
  variants?: Record<string, VariantAxis>
  // what can be true of it beside its state: selected, checked, busy, …
  statuses?: StatusState[]
  // its own small animations, each a list of steps, by the visual that
  // changes or a trigger
  motion?: Record<string, Step[]>
  // the pieces it draws, and the component that draws each (null: it
  // does so itself); motion and events name them
  parts?: PartMap
  // its look while the content loads
  placeholder?: PlaceholderForm
  // as a surface: the colours for what lies on it, by role
  provides?: Record<string, VisualValue>
  // its look: each value by state or status, else its default
  visuals?: Visuals
  // props that may be left out
  optional?: string[]
  // what it reports, such as a tap or a scroll; a hire turns each into
  // an intent
  events?: FreeEventSpec[]
  // the component each of its options is drawn as (tabBar: tab)
  option?: ComponentName
}
```

A value of its look is a token, a plain number or word, or a choice between values: by a setting (`variant` and `cases`), by a condition (`if`), or by the surface it lies on (`role`).

```ts
type VisualValue = TokenRef | string | number | null | SurfaceRole | VariantCases | IfVisual | BoxSides
type Visuals = Record<string, Record<string, VisualValue>>
type BoxSides = (TokenRef | 0)[]

interface TokenRef {
  token: string
}

interface SurfaceRole {
  role: string
}

interface VariantCases {
  variant: string
  cases: Record<string, VisualValue>
}

interface IfVisual {
  if: Condition
  then: VisualValue
  else: VisualValue
}

interface VariantAxis {
  options: string[]
  default: string
}

interface PartMap {
  [part: string]: PartDrawer
}

interface FreeEventSpec {
  name: string
  payload: PropType | null
  from?: EventFrom
}
```

The whole file of `gridCard`:

What it does not write, such as how it looks when pressed, comes from `listItem`.

```ts
{
  extends: 'listItem',
  props: {
    title: 'string',
    subtitle: 'string',
    image: 'string',
    placeholder: 'boolean',
    shape: 'string',
    progress: 'number',
    badge: 'value',
    dot: 'string',
    dimmed: 'boolean',
    label: 'string'
  },
  visuals: {
    artRadius: { default: { token: 'radius.md' } },
    artRadiusCircle: { default: { token: 'radius.full' } },
    width: {
      default: {
        variant: 'size',
        cases: {
          grid: '100%',
          carousel: { token: 'grid.column.max' }
        }
      }
    },
    artInsetCircle: {
      default: [
        { token: 'space.lg' },
        { token: 'space.lg' },
        0
      ]
    },
    artFill: {
      default: { token: 'color.placeholder' }
    },
    textAlignCircle: { default: 'center' },
    bodyPad: {
      default: [
        { token: 'space.md' },
        0,
        { token: 'space.md' }
      ]
    },
    bodyGap: { default: { token: 'space.sm' } },
    titleSize: { default: { token: 'font.size.sm' } },
    titleWeight: {
      default: { token: 'font.weight.semibold' }
    },
    subSize: { default: { token: 'font.size.2xs' } },
    subColor: {
      default: { token: 'color.onSurfaceVariant' }
    },
    titleLines: { default: 2 }
  },
  variants: {
    size: {
      options: ['grid', 'carousel'],
      default: 'grid'
    }
  },
  placeholder: {
    visuals: {
      bar: {
        default: { token: 'color.placeholder' }
      },
      barStrong: {
        default: { token: 'color.placeholderStrong' }
      },
      lineHeight: { default: 10 },
      line2Height: { default: 8 },
      line2Width: { default: 40 },
      barRadius: { default: { token: 'radius.xs' } },
      padding: { default: { token: 'space.lg' } },
      gap: { default: { token: 'space.md' } },
      line2Bar: { default: 'barStrong' },
      lineWidths: { default: [70, 55, 80, 60, 75] }
    }
  },
  parts: {
    coverMarks: 'coverMarks',
    badge: 'badge',
    progressBar: 'progressBar',
    image: null,
    press: null
  }
}
```

The code that draws it is the platform's own. On the web that is `GridCard.dc.html`, which takes every size and colour from this file.

## Data

The API doesn't know what a song is. The app-config says so, and says how to get one.

Drawing: The backend's own shape is turned into a data type by a handshake.

- the backend
- in its own words
- data handshake
- where it is, what it asks for, what it gives
- in ours
- data type
- song: title, image, …

```ts
dataTypes: {
  track: {
    id: 'text',
    title: 'text',
    subtitle: 'text',
    image: 'image',
    domain: 'text',
    year: 'number',
    shape: 'text',
    opens: { kind: 'link', optional: true },
    track: { kind: 'track', optional: true },
    tracks: { kind: 'tracks', optional: true }
  }
},

dataHandshakes: {
  collection: {
    path: '/v1/collections/{id}/tracks',
    asks: { find: 'string', order: 'string' },
    gives: 'track'
  }
}
```

A list or a filter then names the handshake as its `dataSource`. There is no server yet: the mockup makes its data up. Browse’s has the shape of Auralis’s own API; the other pages’ still have to be matched to it.

Whatever stands behind the app, a server or made-up data, is one object with these methods:

```ts
interface DataSource {
  get(dataSource: SourceRef, params?: Record<string, unknown>): ContentData;
  offline?: boolean;                     // no network: what is saved is all there is
  item?(id: ItemId): ItemData | undefined;   // an item as it is now; what a page was opened from is read again through it
  send?(name: string, params?: Record<string, unknown>): Promise<void>;   // carry out a DataAction
}
```

## The player

Core decides what plays and keeps the queue. The platform makes the sound, and tells core how far it is. This is its state:

```ts
interface PlayerState {
  queue: Track[]
  index: number         // -1 = nothing
  status: PlayerStatus
  positionMs: number    // where in the track
  repeat: RepeatMode
  shuffle: boolean
  order: number[]       // the queue's indices in the order they play
  speed: number         // what a spoken track plays at
  sleep: SleepMode
  sleepMs: number       // the timer's chosen length; 0 without one
  sleepMinutes: number  // what is left of it, rounded up; 0 without one
}
```

It has its own intents. A button sends one through a `PlayerAction`.

- `playQueue`: play these tracks, from this one and this moment
- `enqueue`: add tracks at the end, or right after the current one
- `play`, `pause`, `toggle`: start and stop
- `next`, `previous`: the track after or before
- `playIndex`: jump to a track in the queue
- `move`: drag a track to another place
- `moveNext`: make a track in the queue the next one
- `remove`, `clearNext`: take out one track, or all that is to come
- `undoRemove`: put back what was just taken out
- `seek`, `seekBy`: go to a moment, or some seconds back or forward
- `setSpeed`: how fast books and podcasts play
- `setSleep`: stop after a while, or when the track ends
- `setRepeat`, `cycleRepeat`: repeat nothing, everything or one track
- `setShuffle`, `toggleShuffle`: play in a mixed order

## Animations

Animations are in no contract. When the state changes, core says which field changed, from what to what, and which intent did it. `design/choreography.json` has a rule for the changes that move something.

- **Tween** a value goes from one to another
- **Travel** a piece moves to another place
- **Swap** one thing goes, another comes
- **Reveal** a shape opens over something
- **Keep** a thing looks as it did until another step gets somewhere

Every animation is made of these five. A rule is a list of them, called steps. These are the main steps of the rule for opening an album:

Drawing: Opening an album: the content swaps, the front layer tweens and the cover travels, all starting together.

- the page’s content
- swap, 300 ms
- old fades out
- new fades in
- the front layer
- tween, 250 ms
- slides to its new height
- the cover
- travel, 300 ms
- flies to its new place
- the tap
- 300 ms later

A step names a **piece**: a contract's slot, or a part that a component says it draws. This is the front layer's step in the drawing. `$ms` is filled in by the rule that uses it.

```ts
{
  do: 'tween',
  piece: 'frontLayer',
  props: { top: {} },
  clock: {
    clock: 'time',
    ms: '$ms',
    easing: { token: 'motion.easing.standard' }
  }
}
```

`top` is empty on purpose. With no start given, a piece moves from where it is on screen. With no end, it goes to where the change puts it. So one step works both ways, and a move that gets cut short carries on from there.

A component's own small animations, such as a button's ripple or the line under a tab, are steps too. They sit in the component's file in `design/components/`.

The web has one player for all of this, `platforms/web/steps.js`. Another platform needs its own player, and can use the same rules.

## To judge

Places where the shape works but could be wrong.

- **Needs get passed on.** A header hands its items the page's params even when none of them uses any. It is honest about where things come from, but it adds lines.
- **Two ways to change a list.** Tapping the back layer goes through a reaction you can read in the app-config. Opening a More doesn't: core adds it to `openMore` itself.
