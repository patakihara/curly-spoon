# Backdrop Nav: the API

This repo holds a music app, written down once and completely: what it has, how it behaves, how it looks and how it moves. Each has its own place, so one can change without touching the others.

The finished app is meant to run directly on these files. The app and its look both matter, though either could in principle be swapped. For another device, such as Android, almost the only new code is the code that draws. The rest is what only the device can do, such as making the sound.

The `.dc.html` files are sketches, to be replaced one day. Each is the half of a component that draws it on the web.

This page says how things should be. `docs/not-yet.md` lists where the repo isn't there yet.

Every thing on screen has a schema. It says what the thing is made of, and the one part of it that a component gets to see: its contract. Core fills the contracts, components draw them, and neither knows anything else about the other.

## Draft: how it all works together

**A draft, not built. Sofia hasn't agreed to it yet.** Everything below this section still describes what the repo has. The draft and its tests are in `docs/draft/`.

### The parts

- **The app-config** says what there is: pages, and the objects on them.
- **A schema** says what an object has: config, data, state, computed and needs.
- **Its contract** follows from that by rules. It says what is shown, which children there are, and what can be asked for.
- **A bare component** is a tree of basic pieces, such as a row, a text and an image. It knows nothing of the app.
- **An app component** is a small tree of bare components that fulfils one contract. It was called a hire.
- **The defaults** name one app component for each contract.

### How a screen gets drawn

1. Start with an object, such as Library's header.
2. Find its app component. Does the tree around it name one? Otherwise, take the default.
3. Its bare component is drawn, with what the contract gives.
4. Do the same for each of its children.

That is all of it. Nothing further out is ever read.

### An app component

This one fulfils the contract of a header. `contract` is the one it fulfils and `bareComponent` is what draws it. What has the same name on both sides connects by itself.

```ts
"deckHeader": {
  "contract": "header",
  "bareComponent": "backHeader",
  "scroll": "scroll",
  "start": [ "menu" ],
  "middle": [ "search" ],
  "title": [ "tab" ],
  "end": [ "rest" ],
  "items": { "search": "searchButton", "tab": "tabTitle" }
}
```

`start`, `middle`, `title` and `end` are the bare component's slots, and they say which children go there. `rest` is every child that has no place yet.

### The types of an app component

Written here without their generics. The full ones are in `docs/draft/ideas/hires/types.ts`, and all 116 app components are checked against them. One doesn't pass: it uses one name for two things.

```ts
// what draws an object
type AppComponent = Tree | Like | Choice

interface Tree {
  contract: ContractName
  bareComponent: BareComponentName
  // then any part of the bare component
  [prop]:  '$title' | { words: TextId }
         | { first: '$text', else: TextId }
  [slot]:  (ItemName | 'rest')[] | Use
  [event]: IntentName
         | { send: IntentName, apply: true }
  // and any child of the contract
  [child]: ForChild
}

// the same as another, except for what it says here
interface Like {
  like: AppComponentName
  bareComponent?: BareComponentName
  [any part or child]: … | null
}

// one of several, by a value
interface Choice {
  contract?: ContractName
  by: 'width' | '$type' | '$name' | …
  is: { [value]: Use }
}

// by name, or written in place
type Use = AppComponentName | AppComponent

// for all of them, by a value, or by name
type ForChild = Use
  | { by: …, is: { [value]: ForChild } }
  | { [item name]: Use }
```

### Exceptions

An exception is an app component naming another one for one of its own children. In the one above, `items` does that: `search` gets `searchButton`, where other buttons get their default, `iconAction`.

Some exceptions depend on a value, such as how wide the screen is or what sort of control it is. They all look the same:

```ts
"nav": {
  "contract": "navigation",
  "by": "width",
  "is": { "narrow": "navBar", "wide": "navRail" }
}
```

A page that differs is an app component that is like another one. Library differs in one thing, how you pick the sort order:

```ts
"library": {
  "like": "deck",
  "back": {
    "like": "backLayer",
    "panel": { "like": "panelRow", "controls": { "sort": "dropdown" } }
  }
}
```

### A contract follows from its schema

**Being thought over again.** The rules needed exceptions, such as `inner`, and Sofia turned those down. Which objects there are at all is open too.

Nobody writes a contract. You write what an object has, and five rules give its contract. This is all there is to write for a front header:

```ts
interface FrontHeaderSchema {
  config: FrontHeaderConfig
  needs: FrontHeaderNeeds
}
interface FrontHeaderConfig {
  title: Words
  items: HeaderItemConfig[]
}
interface FrontHeaderNeeds {
  expanded: By<boolean, 'toggleExpanded'>
}
```

And this comes out:

```ts
props:    title, expanded
children: items
may ask:  toggleExpanded
```

The rules:

1. A value becomes a prop, with the same name.
2. Another object, or a list of them, becomes a child.
3. An action must be something you can press.
4. A value that can be changed says by which intents, once. Whoever has the value may ask for them. That is the `By` above.
5. Two parts stay out of the contract: `inner` is core's own, and `offers` is for the objects inside this one.

So a schema has two new parts, `inner` and `offers`. What only core reads goes in `inner`, such as when a button shows. Here is a button:

```ts
interface ButtonSchema {
  config: ButtonConfig
  inner: ButtonInner
}
interface ButtonConfig {
  label: Words
  text?: Words
  checked?: Flag
  action: Actions
}
interface ButtonInner {
  config: { kind: 'button', name: ItemName, when?: Condition }
}
```

In `app-config.json` they stand together, as they do today.

### What a schema must have

- Each state has a policy of the same name.
- Each need is offered by something around the object.
- One name means one thing. If both the data and core have a `title`, core's is the same title, put into words.
- A place for a page takes anything that has what a page must have. There is no list of kinds.

### A contract is fulfilled whole

A bare component must take everything that is the object's own, if it is there. `subtitle?` means that a song may have none. If it has one, the bare component must take it.

Only a need may be left out, because it isn't the object's own. That is why a card can have no menu button: the menu belongs to the list, and a song only finds it there. With this, `item` stays one contract.

### Needs stay, but nobody passes them on

A need is something an object uses but doesn't own. A front header needs to know whether the back layer is open. Today every holder has to hand it down, even one that never uses it. In this draft, core finds it in the nearest object around that offers it. Here that is the backdrop page.

**Being thought over again.** Sofia: if something is needed that doesn't come from an ancestor, the schemas aren't written well. Two values are like that today: whether the back layer is open, which the front layer needs, and what is in the list, which the header above it needs. Both should belong to the page.

### Children, and when they need a slot

A child is another object that belongs to this one. For 30 of the 49 kinds of children, the config holds it. The others come from the backend or from core, such as the songs of a list, or stand in another object's config.

A child's contract can be filled in two ways: by an app component of its own, which goes in a slot, or by the same bare component, without a slot. The little player does both. The song is a child of its header, and the little player shows its title and picture itself. The buttons go in a slot.

```ts
"littlePlayer": {
  "contract": "header",
  "bareComponent": "nowPlaying",
  "with": { "detail": { "title": "$title", "subtitle": "$subtitle", "image": "$image" } },
  "controls": [ "rest" ],
  "open": "sheetLayer.openLayer"
}
```

- **Without a slot**, when there is only one, and it is just words or a picture.
- **With a slot**, when there can be many or of different kinds, when it is also drawn elsewhere, or when it is pressed.

### A bare component

This is `backHeader`, whole. `$` is something it is given, `@` is a value of its look.

```ts
"backHeader": {
  "stack": [
    {
      "row": [
        {
          "row": [ { "slot": "start", "wear": { "fill": "@buttonFill" } } ],
          "grow": 1,
          "minWidth": 48
        },
        { "slot": "middle", "width": "@middleMaxWidth", "shrink": true },
        {
          "row": [ { "slot": "end", "wear": { "fill": "@buttonFill" } } ],
          "grow": 1,
          "minWidth": 48,
          "justify": "end"
        }
      ],
      "gap": "@gap",
      "pad": "@padding",
      "align": "center"
    },
    { "row": [ { "slot": "title" } ], "pad": "@padding", "align": "center" }
  ],
  "height": { "from": "@expandedHeight", "to": "@height", "at": "$progress" },
  "color": "@ink"
}
```

### What was tried

- **The app components** were written for the whole app: 116 of them, in 175 lines. For all 28,050 objects drawn on every kind of screen, they pick the same bare component, settings and places as today. The choices were compared. Nothing was drawn from them yet.
- **Repeating:** with each page written out whole, 114 of 275 entries would say again what another page says.
- **Contracts by rules:** a copy of the whole app ran on them. All 10,454 objects in 58 screens were the same as today, and 33 pictures didn't differ by a pixel. There, 92 of today's 93 props came out by themselves, and the last one only has another name.
- **Less to write:** in that copy the schemas went from 448 lines to 35, plus about 60 for the rules and for marking what is core's own. A new field is written in one place. The copy marks core's own fields on their types. The form shown above was only tried as types, for all 29 contracts.
- **Whole contracts:** 29 app components still leave out 36 things. Some are real mistakes, such as tiles that draw artists as squares.
- **Needs:** in the same copy nothing is handed down any more.
- **The little player** was drawn without a slot for its song, and looks the same.
- **Bare components as trees:** Library and Now playing were drawn from them earlier, and looked and moved nearly as today.

### Undecided

- The 36 things left out: which to fix, and which to move to `inner`.
- 33 app components only swap one bare component for another. They could go if a slot could name a bare component directly.
- Where icons belong.

Each of these was tried on its own, not yet all together.

## The files

Five folders, each with one job.

### `api/` The rules

What can exist and what shape it has. No app in it, no colours, no code that runs the app.

- `contracts.js`: every schema
- `api.d.ts`: the same in TypeScript, with every other type
- `invariants.js`: checks any app must pass
- `composition-rules.js`: checks that the hires fit the app and the contracts
- `gen-contracts.js`: writes the schemas into api.d.ts

### `app/` This app

Which pages there are, what is on them, and which component draws each thing.

- `app-config.json`: the app-config: pages, items, the buttons and state policies that are the same everywhere, data types, data handshakes
- `hires/`: one folder per hire: a component, and the contract it fills
- `composition.json`: which hire goes where
- `texts/`: every word, per language
- `load-app.js`: loads all of these
- `fake-backend.js`: the made-up backend, with catalog.js, auralis/ and art/ behind it

### `core/` The engine

Reads the app-config, keeps the state, answers intents, fills the contracts. It never draws.

- `navigation.js`: the state, and what changes it
- `contracts.js`: fills every contract
- `layout.js`: works out sizes and places
- `player.js`: the queue, speed and sleep timer
- `compose.js`: finds the hire that draws a thing
- `interaction.js`: hover, press, focus and busy
- `config.js`: puts back what app-config.json says only once, such as the buttons that are the same everywhere

### `design/` The look and the motion

The components, as data. It knows nothing of this app.

- `design.json`: what there is to load: the name of every component, where the tokens and the animations are, and which sizes grow with larger text
- `tokens.json`: colours, sizes, times
- `components/`: one folder per component
- `choreography.json`: which change plays which animation
- `texts/`: the words components bring themselves, per language
- `assets/`: the fonts and the logo
- `load.js`: loads all of these
- `build.js`: writes the tokens for each platform, and the types; write-generated.mjs runs it
- `checks.js`: checks that no colour or size is written by hand
- `overrides.js`: saves the edits you make in the mockup artifact

### `platforms/` What makes it run somewhere

Only the web so far.

- `web/`: draws the components in a browser, and plays the animations
- `web.json`: which components the web has
- `lint-web.js`: checks that the web code holds no colour or size of its own

## How they connect

Core sits in the middle. The app-config and the backend tell it what there is, and the contract is where it meets the components. So the app or the look can be swapped without the other noticing.

Drawing: The app-config and the backend feed core; core and a component meet at the contract; a component is its JSON and the code that draws it.

- app-config
- app/app-config.json
- the backend
- songs, albums, options
- pages, state policies
- a data handshake
- core
- keeps the state, decides what an intent does
- props and slots
- intents
- the contract
- the only thing that crosses
- a hire: which name is which
- composition: which hire goes where
- a component
- its JSON
- look and pieces
- its drawing code
- arrangement,
- own behaviour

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

A slot's button is a field of the same name in the config, such as `disclosure` or `retry`. One that is the same everywhere may be left out there: core then puts in app-config.json's one from `buttons` when it reads the config, so the slot always has its button. Anywhere else, `{ kind: 'shared', name: 'back' }` stands for the one of that name. Where a button is offered only sometimes, its slot says while what.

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

Most pages behave alike, so the policies they share stand once in the app-config, under `statePolicies`. A page writes only what is its own: Library says that pressing the open tab reveals its back layer, and leaves out the rest. Core puts the rest there when the app loads.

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

A button's `action` is one of these, or a list of them that runs in order. `Written` means that any value in the intent may be a bind, such as `{ bind: '$item.index' }`, which is read when the button is pressed.

```ts
// change something in the app: open a page, switch tabs, show a menu
interface NavAction {
  nav: Written<Intent>
}

// ask the player: play, skip, add to the queue
interface PlayerAction {
  player: Written<PlayerIntent>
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

// say something at the bottom of the screen for a moment
interface MessageAction {
  message: PropValue<string>
  button?: ButtonConfig
}
```

The types around them:

```ts
// a list runs in order (e.g. play, then open Now playing); available
// iff every member is
type Actions = Action | Action[]

// null = not implemented
type Action = NavAction | PlayerAction | ShellAction | DataAction | MessageAction | null

// origin left out: where the button is
type Written<I> = I extends { origin: Origin } ?
    WrittenFields<Omit<I, 'origin'>> & { origin?: Origin } : I extends
    unknown ? WrittenFields<I> : never

type WrittenFields<I> = { [K in keyof I]: K extends 'type' |
    'overlay' | 'sentBy' ? I[K] : WrittenValue<I[K]> }

type WrittenValue<T> = T | Bind | (T extends readonly (infer U)[] ?
    (U | Bind)[] : T extends Record<string, ParamValue> ? Record<string,
    ParamValue | Bind> : never)
```

`DataAction` is how the app asks the backend for something. This is “Remove” on a failed request: it asks, and then shows a message with Undo.

```ts
{
  data: 'removeRequest',
  params: { id: { bind: '$item.id' } },
  // "Request removed", with Undo
  done: { message: { text: 'menu.requestRemoved' }, button: { … } },
  // "That did not work"
  failed: { message: { text: 'common.actionFailed' } }
}
```

## The app-config

One file, `app/app-config.json`, says what is in this app. This is everything that can be written in it. The examples are Library’s where it has one.

### What is in it

- `contractVersion`: the version of this API it was written for
- `decks`: the main places of the app: Browse, Library, Search. Each starts at one page
- `layers`: what opens over the whole app: Now playing, the menu, Settings, Account
- `startDeck`: the deck the app starts on
- `breakpoints`: when a screen counts as wide
- `routes`: the address of each deck and layer in the browser
- `persist`: what is kept when the app is closed
- `session`: the pages that come first: signing in, getting started
- `shortcuts`: keys on a keyboard
- `launch`: how long the splash stays, at the least
- `locales`: the languages, and which way each is read
- `prefs`: the settings a person can change
- `texts`: every word, per language. It has files of its own, in app/texts/
- `dataTypes`: the kinds of things the backend has: song, person, album
- `dataHandshakes`: where the backend has them, and what to ask
- `navigation`: the buttons beside the decks, and how the bar and the rail behave
- `buttons`: the buttons that are the same everywhere, each written once
- `statePolicies`: the state policies most pages share
- `messages`: how long a short message stays
- `pages`: the pages that are opened from something in a list, such as an album. Each is written once and used for every album

The type of the whole file:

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
  texts: Record<LocaleId, Record<TextId, string>>  // still Records
  dataTypes: Record<DataTypeName, DataTypeConfig>
  dataHandshakes: Record<SourceRef, DataHandshakeConfig>
  navigation: NavigationConfig
  buttons: AppButtons
  statePolicies: SharedStatePolicies
  messages: MessageTimes
  // still a Record · the opened page's id = parent id + '/' + item id
  pages?: Record<PageTemplateId, AnyPageConfig>
}
```

### What a thing is: kind

Each item, page, layer and overlay says which of the objects it is, in its `kind`. That decides what else can be written in it, and which contract it gets. Library’s search bar is a button:

```ts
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
}
```

- items: each is the object of that name: `button`, `text`, `logo`, `switch`, `find`, `detail`, `seek`, `paramControl`
- pages: `backdrop`: backdrop page, `appBar`: app-bar page
- layers: `sheet`: sheet layer, `drawer`: drawer layer, `fullscreen`: fullscreen layer
- overlays: `dialog`, `menu` and `snackbar` are all an overlay; a snackbar is a short message at the bottom

An `appBar` page that has a sheet inside is a player page.

`shared` is no object. `{ kind: 'shared', name: 'menu' }` stands for the button called `menu` under `buttons`. What is written beside it replaces what that button says itself.

An item’s `name` tells it apart from the others in its list. Composition may use it to choose a hire for just that one.

The types:

```ts
type HeaderItemConfig = ButtonConfig | LogoConfig | TextConfig |
    SwitchConfig | FindConfig | ParamItemConfig | SharedButtonConfig

type BodyItemConfig = ButtonConfig | TextConfig | DetailItemConfig |
    SeekConfig | SharedButtonConfig

interface SharedButtonConfig {
  kind: 'shared'
  name: keyof AppButtons
  placeholder?: PropValue<string>
  label?: PropValue<string>
  text?: PropValue<string>
  checked?: PropValue<boolean>
  when?: Condition
}

// a control for a page param in the header itself (Search's field)
interface ParamItemConfig {
  kind: 'paramControl'
  name: ItemName
  bind: ParamName
  when?: Condition
}

interface DetailItemConfig {
  kind: 'detail'
  name: ItemName
  detail: DetailConfig
  when?: Condition
}

interface AppButtons {
  // a content's empty, failed or offline state, where loading again is
  // offered
  retry: ButtonConfig
  // the menu of one thing: a list's row ('$item' its item), a page's
  // header ('$item' what opened it)
  more: ButtonConfig
  // the handle of a list's movable row ('$item' its item); its action is
  // the list's onMove
  move: ButtonConfig
  disclosure: ButtonConfig     // every front header's
  // a header's local search over the page's content
  find: FindConfig
  openFind: ButtonConfig       // a local search, closed
  closeFind: ButtonConfig      // and its field
  // a param control with a More (the param: $here.param)
  openMore: ButtonConfig
  closeMore: ButtonConfig      // the open More
  // a param-control row holding a pending value (the params:
  // $here.params)
  applyParams: ButtonConfig
  discardParams: ButtonConfig  // and its cancel
  dismiss: ButtonConfig        // a message that offers nothing else
  back: ButtonConfig           // a page's, back to the one before
  close: ButtonConfig          // the same as an ✕
  menu: ButtonConfig           // opens the menu, on a compact screen
  // opens the account; closes the back layer while that is revealed
  account: ButtonConfig
  playPause: ButtonConfig
  next: ButtonConfig
  forward: ButtonConfig        // some seconds on, in something spoken
  // an opened page's: what opened it. Where it shows, the page says
  // (when)
  playNow: ButtonConfig
  playNext: ButtonConfig
  playLast: ButtonConfig
  request: ButtonConfig        // asks for something that isn't there yet
  sleepTimes: ButtonConfig[]   // the sleep timer's choices
}

type OverlayKind = 'dialog' | 'menu' | 'snackbar'

type OverlayHistory = 'transient' | 'ignore'

interface DialogTexts {
  title?: PropValue<string>
  body?: PropValue<string>
}

interface SnackbarTexts {
  text?: PropValue<string>
}
```

### A value that can change: bind, text, derived, if

Most values can be written plainly, or as a rule that core answers again and again. There are four rules.

**text** names words from `app/texts/`, so that they can be in any language. `args` are what is filled into them. This is the title of Library’s front layer, “Your albums (24)” for example:

```ts
{
  text: 'library.header',
  args: {
    tab: { bind: 'params.tab' },
    kind: { bind: 'params.kind' },
    count: { derived: 'total' }
  }
}
```

**bind** takes the value from somewhere, such as `{ bind: 'params.tab' }`: whichever tab is chosen. The words after it are a path:

- `params.tab`: a param of the page: which tab is chosen
- `pending.q`: the same, but with what is typed and not applied yet
- `back.expanded`: a state field of the page: whether its back layer is revealed
- `$item.title`: the item it is about, such as the row whose menu is open
- `$opener.id`: the item that opened this page, such as the album
- `$player.current.title`: the player: the song that is playing
- `$prefs.skipSeconds`: a setting
- `$content.empty`: the page’s list: whether it has nothing in it
- `$marks.subscribed`: a set of items the person keeps
- `$navigation.expanded`: the rail: whether it shows its labels
- `$value`: the value just chosen in a control
- `$here.page`: where a shared button sits: its page, its param

**derived** is something core works out. `of` says of what, where it needs to know:

- `deckName`: the name of the open deck
- `pageTitle`: the title of the page
- `contentSummary`: how many items are listed, in words
- `total`: how many items are listed, as a number
- `count`: how long a list is
- `summary`: the chosen option of a param, in words: “Music”
- `changed`: whether a param differs from its default
- `filters`: how many filters are on
- `scrolled`: whether the page is scrolled down

**if** chooses between two values by a condition. This is what the filter for the year is called:

```ts
{
  if: { path: 'params.tab', equals: 'music' },
  then: { text: 'library.year' },
  else: { text: 'library.when' }
}
```

The types:

```ts
type PropValue<T = string | number | boolean | null> = T | Bind |
    Derived | (string extends T ? TextRef : never) | IfValue<T>

interface Bind {
  bind: StatePath
}

// ICU MessageFormat subset
interface TextRef {
  text: TextId
  args?: Record<string, PropValue>
}

interface Derived {
  derived: DerivedId
  of?: StatePath
}

interface IfValue<T = string | number | boolean | null> {
  if: Condition
  then: PropValue<T>
  else: PropValue<T>
}

interface IfActions {
  if: Condition
  then: Actions
  else: Actions
}

type Title = string | TitleFromItem | TextRef

// a template's title: the opening item's field (default 'title')
interface TitleFromItem {
  from: 'item'
  field?: string
}
```

### When something shows: conditions

A condition is a test on something in the app. `when` says that a thing shows only while its condition holds. This is Library’s “Sort by”, which shows unless the tab is Requests:

```ts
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
}
```

And its genres, which need three things at once:

```ts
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
}
```

These are the tests there are:

- `{ path: 'params.tab', equals: 'requests' }`: what is at a path is this value
- `{ path: '$marks.subscribed', includes: { bind: '$item.id' } }`: the list at a path has this in it
- `{ derived: 'changed', of: 'params.genre', equals: true }`: something core works out is this
- `{ env: 'layout', equals: 'wide' }`: the device or the screen is like this
- `{ player: 'status', equals: 'idle' }`: the player is like this
- `{ player: 'queue', of: '$opener.tracks', equals: 'contains' }`: the queue has all of these songs (contains), lacks some (absent) or is empty (empty)
- `{ layer: 'nowPlaying', open: true }`: a layer is open, or not
- `{ not: … }`: the condition in it does not hold
- `{ all: [ … ] }`: every condition in it holds
- `{ any: [ … ] }`: at least one of them holds

An item whose `when` doesn’t hold is hidden but still there, so it can fade in and out.

The types:

```ts
type Condition = PathEquals | PathIncludes | EnvEquals |
    DerivedEquals | PlayerIs | LayerOpen | Not | All | Any

// deep equality; page paths must lie in a field the state policy
// declares
interface PathEquals {
  path: StatePath
  equals: unknown
}

// the list at path contains the value
interface PathIncludes {
  path: StatePath
  includes: unknown
}

interface DerivedEquals {
  derived: DerivedId
  of?: StatePath
  equals: unknown
}

// 'compact' | 'wide' · boolean · 'none' | 'beside' | 'over' ·
// Direction
interface EnvEquals {
  env: 'layout' | 'touch' | 'sheet' | 'dir'
  equals: unknown
}

// queue: QueueRelation of the tracks at `of`
interface PlayerIs {
  player: 'status' | 'queue' | 'shuffle' | 'repeat' | 'speed' | 'sleep' | 'sleepMs'
  of?: StatePath
  equals: unknown
}

// is the layer open (e.g. the rail hamburger toggles)
interface LayerOpen {
  layer: LayerId
  open: boolean
}

interface Not {
  not: Condition
}

interface All {
  all: Condition[]
}

interface Any {
  any: Condition[]
}
```

### What you can set on a page: params

A **param** is one thing you can set on a page: the chosen tab, the genres, the sort order, what you typed. It is written in three places, each with its own job:

- the page’s `params`: what it is: its type, its options, what it is called
- its state policy: its value to begin with, and what changes it
- a param control: where on the page you set it. It names the param: `{ bind: 'sort' }`

The value itself is in the page’s state. This is the sort order in Library, in all three:

```ts
params: {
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
  }
},

statePolicy: {
  params: {
    sort: {
      default: 'name',
      scope: 'params.tab'
    }
  }
},

back: {
  panel: [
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
    }
  ]
}
```

A param is one of these types:

- `choice`: one of its options: a tab, the sort order
- `choices`: any number of its options: genres
- `text`: words you type: a search
- `flag`: on or off: only what is downloaded
- `number`: a number, or from one to another: years
- `date`: a day, or from one to another

When a param changes, core asks the backend for the list again with the new values. One with `data: false` is only about the look, such as grid or list, and isn’t sent.

With `scope: 'params.tab'`, as above, each tab keeps a value of its own: Music can be sorted by name and Podcasts by year.

With `apply: 'onApply'` a new value waits until it is applied. Until then it is **pending**. Library’s range of years waits for its Apply button, and Search waits until you have finished typing.

Options are either written out, or asked from the backend: `{ dataSource: 'options:library.genre' }`.

Everything a param can say:

```ts
interface ParamSpec {
  type: ParamType
  // what the param is called ("Genre"); may switch by state · design
  // decides whether a control draws it
  label?: PropValue<string>
  placeholder?: PropValue<string>  // a hint while it is empty ("Search anything")
  apply?: ParamApply              // default 'immediate'
  options?: Source<ParamOption[]>  // choice / choices, in order
  // ordered siblings → its change carries a direction
  axis?: boolean
  motion?: ParamMotion            // default 'default'
  range?: boolean                 // number / date: [from, to]
  min?: number
  max?: number
  step?: number
  url?: boolean                   // default false
  // pushFirst: leaving the default adds a history entry; back returns to
  // the default
  history?: 'replace' | 'pushFirst'
  // passed to the content dataSource; default true
  data?: boolean
  // narrows what is shown: counted by the derived 'filters' while off
  // its default
  filter?: boolean
  // a line saying what it does, under a switch's label
  description?: PropValue<string>
  // while its value is null (its policy's default), that preference's
  // value
  defaultPref?: PrefName
}

interface ParamOption {
  value: string
  label: TextRef | string
  // offered only while it holds; chosen and then gone, the default
  // counts
  when?: Condition
}

type ParamType = 'choice' | 'choices' | 'text' | 'flag' | 'number' | 'date'

type ParamValue = string | string[] | boolean | number | NumberRange | DateRange | null

type NumberRange = [number, number]

type DateRange = [string, string]

type ParamApply =
  | 'immediate'                          // a change applies at once
  | 'onApply'   // a change waits in the page's pending values until applyParams (search while typing; an Apply button)

// picks a page.params choreography rule by its motion: 'slide',
// 'swap', 'default'
type ParamMotion = string

type Params = Record<ParamName, ParamSpec>

type Source<T> = T | DataSourceRef

interface DataSourceRef {
  dataSource: SourceRef
  params?: Record<string, PropValue>
}
```

### Settings: prefs

A **pref** is a setting of the whole app, such as the theme or how fast books play. It is written as a param is, with its `default` beside it:

```ts
prefs: {
  libraryView: {
    type: 'choice',
    label: { text: 'pref.libraryView' },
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
    default: 'grid'
  }
}
```

A control shows one with `{ pref: 'theme' }`, where one for a param says `bind`. Any value can read one: `{ bind: '$prefs.skipSeconds' }`. And a param can start from one: Library’s `view` has `defaultPref: 'libraryView'`.

Four of them every app has, because core uses them itself: `theme`, `textScale`, `locale` and `reducedMotion`.

The types:

```ts
interface PrefSpecs {
  reducedMotion: PrefSpec
  theme: PrefSpec
  textScale: PrefSpec
  locale: PrefSpec
  [name: string]: PrefSpec  // the app's own
}

interface PrefSpec extends ParamSpec {
  default: ParamValue
}

interface Prefs {
  reducedMotion: boolean
  theme: Theme
  // multiplies every font size and line height; what holds text grows
  // with it
  textScale: number
  locale: LocaleId
  [name: string]: ParamValue  // the app's own (AppConfig.prefs)
}

// system: what the device asks for
type Theme = 'light' | 'dark' | 'system'
```

### What changes a state field: state policies

How something changes says what a state policy is: a default, and reactions. A reaction waits for one of two things. The first is an intent, which someone sent. It can be narrowed by what is in it, such as `{ type: 'scroll', surface: 'panel' }`. The second is something that happened:

- `return`: you came back to the page
- `reselect`: the open deck was pressed again, at its first page
- `scrollTop`: the list is back at its top
- `scrollDown`: the list was scrolled down
- `scrollUp`: the list was scrolled up
- `conceal`: the back layer was covered again
- `paramChange`: a param changed. With a name: only that one
- `paramReselect`: the option already chosen was pressed again
- `paramPending`: something was typed or picked that waits to be applied
- `baseSwitch`: another deck or a layer was opened
- `deckSwitch`: another deck was opened
- `layerOpen`: a layer was opened

Then `set` says what the field becomes: a value, `'default'`, `'toggle'` for the opposite, or something the intent brought. This keeps how far Library’s panel is scrolled:

```ts
{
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
  ]
}
```

A stack of pages has a policy too. All it can do is go back to its first page.

The types:

```ts
interface StatePolicy<T> {
  default: T
  // left out: nothing changes it but its own intents
  reactions?: Reaction<T>[]
  scope?: StatePath | null
}

interface Reaction<T> {
  on: LifecycleEvent | IntentMatch
  set: T | 'default' | 'toggle' | FromIntent
  side?: SideMode
}

interface LifecycleEvent {
  type:
    | 'return'
    | 'reselect'                         // the active deck's nav item, at its base page
    | 'scrollTop'                        // the content scrolled back to 0
    | 'scrollDown' | 'scrollUp'          // the content scrolled that way
    | 'conceal'                          // the back layer was concealed, however that came about
    | 'paramChange' | 'paramReselect'    // name: only this param's
    | 'paramPending'                     // a value was typed or picked that waits to be applied; name: only this param's
    | 'baseSwitch'                       // either of the next two
    | 'deckSwitch' | 'layerOpen';
  name?: ParamName;
}

type IntentMatch = { [T in Intent['type']]: { type: T } &
    Partial<Omit<Extract<Intent, { type: T }>, 'type' | 'sentBy'>>
    }[Intent['type']]

// the value of that field of the intent
interface FromIntent {
  use: string
}

interface StackPolicy {
  reactions: StackReaction[]
}

interface StackReaction {
  on: LifecycleEvent | IntentMatch
  set: 'default'
}

interface SharedStatePolicies {
  back: BackLayerStatePolicy     // a back layer's
  front: FrontLayerStatePolicy   // a front layer's
  appBar: AppBarPageStatePolicy  // an app-bar page's
  find: FindStatePolicy          // a page's whose header has a find
}

// what every page's state policy may hold
interface PageStatePolicy {
  params?: ParamStatePolicies
}

interface BackdropPageOwnPolicy extends PageStatePolicy {
  back?: Partial<BackLayerStatePolicy>
  front?: Partial<FrontLayerStatePolicy>
}

type AppBarPageOwnPolicy = Partial<AppBarPageStatePolicy>

interface PlayerPageOwnPolicy extends PageStatePolicy, Partial<AppBarPageStatePolicy> {
  sheet: PageSheetStatePolicy
}

// still a Record
type ParamStatePolicies = Record<ParamName, StatePolicy<ParamValue>>

// mirrors FindState (e.g. both go back to their default on scrollTop)
interface FindStatePolicy {
  opened: StatePolicy<boolean>
  closed: StatePolicy<boolean>
}

// left out: its stack stays as it is
interface DeckStatePolicy {
  stack: StackPolicy
}

type SideMode = 'beside' | 'modal' | 'auto'
```

### What can be asked for: intents

A button’s `nav` is one of these. So is what a component sends, and what a shortcut does.

- `open`: open an item’s page
- `openLayerPage`: open a page inside a layer, such as Playback in Settings
- `back`: go back, as the phone’s own back does
- `up`: the back arrow in the app: leave this page for the one under it
- `switchDeck`: go to another deck
- `reselectDeck`: the deck you are on was pressed again
- `setParams`: give params a value
- `toggleParam`: add or take away one option of a param
- `resetParams`: put params back to their default
- `applyParams`: apply the values that wait
- `discardParams`: drop the values that wait
- `editParam`: the text cursor came into a field, or left it
- `setExpanded`: reveal or cover the back layer, or open or close a page’s sheet
- `toggleExpanded`: the same, but the opposite of how it is now
- `scroll`: something was scrolled to here
- `toggleNavigation`: show or hide the rail’s labels
- `openLayer`: open a layer
- `closeLayer`: close a layer
- `focus`: this deck or layer is the one in use now
- `setDevice`: the screen changed: its size, or touch
- `setPrefs`: change settings
- `openOverlay`: show a dialog, a menu or a message
- `retry`: load a list again
- `closeOverlay`: close a dialog, a menu or a message
- `session`: signed in, signed out, or done with getting started
- `navigateUrl`: go to an address
- `restore`: put back what was kept when the app was closed
- `launched`: the app has started: the splash can go
- `openFind`: open the search within a page
- `closeFind`: close the search within a page
- `openMore`: show all options of a control
- `closeMore`: close the list of all options
- `toggleMark`: add an item to a set the person keeps, or take it out
- `setFollow`: let the lyrics follow the song again, or stop

The player has intents of its own.

What each of them holds:

```ts
type Intent =
  | OpenIntent | OpenLayerPageIntent | BackIntent | UpIntent | SwitchDeckIntent | ReselectDeckIntent
  | SetParamsIntent | ToggleParamIntent | ResetParamsIntent | ApplyParamsIntent | DiscardParamsIntent | EditParamIntent | SetExpandedIntent | ToggleExpandedIntent | ScrollIntent
  | ToggleNavigationIntent | OpenLayerIntent | CloseLayerIntent | FocusIntent | SetDeviceIntent | SetPrefsIntent
  | OpenOverlayIntent | RetryIntent | CloseOverlayIntent | SessionIntent | NavigateUrlIntent | RestoreIntent | LaunchedIntent
  | OpenFindIntent | CloseFindIntent | OpenMoreIntent | CloseMoreIntent | ToggleMarkIntent | SetFollowIntent

// origin: which stack the page goes on (not who sent it: sentBy)
interface OpenIntent {
  type: 'open'
  item: ItemData
  origin: Origin
}

interface OpenLayerPageIntent {
  type: 'openLayerPage'
  layer: LayerId
  page: PageId
}

// dismiss (Escape): what is open closes first; a touch device with
// nothing open does nothing
interface BackIntent {
  type: 'back'
  dismiss?: boolean
}

interface UpIntent {
  type: 'up'
  target?: Origin
}

// focus: the control of this param on the deck's own page takes the
// keyboard
interface SwitchDeckIntent {
  type: 'switchDeck'
  deck: DeckId
  focus?: ParamName
}

interface ReselectDeckIntent {
  type: 'reselectDeck'
  deck: DeckId
  focus?: ParamName
}

// an 'onApply' param's value goes to pending, unless apply (picking a
// suggestion)
interface SetParamsIntent {
  type: 'setParams'
  values: Record<ParamName, ParamValue>
  page?: PageId
  apply?: true
}

interface ToggleParamIntent {
  type: 'toggleParam'
  name: ParamName
  option: string
  page?: PageId
}

interface ResetParamsIntent {
  type: 'resetParams'
  names?: ParamName[]
  page?: PageId
}

// pending → params (default: every pending one); the content refetches
interface ApplyParamsIntent {
  type: 'applyParams'
  names?: ParamName[]
  page?: PageId
}

// drop pending values (default: all)
interface DiscardParamsIntent {
  type: 'discardParams'
  names?: ParamName[]
  page?: PageId
}

interface EditParamIntent {
  type: 'editParam'
  name: ParamName
  editing: boolean
  page?: PageId
}

// the focused app-bar page's sheet if it has one, else the back layer
// under the focus
interface SetExpandedIntent {
  type: 'setExpanded'
  expanded: boolean
}

interface ToggleExpandedIntent {
  type: 'toggleExpanded'
}

// top: the collapse-first offset; surface default 'content'
interface ScrollIntent {
  type: 'scroll'
  top: number
  surface?: ScrollSurface
}

// the rail's labels, shown or not
interface ToggleNavigationIntent {
  type: 'toggleNavigation'
}

// closing it returns focus to sentBy
interface OpenLayerIntent {
  type: 'openLayer'
  layer: LayerId
}

interface CloseLayerIntent {
  type: 'closeLayer'
  layer: LayerId
}

interface FocusIntent {
  type: 'focus'
  target: DeckId | LayerId
}

interface SetDeviceIntent {
  type: 'setDevice'
  device: Device
}

interface SetPrefsIntent {
  type: 'setPrefs'
  prefs: Partial<Prefs>
}

// sentBy: what it opens from, and where focus returns
interface OpenOverlayIntent {
  type: 'openOverlay'
  overlay: AnyOverlayConfig
}

// loads again the content with that source on the page (default: the
// current page's own content)
interface RetryIntent {
  type: 'retry'
  dataSource?: SourceRef
  page?: PageId
}

interface CloseOverlayIntent {
  type: 'closeOverlay'
  id?: string
  result?: unknown
}

interface SessionIntent {
  type: 'session'
  event: SessionEvent
}

interface NavigateUrlIntent {
  type: 'navigateUrl'
  url: string
}

interface RestoreIntent {
  type: 'restore'
  snapshot: Snapshot
}

interface LaunchedIntent {
  type: 'launched'
}

// the current page's find: opened = true, closed = false
interface OpenFindIntent {
  type: 'openFind'
}

// its text = '', opened = false, closed = true
interface CloseFindIntent {
  type: 'closeFind'
}

// opens the More of the control bound to name
// (BackLayerState.openMore); also expands the back layer
interface OpenMoreIntent {
  type: 'openMore'
  name: ParamName
  page?: PageId
}

// closes the newest open More
interface CloseMoreIntent {
  type: 'closeMore'
  page?: PageId
}

// puts an item in a named set the person keeps (subscribed, saved), or
// takes it out
interface ToggleMarkIntent {
  type: 'toggleMark'
  mark: string
  id: ItemId
}

// a sheet's list follows its current item again, or no more; page left
// out: the one it is on
interface SetFollowIntent {
  type: 'setFollow'
  follow: boolean
  page?: PageId
}
```

### Pages, decks and layers

A **deck** starts at one page. What you open from it goes on top, in a stack, and going back takes it off again. A **layer** has a stack too, but all its pages are written in it: `set` has them, and `base` says which is first.

The pages under `pages` are templates. An album in a list says `opens: { kind: 'page', template: 'collection' }`, and core makes a page from that template. `title: { from: 'item' }` gives it the album’s name, and `$opener` is the album.

This is the account layer, without its pages:

```ts
{
  id: 'account',
  name: 'layer.account',
  kind: 'fullscreen',
  history: 'record',
  statePolicy: {
    stack: {
      reactions: [
        {
          on: { type: 'layerOpen' },
          set: 'default'
        }
      ]
    },
    open: {
      default: false,
      reactions: [
        {
          on: { type: 'deckSwitch' },
          set: 'default'
        },
        {
          on: { type: 'reselectDeck' },
          set: 'default'
        },
        {
          on: { type: 'openLayer', layer: 'Dedede' },
          set: 'default'
        }
      ]
    }
  }
}
```

- `history`: whether going back closes it (`record`) or passes it by (`ignore`). It may differ between a narrow and a wide screen
- `linkTarget`: which deck a page goes on that is opened from here. Left out: the open one. From Now playing it is Browse
- `peek`: what a sheet shows while closed: the little player
- `compact`: on a narrow screen, whether the open sheet hides the bottom bar
- `collapse`: how far a front layer goes down when the back layer is revealed: `partial` or `full`

The types:

```ts
type AnyPageConfig = BackdropPageConfig | AppBarPageConfig | PlayerPageConfig

interface PageConfig {
  id: PageId
  kind: 'backdrop' | 'appBar'
  title: Title
  params?: Params
  // only what is its own: the rest is app-config.json's statePolicies
  statePolicy?: PageStatePolicy
}

type AnyLayerConfig = SheetLayerConfig | DrawerLayerConfig | FullscreenLayerConfig

interface LayerConfig {
  id: LayerId
  name: string
  pages: LayerPages
  linkTarget?: LinkTarget
  history: HistoryMode | HistoryByLayout
  statePolicy: LayerStatePolicy
}

interface LayerPages {
  base: PageId          // the id of the page a stack starts at
  set: AnyPageConfig[]  // a page is found by its id
}

interface PeekConfig {
  header: HeaderConfig
}

interface BottomSheetForm {
  hidesNavWhenOpen: boolean
}

type HistoryMode = 'record' | 'ignore'

interface HistoryByLayout {
  compact: HistoryMode
  wide: HistoryMode
}

type LinkTarget = 'activeDeck' | DeckTarget

interface DeckTarget {
  deck: DeckId
}

interface LayerTarget {
  layer: LayerId
}

type Origin = DeckTarget | LayerTarget

type FrontCollapse = 'partial' | 'full'

type ItemLink = PageLink | LayerPageSpec

interface PageLink {
  kind: 'page'
  template: PageTemplateId
}

interface LayerPageSpec {
  kind: 'layerPage'
  page: PageId
}
```

### How a list is shown: presentations

A list, which is a content, has one or more **presentations**, such as grid and list. `view` names the param that picks one, by its `key`. One whose `when` holds is used whatever that param says. This is Library’s grid:

```ts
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
}
```

**groups** put the items under headings, by what is at `by`: its first letter (`initial`), its ten years (`decade`) or as it is (`value`). The first whose `when` holds is used. `index` adds the alphabet at the side. `itemAction` is what a tap does on an item that opens nothing.

The types:

```ts
interface PresentationConfig {
  key: PresentationKey
  // it is used whatever the view param says, while this holds
  when?: Condition
  groups?: GroupConfig[]
  // what activating an item that does not open does (a track plays)
  itemAction?: Actions
  // its movable rows can be moved, and this is what a move does: '$item'
  // the row, '$move' { id, from, to, over } its places in the list and
  // the item whose place it takes
  onMove?: Actions
  // in a page's sheet: the list keeps its current item in view; scrolled
  // by hand, this button takes it back
  follow?: ButtonConfig
}

interface GroupConfig {
  by: StatePath
  key: GroupKey
  when?: Condition
  index?: boolean  // a fast-scroll index over the keys
  // a button in each group's header, where its when holds for '$item',
  // the group's first item
  action?: ButtonConfig
}

type GroupKey = 'initial' | 'value' | 'decade'

interface ContentParam {
  name: string
  value: PropValue
}

type PresentationKey = string
```

### The small ones

**routes**: the address of each deck, layer and gate. Library is at `/library`. `params: 'top'` adds the params of the page on top.

```ts
{
  base: '/',
  deck: {
    browse: 'browse',
    library: 'library',
    search: 'search'
  },
  layer: {
    Dedede: 'settings',
    account: 'account'
  },
  params: 'top',
  gate: {
    signIn: 'sign-in',
    onboarding: 'welcome'
  }
}
```

**session**: what must be done before the app opens. Each **gate** is a page that shows while its `when` holds: signed out, not done with getting started, or a permission that is missing.

The types of routes and session:

```ts
interface RouteTable {
  base: string
  deck: Record<DeckId, string>
  layer?: Partial<Record<LayerId, string>>  // a layer without one has no address
  gate?: Record<GateId, string>
  params?: 'none' | 'top'
}

interface SessionConfig {
  initial?: SessionInitial
  gates: Gate[]
}

interface Gate {
  id: GateId
  when: SessionPredicate
  page: AnyPageConfig
}

type SessionPredicate = 'signedOut' | 'onboardingPending' | PermissionMissing

interface PermissionMissing {
  permissionMissing: string
}

type SessionInitial = Partial<SessionState>

interface SessionState {
  signedIn: boolean
  onboarded: boolean
  permissions: Record<string, PermissionStatus>
}

type PermissionStatus = 'granted' | 'denied' | 'unknown'

type SessionEvent = SignedIn | SignedOut | Onboarded | PermissionChanged

interface SignedIn {
  type: 'signedIn'
}

interface SignedOut {
  type: 'signedOut'
}

interface Onboarded {
  type: 'onboarded'
}

interface PermissionChanged {
  type: 'permission'
  name: string
  status: 'granted' | 'denied'
}
```

**shortcuts**: keys, and the intent they send. `Mod` is Ctrl, or Command on a Mac.

```ts
{
  keys: 'Mod+2',
  intent: { type: 'switchDeck', deck: 'library' }
}
```

**persist**: what is kept when the app is closed. Here: every deck’s stack, each page’s params and how far it was scrolled, and the open layers that have `history: 'record'`.

```ts
{
  stacks: 'all',
  pageFields: ['params', 'front.scroll', 'scroll'],
  layers: 'recordedOnly'
}
```

**messages**: how many milliseconds a message stays: a plain one, and one that has a button of its own.

```ts
{ ms: 3000, withButtonMs: 6000 }
```

**locales**: each language and its direction, `ltr` for left to right.

```ts
[
  { id: 'en', dir: 'ltr' },
  { id: 'he', dir: 'rtl' }
]
```

**breakpoints**: below `compactMax` pixels a screen counts as narrow. `minContent` is how much room a page must keep for Now playing to stand beside it.

```ts
{ compactMax: 600, minContent: 600 }
```

The types of the others:

```ts
interface Shortcut {
  keys: string
  intent: Intent
  when?: 'pointer' | 'always'
}

interface PersistPolicy {
  stacks: 'all' | 'activeDeck' | 'none'
  pageFields: StatePath[]
  layers: 'none' | 'recordedOnly' | 'all'
}

// how long a message stays (MessageAction)
interface MessageTimes {
  ms: number
  withButtonMs: number
}

interface LocaleConfig {
  default: LocaleId
  supported: SupportedLocale[]
}

interface SupportedLocale {
  id: LocaleId
  dir: Direction
}

type Direction = 'ltr' | 'rtl'

// the rail's width: design (navigation hire)
interface Breakpoints {
  compactMax: number
  minContent: number
}
```

What is under `dataTypes` and `dataHandshakes` is in Data.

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
  actions?: (ButtonConfig | SharedButtonConfig)[]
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

In app-config.json: Library's back layer, with its state policy:

```ts
back: {
  header: {
    items: [
      { kind: 'shared', name: 'menu' },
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
      { kind: 'shared', name: 'account' }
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
      ]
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
// every front header has a disclosure button (app-config.json buttons.disclosure)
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
  disclosure?: ButtonConfig  // left out = app-config.json buttons.disclosure
}
```

In app-config.json: Library's front header:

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
  statePolicy?: BackdropPageOwnPolicy  // engine only: no contract reads it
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

In app-config.json: a button:

```ts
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

In app-config.json: the logo:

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

In app-config.json: a switch:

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
  openFind?: ButtonConfig         // left out = app-config.json buttons.openFind
  closeFind?: ButtonConfig        // left out = app-config.json buttons.closeFind
}
```

In app-config.json: a find:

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

In app-config.json: a detail:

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

In app-config.json: the seek bar:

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
  openMore?: ButtonConfig          // the button that offers it; left out = app-config.json buttons.openMore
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

In app-config.json: Library's params, which its controls point at:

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
  apply?: ButtonConfig            // while a value waits; left out = app-config.json buttons.applyParams
  cancel?: ButtonConfig           // while a value waits; left out = app-config.json buttons.discardParams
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
  close?: ButtonConfig            // left out = app-config.json buttons.closeMore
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
  retry?: ButtonConfig                // where loading again is offered; left out = app-config.json buttons.retry
  more?: ButtonConfig                 // each row's menu; left out = app-config.json buttons.more
  move?: ButtonConfig                 // a movable row's handle; its action is the presentation's onMove; left out = app-config.json buttons.move
  rowActions?: (ButtonConfig | SharedButtonConfig)[]  // buttons a row may carry beside its menu, each where its when holds for '$item'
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

In app-config.json: what Library lists:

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
  statePolicy?: AppBarPageOwnPolicy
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
  statePolicy: PlayerPageOwnPolicy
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

In app-config.json: the sheet in Now playing:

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
                  message: { text: 'menu.queueCleared' },
                  button: {
                    kind: 'button',
                    name: 'undo',
                    label: { text: 'common.undo' },
                    action: { player: { type: 'undoRemove' } }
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
  stack?: StackPolicy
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
  stack?: StackPolicy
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
  stack?: StackPolicy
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
  item?: Bind | ItemData              // what the menu is about: its items read it as '$item'
  items: (ButtonConfig | SharedButtonConfig)[]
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
  statePolicies: SharedStatePolicies
  messages: MessageTimes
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

In app-config.json: the buttons beside the decks:

```ts
{
  items: [
    {
      kind: 'button',
      name: 'menu',
      label: { text: 'drawer.open' },
      action: { nav: { type: 'toggleNavigation' } },
      when: {
        all: [
          { env: 'layout', equals: 'wide' },
          {
            path: '$navigation.expanded',
            equals: false
          }
        ]
      }
    },
    {
      kind: 'button',
      name: 'menuClose',
      label: { text: 'drawer.close' },
      action: { nav: { type: 'toggleNavigation' } },
      when: {
        all: [
          { env: 'layout', equals: 'wide' },
          {
            path: '$navigation.expanded',
            equals: true
          }
        ]
      }
    },
    {
      kind: 'button',
      name: 'settings',
      label: { text: 'layer.settings' },
      action: {
        nav: { type: 'openLayer', layer: 'Dedede' }
      },
      when: { env: 'layout', equals: 'wide' }
    },
    {
      kind: 'button',
      name: 'account',
      label: { text: 'layer.account' },
      action: {
        nav: { type: 'openLayer', layer: 'account' }
      },
      when: { env: 'layout', equals: 'wide' }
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
  statePolicy?: DeckStatePolicy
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

A contract says what a component is given and what it may ask for. The component itself has two halves. One is a JSON file in `design/components/`: what it looks like, what it is made of and how it moves. The other is the code that draws it. It knows no page, no song and no intent. A hire connects it to a contract.

There are 100 of them, named in `design/design.json`: one that isn't named there isn't loaded. This is all a component's JSON can hold, and each has only what it uses. The coloured boxes are where a hire connects it.

Drawing: What a component's file holds; what it is given and what it reports is where a hire connects it.

- component
- it starts from
- extends
- another component, copied
- picks
- settings of that one, fixed
- it is given
- props
- values, and slots for other components
- it looks like
- visuals
- sizes and colours, by state
- variants
- its settings, such as size
- states
- hover, pressed, selected, busy, …
- placeholder
- its look while loading
- provides
- colours for what lies on it
- it is made of
- parts
- its pieces, and who draws each
- it moves by
- motion
- its own small animations
- it reports
- events
- a tap, a scroll, …

One that `extends` another starts as a copy of it. What its own file says is added to the copy, or replaces what has the same name.

### One of them, connected

The hire `gridCard` connects the item's contract, on the left, to the component `gridCard`, on the right. Names that match connect by themselves. What is grey, this card doesn't use.

The type, `ComponentDef`:

```ts
interface ComponentDef {
  // it starts as a copy of this one; everything below is added to the
  // copy, or replaces what has the same name
  extends?: ComponentName
  // settings of that one, fixed: no longer offered
  picks?: VariantPicks
  // what it is given; '?' may be left out, 'slot' is a hole for other
  // components, 'state' is the state it is in
  props?: Record<string, PropType | `${PropType}?`>
  // what it reports, such as a press or a scroll; a hire turns each into
  // an intent
  events?: Record<string, EventDef>
  // its settings, each with its options (gridCard's size: grid or
  // carousel); a hire picks one
  variants?: Record<string, VariantAxis>
  // what its look can differ by: hover, pressed, selected, busy, …
  states?: string[]
  // its look: each value by state, else its default
  visuals?: Visuals
  // its look while the content loads
  placeholder?: Record<string, VisualValue>
  // the colours for what lies on it, by role
  provides?: Record<string, VisualValue>
  // the pieces it draws, and the component that draws each (null: it
  // does so itself); 'option': each of its options
  parts?: PartMap
  // its own small animations, each a list of steps, by the visual that
  // changes or a trigger
  motion?: Record<string, Step[]>
}
```

A value of its look is a token, a plain number or word, or a choice between values: by a setting (`variant` and `cases`), by a condition (`if`), or by the surface it lies on (`role`).

```ts
type VisualValue = TokenRef | string | number | boolean | null | SurfaceRole | VariantCases | IfVisual | BoxSides | number[]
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

interface EventDef {
  payload?: PropType
  from?: EventFrom
}
```

### The code that draws it

This half is the platform's own. On the web it is `GridCard.dc.html` for now. It takes every size and colour from the JSON, and holds two things itself:

- **Arrangement**: where the pieces go, such as a card's title under its image
- **Own behaviour**: what it does without the app having to know, such as a menu that opens upwards when there is no room below

Whatever changes something in the app is an intent, and `app/` says what sets it off.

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

Each field of a data type says what is in it:

- `text`: words
- `number`: a number
- `flag`: yes or no
- `image`: a picture
- `link`: what it opens: a page
- `track`: something the player can play
- `tracks`: several of those
- `items`: other items inside it: what is on a shelf

One that isn’t always there says so: `{ kind: 'link', optional: true }`.

A handshake says where the backend has something (`path`), what to send along (`asks`) and which data types come back (`gives`). Where the backend has another name for a field, `fields` says which.

The types:

```ts
type DataTypeConfig = Record<DataFieldName, DataFieldKind | DataFieldConfig>

// link: what it opens (ItemLink) · items: a shelf's entries
type DataFieldKind = 'text' | 'number' | 'flag' | 'image' | 'link' |
    'track' | 'tracks' | 'items'

interface DataFieldConfig {
  kind: DataFieldKind
  optional?: true
}

interface DataHandshakeConfig {
  // where the backend has it: '/api/items/{ref}'; more than one: the
  // answer is put together from them
  path: string | string[]
  asks?: Record<string, 'string' | 'number'>  // what it takes
  gives: DataTypeName | DataTypeName[]  // a list of these comes back
  fields?: Record<DataFieldName, string>  // our name → the backend's, where they differ
}
```

What an item’s own fields can hold:

```ts
type ItemText = string | TextRef

// a picture, or several the cover is made of (four cells; fewer than
// four: the first)
type ImageRef = string | string[]

// people draw circular, collections square (ItemData.shape)
type ItemShape = 'circle' | 'square'

type ItemLayout =
  | 'row'                                // a shelf's entries in a row (default)
  | 'rows'                               // as list rows, a few to a column: songs
  | 'features'                           // as large cards, with what each is about
  | 'tiles'   // small tiles in columns

interface ItemBadge {
  tone: BadgeTone
  icon: string     // a symbol's name
  label: TextRef   // what it says
  short?: TextRef  // the words where there is no room for label
}

type BadgeTone = 'busy' | 'error' | 'absent'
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

What each of them holds:

```ts
type PlayerIntent = PlayQueue | Enqueue | Transport | PlayerToggle |
    PlayIndex | MoveInQueue | PlayNextInQueue | RemoveFromQueue |
    ClearUpNext | UndoRemove | Seek | SeekBy | SetSpeed | SetSleep |
    SetRepeat | SetShuffle | Reported

// start: which track, positionMs: where in it
interface PlayQueue {
  type: 'playQueue'
  tracks: Track[]
  start?: number
  positionMs?: number
}

interface Enqueue {
  type: 'enqueue'
  tracks: Track[]
  next?: boolean
}

interface Transport {
  type: 'play' | 'pause' | 'toggle' | 'next' | 'previous'
}

// cycleRepeat: off → all → one → off
interface PlayerToggle {
  type: 'toggleShuffle' | 'cycleRepeat'
}

// jump to a queue entry
interface PlayIndex {
  type: 'playIndex'
  index: number
}

// the entry at from takes the play place of the one at to (queue
// indices; the current track keeps playing)
interface MoveInQueue {
  type: 'move'
  from: number
  to: number
}

// that entry plays right after the current one
interface PlayNextInQueue {
  type: 'moveNext'
  index: number
}

// the current one: the next takes over
interface RemoveFromQueue {
  type: 'remove'
  index: number
}

// takes out all that is to come
interface ClearUpNext {
  type: 'clearNext'
}

// puts back what the last remove / clearNext took out
interface UndoRemove {
  type: 'undoRemove'
}

interface Seek {
  type: 'seek'
  positionMs: number
}

interface SeekBy {
  type: 'seekBy'
  ms: number      // from where it is; negative: back
  times?: number  // ms is taken that many times
}

interface SetSpeed {
  type: 'setSpeed'
  speed: number
}

// neither: off
interface SetSleep {
  type: 'setSleep'
  ms?: number
  atTrackEnd?: boolean
}

interface SetRepeat {
  type: 'setRepeat'
  repeat: RepeatMode
}

interface SetShuffle {
  type: 'setShuffle'
  shuffle: boolean
}

interface Reported {
  type: 'reported'
  fact: PlayerFact
}

type PlayerFact = PositionFact | ErrorFact | SimpleFact

interface PositionFact {
  kind: 'position'
  ms: number
}

interface ErrorFact {
  kind: 'error'
  message: string
}

// time: the clock has moved (the sleep timer)
interface SimpleFact {
  kind: 'ended' | 'buffering' | 'ready' | 'time'
}

interface Track {
  id: ItemId
  title: string
  durationMs?: number
  source: SourceRef
  // speech, not music: it plays at the player's speed
  spoken?: boolean
  [field: string]: unknown  // extra fields: content for components
}

type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'

type RepeatMode = 'off' | 'all' | 'one'

// trackEnd: it stops where the track in use ends
type SleepMode = 'off' | 'timer' | 'trackEnd'
```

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

## Other types

The types above mention these too. Most are core’s own: what it keeps while the app runs.

These are plain text, a name or an id: `DeckId`, `LayerId`, `PageId`, `PageTemplateId`, `ItemId`, `SourceRef`, `GateId`, `LocaleId`, `TextId`, `ShellActionId`, `StatePath`, `DerivedId`, `ParamName`, `PrefName`, `ItemName`, `DataTypeName`, `DataFieldName` and `NodeKey`.

The rest of them:

```ts
type SemVer = `${number}.${number}.${number}`

// without a height, layout takes app's frameHeight; safeBottom: px at
// the bottom edge kept free under the bottom bar (the phone's own
// gesture line)
interface Device {
  width: number
  height?: number
  touch: boolean
  safeBottom?: number
}

interface PageSnapshot {
  id: PageId
  fields: Record<string, unknown>
}

interface DeckSnapshot {
  pages: PageSnapshot[]
}

// named sets of items the person keeps; read as '$marks.<name>'
type Marks = Record<string, ItemId[]>

interface Snapshot {
  version: number
  contractVersion?: SemVer
  activeDeck: DeckId
  decks: Record<DeckId, DeckSnapshot>
  layers?: Record<LayerId, PageId[]>
  prefs?: Prefs
  marks?: Marks
  navigation?: NavigationState
}

type StateField =
  | FieldsOf<'app', AppState> | FieldsOf<'deck', DeckState> | FieldsOf<'layer', LayerState>
  | FieldsOf<'page', PageState<unknown>> | FieldsOf<'backLayer', BackLayerState> | FieldsOf<'frontLayer', FrontLayerState>
  | FieldsOf<'appBarPage', Pick<AppBarPageState, 'scroll' | 'find'>> | FieldsOf<'pageSheet', PageSheetState>
  | FieldsOf<'navigation', NavigationState> | FieldsOf<'player', PlayerState> | 'app.marks'

interface AsksToChange<Changes extends StateField> {
  // the drawn thing it came from; absent when no component sent it (a
  // shortcut, a URL)
  sentBy?: NodeKey
}

type ScrollSurface =
  | 'content'                            // the deck's top page: the front layer's content, or an app-bar page
  | 'panel'   // the back layer's panel (BackLayerState.scroll)

// opened: the find button was pressed · closed: ✕ was pressed
interface FindState {
  opened: boolean
  closed: boolean
}

// a field with a state policy scope is stored per scope key
type Scoped<T> = T | Record<string, T>

interface PageState<C> {
  config: C
  // an opened page: the item that opened it ($opener)
  opener?: ItemData
  // an opened page: its template (composition's page exceptions name it)
  template?: PageTemplateId
  // applied values: what the content fetches with
  params: Record<ParamName, Scoped<ParamValue>>
  // set but not applied ('onApply' params); the path 'pending.<name>'
  // reads it, else the applied value
  pending?: Record<ParamName, ParamValue>
}

type AnyPageState = BackdropPageState | AppBarPageState | PlayerPageState

// openedFrom: the item the page was opened from (not who sent the
// intent)
interface StackEntry {
  page: AnyPageState
  openedFrom: ItemId | null
}

interface DeckState {
  stack: StackEntry[]
}

interface NavSurface {
  kind: 'nav'
}

interface DeckSurface {
  kind: 'backLayer' | 'frontLayer' | 'appBarPage'
  deck: DeckId
}

interface LayerSurface {
  kind: 'layer'
  layer: LayerId
}

interface OverlaySurface {
  kind: 'overlay'
  id: string
}

type Surface = NavSurface | DeckSurface | LayerSurface | OverlaySurface

// element: the drawn thing that sent the open
interface FocusReturn {
  opened: Surface
  surface: Surface
  element: NodeKey | null
}

interface NavRecord {
  kind: 'push' | 'deckSwitch' | 'layerOpen' | 'layerPush' | 'expand' | 'overlay' | 'param'
  deck?: DeckId
  prevDeck?: DeckId
  from?: DeckId
  to?: DeckId
  layer?: LayerId
  id?: string
  param?: ParamName
  page?: PageId
}
```

## To judge

Places where the shape works but could be wrong.

- **Needs get passed on.** A header hands its items the page's params even when none of them uses any. It is honest about where things come from, but it adds lines.
- **Two ways to change a list.** Tapping the back layer goes through a reaction you can read in the app-config. Opening a More doesn't: core adds it to `openMore` itself.
