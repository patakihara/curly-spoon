# Backdrop Nav — API

Contract version: 18.0.0 · rules: 99 invariants (api/invariants.js) + 13 composition rules (api/composition-rules.js) · history: CHANGELOG.md

> **Source of truth for the contract: `api/api.d.ts`** (shapes, intents, events, queries, Model) and `api/invariants.js` (rules any implementation must pass).
> This document is the human-readable companion + implementation status.
>
> **Map of the project**
> - `api/api.d.ts` — contract **v18.0.0**: config (F–H), intents and events, state, queries, Layout, contracts and the contract tree, design specs, composition
> - `api/contracts.js` — the contract schemas as data (needs, entity, props, slots, intents); `api/gen-contracts.js` writes their TS block into api.d.ts
> - `api/composition-rules.js` — rules for app/composition.json against the contracts and design
> - `CHANGELOG.md` — versions + compatibility policy
> - `api/invariants.js` — 99 rules (property-based; skip when a config lacks a subject)
> - `core/navigation.js` · `core/player.js` · `core/layout.js` · `core/compose.js` (placements, hires, the look) · `core/contracts.js` (the contract tree) — reference core (pure JS)
> - `app/app-config.json` — the app (AppConfig, plain JSON) · `app/composition.json` — the hire names and placements · `app/hires/<name>/` — each hire (which component fills a contract, wired how)
> - `design/` — the design system (tokens, choreography, one folder per component); `design/load.js` assembles the Specs object (§15); `generated/` — per-platform tokens · `Components.dc.html` — generated preview
> - `platforms/web.json` — what the web shell implements (each platform publishes one; checked by the rules)
> - `app/fake-backend.js` — fake backend data + test fixtures (`bind(config)`)
> - `Invariants.dc.html` — runs the rules · `Backdrop Nav Skeleton.dc.html` — shell (view + motion) on the core
> - `RUST.md` — architecture + how each module maps to a Rust crate

Status: sections marked ✅ are implemented in `Backdrop Nav Skeleton.dc.html`; ⏳ agreed, not yet implemented. Version notes below a section describe the shape at that version — later versions win (see CHANGELOG.md).

## Layers of the model

```
CONFIG  what things are         (fixed per app version)
DATA    what the app fetched    (may be loading / error)
STATE   what the user did       (input, scroll, expanded, stacks)
DERIVED computed, never stored
```

---

## CONFIG

### App ⏳
```
AppConfig {
  decks:  DeckConfig[]      // nav bar / rail: browse, library, search
  layers: AnyLayerConfig[]  // parallel layers: nowPlaying (sheet), Dedede (settings, circular reveal), menu (drawer), account
  prefs: PrefSpecs          // what each of Prefs may be: PrefName → ParamSpec + default (see Prefs)
}

DeckConfig  { id, label: PropValue<string>, page: BackdropPageConfig, linkTarget?, statePolicy: { stack: { reactions: [{ on, set: 'default' }] } } }   // default: the base page; its icon: composition (a token per deck)
// e.g. Serere: stack { default: [base page], reactions: [{ on: { type: 'deckSwitch' }, set: 'default' }] }   ✅ (implemented as rootSwitch)
// events are delivered to the deck/layer being entered
LayerConfig { id, name, pages: LayerPages, linkTarget?, history: 'record' | 'ignore', statePolicy: { stack: { reactions: [{ on, set: 'default' }] }, open: StatePolicy<bool> } }   // open: starts at its default, becomes what a reaction sets
// each kind adds its own: SheetLayerConfig · DrawerLayerConfig · FullscreenLayerConfig (below); AnyLayerConfig is their union
// nowPlaying: history 'ignore' (system back pops its screens; browser never navigates it)
// Dedede (Settings): history 'record' (both system back and browser back pop its screens; opening it is recorded)
// e.g. nowPlaying: stack { reactions: [{ on: { type: 'layerOpen' }, set: 'default' }] }
LayerPages { base: PageId, set: AnyPageConfig[] }   // a page is found by its id; base names the one a stack starts at
```

### Overlays ✅
`openOverlay` carries an `AnyOverlayConfig`. Each has `id`, `kind`, `blocking` and `history?`; then by kind: `DialogConfig` `texts { title?, body? }`, `confirm`, `cancel` · `MenuConfig` `items` · `SnackbarConfig` `texts { text? }`, `action?`, `timeoutMs?`.

### Prefs ✅
`Prefs { reducedMotion, theme: 'light'|'dark'|'system', textScale, locale }`. `AppConfig.prefs` gives each a spec (type, options, min / max / step, default); `setPrefs` drops a value its spec does not allow. A snapshot carries the prefs, and `restore` sets them. An app has prefs of its own beside these four (any name), and config reads one as `$prefs.<name>`. A param control binds one with `pref` in place of `bind`: its choice sends `setPrefs` and then runs the control's `action` (`$value`: the choice). A param with `defaultPref` takes that pref's value while its own is null.

Marks: named sets of item ids the person keeps (`AppState.marks`, in a snapshot). `toggleMark { mark, id }` puts an id in or takes it out; config reads a set as `$marks.<name>`.
- **Theme**: `design/tokens.json` `$themes` overrides colour (and shadow) tokens per theme; `system` follows the device. No component names a theme.
- **Text size**: `textScale` multiplies the visuals listed in `design.json` `textSizes` (font sizes, and the heights and widths that hold text). Above 1 a resolved visual set carries `enlarged`, and lines that would be cut off wrap.
- A platform reads specs through `forPrefs(design, prefs, deviceDark)` (design/load.js).

### Routing ⏳
Where a tapped item opens depends only on **where the tap happened** + **current app state** — never on item/content type.
What opens comes from the item itself (`ItemData.opens: ItemLink`: `{ kind: 'page', template }` or `{ kind: 'layerPage', page }`).
```
DeckConfig.linkTarget?  / LayerConfig.linkTarget?: 'activeDeck' | { deck: DeckId }   // default 'activeDeck'
// decks: always 'activeDeck' (= their own stack)
// nowPlaying: { deck: <start deck> }   (push, no reset)
```

### Source ⏳
```
Source<T> = T | { dataSource: SourceRef }      // used only where both make sense
Title     = string | { from: 'item' }
```
Only Bororo's root filter options are fixed; everything else in the mockup comes from a dataSource.

### Pages ✅
```
AnyPageConfig = BackdropPageConfig | AppBarPageConfig | PlayerPageConfig
BackdropPageConfig { id, kind: 'backdrop', title, params: Params, back: BackLayerConfig, front: FrontLayerConfig, statePolicy }
AppBarPageConfig   { id, kind: 'appBar',   title, header: AppBarRef, params?: Params, content?: ContentConfig, body?: Slot[], statePolicy }
PlayerPageConfig   extends AppBarPageConfig { sheet: PageSheetConfig, statePolicy: PlayerPageStatePolicy }   (18.0: an app-bar page with an inner sheet; kind 'appBar')
```

### Params ✅ (8.0)
A page holds typed **params**; controls anywhere on the page bind to them. The engine knows only the type.
```
ParamSpec { type: 'choice'|'choices'|'text'|'flag'|'number'|'date', options?: Source<{ value, label }[]>, axis?, range?, min?, max?, step?,
            url?, history?: 'replace'|'pushFirst', data? }
// label?, placeholder?, apply?: 'immediate' | 'onApply' (18.0)
// default + reactions live in statePolicy.params.<name>: { default, reactions, scope? }
// state: page.params.<name> (applied), page.pending.<name> · paths: 'params.<name>', 'pending.<name>' · data: contentParams(page) = params with data ≠ false
```
- **Param controls** (18.0): a control binds a page param (`{ bind: 'genre', options?, when? }`) or a pref (`{ pref: 'theme' }`), never both; an app-bar page holds rows of them in `controls`; rows hold one or more (`{ controls, when? }`); the back layer has two lists of rows, `controls` (concealed and revealed) and `panel` (revealed only; it scrolls when taller than the room above the front layer's header). Its `paramControl` contract gives value, options (each with `selected`), pending, label / placeholder / min / max / step (read from `needs.param`, the spec of its `bind` or `pref`, which its row or page sheet gives it), a `summary` (what is chosen, worded) and the spec's `description`, and sends setParams / toggleParam / applyParams / discardParams / openOverlay (a menu of its choices); composition places a component by the param's spec (and `options: true` when the control brings its own choices: search suggestions). `apply: 'onApply'` keeps changes in the page's `pending` until applyParams.
- **More**: a control may offer More (`{ bind: 'genre', more: {} }`; `more.rows` shows other rows instead of the default: a control for the same param with all its options). `openMore { name }` opens it (and reveals the back layer), `closeMore` closes the newest (each sent by a button: `buttons.openMore` / `buttons.closeMore`); back and up close it first; concealing closes them all. State `back.openMore` (params, newest last); it reports a change of `backLayer.openMore` naming the param. The open More is the whole back layer: Layout shows the panel alone, at the top, holding it (contract `paramControlMore`: title, its rows); every other region fades out. How many options show before "More" is design's choice. At most one control per page param has a More.
- **Repeats**: `{ repeat: Source<unknown[]> | { options: 'f' }, as: 's', ref }` — one ref per element, `$s` usable in its props / action.
- **Flags and dates**: a `flag` param is drawn as a switch with its label (its row has no heading). A `date` param is a date (`'YYYY-MM-DD'`), or `[from, to]` with `range`; `''` is an open end.
- **Apply and cancel**: a row of the back layer or a More that holds a pending value of a param other than `text` shows `buttons.applyParams` / `buttons.discardParams` (`$here.params`: the row's waiting ones). A scoped param's pending value goes when its scope param moves. `applyParams` replaces the URL as `setParams` does.
- **Clearing**: `BackLayerConfig.panelActions` are buttons under the panel's rows. "Clear filters" is one that sends `resetParams { names }`, shown `when` any of them is `{ derived: 'changed', of: 'params.<name>', equals: true }`.
- **Intents**: `setParams { values, page?, apply? }` · `toggleParam { name, option }` · `resetParams { names? }` · `applyParams { names? }` · `discardParams { names? }`. An applied change reports `page.params` with the param's name, motion and direction.
- **Reactions** (policy): `reactions: [{ on: { type: 'paramChange', name? }, set }]` (e.g. reset the scroll, or expand while typing). A param never reacts to its own change.
- **URL** (`routes.params`): `;name=value` per url param off its default; codec per type, invalid values ignored. `pushFirst`: leaving the default pushes; back returns it to the default.

### Back layer ✅ (18.0: fixed regions)
```
BackLayerConfig { header: HeaderConfig, actions?: ButtonConfig[], controls?: ParamControlRowConfig[], panel?: ParamControlRowConfig[] }
// regions are fixed: header · actions · controls · panel (or the open More). Heights are design (through composition); the panel is measured,
// held to the room above the front layer's header, and scrolls when taller (BackLayerRegionView.scrolls), collapse-first:
// back.scroll first collapses the header (as the content's scroll does), then moves the panel (Layout.panelOffset).
// A header's detail is a scroll surface: its scroll event scrolls the panel while revealed, else the content.
// The back layer's own scroll event is its panel's (BackLayerContract intents: toggleExpanded · scroll).
```

### Front layer ✅
```
FrontLayerConfig { header: FrontHeaderConfig, collapse: 'partial' | 'full', content: ContentConfig }
ContentConfig { dataSource, params?, view?: ParamName, presentations: PresentationConfig[] }   // presentations: a named list; composition picks the layout and item component per presentation key
```

### Headers ✅ (18.0: one HeaderConfig, items as data)
`HeaderConfig { items: HeaderItemConfig[], detail? }` serves the back layer, app bars and the peek; the front header adds a title, and every one has the disclosure button (`buttons.disclosure`). Items are plain data — `button · logo · text · switch · find` in headers, `button · text · detail · seek` in bodies — each with a `name`, so composition can place a component by kind or name. Items whose `when` fails stay drawn, hidden (`shown: false`). A logo may carry an `action`; whether its press sends it is composition's call (compact only in the sample app). An item can be a param's control, `{ kind: 'paramControl', name, bind }` (Search's field).

### Buttons ✅ (18.0)
Whatever is pressed and drawn as a button is a `ButtonConfig { kind: 'button', name, label, action, when? }` in a slot; composition hires what draws it by name and place. Every one is written in the config of the object that has its slot: a header's items, a page's actions, a menu's `items`, a dialog's `confirm` and `cancel`, a snackbar's `action` (an overlay's buttons close it: `closeOverlay` with its id, and the result). The shared ones are written once in `AppConfig.buttons` too, and their field may be left out: core puts the shared one there when it takes the config (createModel). Fields, each named as its slot: `FrontHeaderConfig.disclosure` · `FindConfig.openFind` / `closeFind` · `ParamControlConfig.openMore` · `ParamControlMoreConfig.close` (`buttons.closeMore`) · `ParamControlRowConfig.apply` / `cancel` (`applyParams` / `discardParams`) · `ContentConfig.retry`. In their binds `$here` is where the button sits: `page` · `dataSource` · `param` · `params` · `placeholder`. A control's options, destinations and items are not buttons.

### Policy ✅ (metastate config — mirrors state shape)
```
StatePolicy<T> { default: T, reactions: Reaction<T>[], scope?: StatePath | null }   // scope e.g. 'params.tab'
Reaction<T>    { on: LifecycleEvent | IntentMatch, set: T | 'default' | 'toggle' | { use: field of the intent },
                 side?: SideMode }   // a layer's `open`: only in that side mode
BackdropPageStatePolicy { params: { [name]: StatePolicy }, back: { expanded, headerHidden, openMore, scroll }, front: { scroll, find? } }
LifecycleEvent = { type: return · reselect · conceal · scrollDown · scrollUp · scrollTop · paramChange (name?) · paramReselect (name?) · paramPending (name?) · baseSwitch ⊃ { deckSwitch, layerOpen } }
```

---

## DATA ⏳
```
ContentData { status: 'loading'|'ready'|'error', items: ItemData[], total?, stale?, error? }
ItemData    { id, title: ItemText, subtitle: ItemText[] | ItemText | null, image, shape, current, opens: ItemLink | null, entries?, number?, done?, …the backend's fields }
ItemText    = string | TextRef
// keyed by dataSource + params; fixed Source values resolve as { status: 'ready', value }
```

---

## STATE

```
AppState   { activeDeck, focus: DeckId | LayerId, decks: { [id]: DeckState }, layers: { [id]: LayerState }, history: NavRecord[] }   ✅
NavRecord  { target: DeckId | LayerId, kind: 'push' | 'deckSwitch' | 'layerOpen' }   ⏳
// focus = whatever was last interacted with (also when a layer is beside the decks)
DeckState  { stack: StackEntry[] }
LayerState { open: bool, stack: StackEntry[] }                                         ⏳
StackEntry { page: AnyPageState, openedFrom: ItemId | null }   ✅

AnyPageState = BackdropPageState | AppBarPageState | PlayerPageState
PageState<C>  { config: C, opener?, template?, params }                 (18.0: shared by both)
BackdropPageState extends PageState { back: BackLayerState, front: FrontLayerState }   ✅
AppBarPageState   extends PageState { scroll, find? }        ✅
PlayerPageState   extends AppBarPageState { sheet: PageSheetState }   (18.0)

BackLayerState  { expanded: bool, headerHidden? }          ✅
FrontLayerState { scroll }                                ✅  (scoped fields are maps by scope key; scroll written without re-render)
AnyPageState.params { [name]: ParamValue }                   ✅  (8.0)

---

## DERIVED
```
isDeckBase      = stack index === 0
showBack        = stack.length > 1
frontPosition   = back.expanded ? config.front.collapse : 'expanded'
frontTop        = full ? screenH - headerH : height(layouts[back.expanded ? 'expanded' : 'concealed'])
visibleItems    = select(contentData.items, input)
trackingHeader  = { visible: scroll > 0, text: titleOf(itemAt(scroll + headerH)) }
presentation(layer) = layout.fits(sideBySide) ? 'beside' : 'over'
resolve(Source<T>)  → { status, value }
```

## Navigation ⏳
```
navigate(item, origin):
  target = origin.linkTarget ?? 'activeDeck'
  deck   = target == 'activeDeck' ? activeDeck : target.deck
  push(decks[deck], newPage(item.opens, item))        // no reset
  activeDeck = deck
  if origin is a layer shown 'over': origin.open = false
```

## Layer kinds ✅
```
SheetLayerConfig extends LayerConfig
  { kind: 'sheet'                                                     // compact: a bottom sheet · wide: a side sheet
    peek: { header: Header }                                           // shown while closed; wide: a floating card
    compact: { hidesNavWhenOpen: true } }
    // wide side mode (derived): room → 'beside'; else touch → 'modal', pointer → 'auto' (edge handle, hover in/out)
    // covered (Queries.covered): an open layer covers what is under it, and takes its input, except the drawer as the rail
    // and a side sheet that is beside or auto; a gate's page, the splash and a blocking overlay cover everything
    // open reactions: e.g. { on: { type: 'focus', target: <deck> }, set: 'default', side: 'auto' } closes it on a tap outside
DrawerLayerConfig extends LayerConfig     { kind: 'drawer' }
FullscreenLayerConfig extends LayerConfig { kind: 'fullscreen' }
  // compact: covers nav bar + peek (no slide); wide: rail stays visible; never covers a beside sheet
```
Devices: { w, touch } — touch → back = Android = browser (history trick); pointer → browser history.

## Back ✅
Depends on layout:
- **compact (mobile):** browser back = phone back. Implemented with the history trick; the entries are *derived from state*
  (deck ≠ start deck, each pushed deck page, expanded back layer, open layers and their pages) — no separate bookkeeping.
- **wide:** browser back walks recorded `history: NavRecord[]` (layers with history 'ignore' never enter it).
```
back (compact):
  t = focus
  layer t open:  pop its stack, else close it
  find:          an opened find box (opened, or holding text) → close it, before anything below
  deck:          top is backdrop & expanded → conceal; else stack > 1 → pop; else not start deck → start deck; else exit

back (wide):
  r = history.pop(); undo(r)     // pop push (restore prevDeck) / revert deckSwitch / close layer / pop layer
```
`model.preview(intent)` returns the events `dispatch(intent)` would return now and changes nothing (state, history, URL,
player). A platform asks it before it dispatches, to play a change's motion around the dispatch.

Note: Chrome skips history entries created without user activation, so the trick creates each entry at tap time.

`dismiss` (`{ type: 'back', dismiss: true }`, Escape): what is open closes first, on touch devices too: find, then what back would close (More, a menu, a layer, its opened page first). With nothing open it is back on pointer devices and does nothing on touch.

**Inert**: what is concealed or closed, and what is animating out, is out of tab order and hidden from screen readers. The component that shows a piece marks it `inert`; no control decides for itself.

## Open questions
- (resolved) Nonono became the Now playing layer: an app-bar page with an inner sheet; its ⋮ opens Recently played / Saved.
- (resolved) Dedede (Settings) records history; Now playing ignores it.


## §20 Interactive components
Every actionable component extends `interactive` in design: its states, their visuals and the motions between them come from there, by inheritance. Every surface (layers, sheets, bars, dialogs, menus, the peek) extends `surface`, which extends `interactive` and turns its look off: no state layer, ripple, press scale or dimming, the arrow cursor; so every surface can be tapped (`press`) and composition decides what a tap does (peekCard turns hover back on). Inputs (searchField, rangeField, dropdown, seekBar) extend `interactive` too. The mouse cursor is design (`interactive.cursor`, per state), not platform code. Its node (the contract tree) carries what it acts on: key, component, events (each an intent or the item's action), label.
An action is `{ nav: Intent } | { player: PlayerIntent } | { shell: ShellActionId } | DataAction | null`. A `DataAction`
(`{ data, params?, done?, failed? }`) is carried out by `DataSource.send`, after which what is shown is read again.
State is never set by the component — `resolveInteraction(action, input, env)` (core/interaction.js) derives it:
- available iff nav → `model.query.supports`, player → `player.supports` (transport needs a current track), shell → listed in `env.shellActions`; `null` = not built.
- unavailable ⇒ `disabled` (flags off, not focusable, activation ignored). Idempotent actions stay enabled.
- otherwise `pressed > keyboardFocus > focus > hover > enabled`; hover never on touch; `keyboardFocus` = focus-visible.
- shells report raw `InteractionInput` and draw `resolveVisuals(specs, component, state)` (state layer, focus ring, disabled opacity).

## Reselect
Tapping the active deck's nav item (`switchDeck` to the active deck is `reselectDeck`): deeper than base → pop to base (`return` fires, `deck.stack` changes from the old depth to 1); at base → lifecycle event `reselect` fires on the base page. What it does is policy: the sample resets `front.scroll` (smooth scroll to top) and `back.expanded`.

## Tabs
A choice param with `axis: true` (tabs) reports `page.params` with the param's motion and `direction` (sign of the option index change). Specs pick the motion by that; a param with no motion changes instantly.

## What fills a contract (18.0)
Config never names a component. Each drawn config object meets a **contract** (api/contracts.js: what it needs, the entity the engine builds from that, the props and slots it offers, the intents it can send; a path into config hands over the answer of the rule written there). **Composition** (app/composition.json lists the hires and holds the placements; each hire is its own file, app/hires/<name>/<name>.json, with a note and a generated type beside it) hires one component (free, or a child) per contract. A hire is shaped like a child: `picks` fixes options of its component's settings and `visuals` sets its own look over its component's. Its clauses feed the component's props from the node's needs and entity, design tokens or design texts, send its events as intents or the item's action, and fill its slots from the node's slots. Placements pick the hire by contract, nearest ancestor (`within`), kind / name, param, presentation, state, overlay kind and layout class; page exceptions, keyed by template, come first.
- The contract tree (core/contracts.js `contractTree`) is the app's node (contract `app`: slots `navigation`, `deck`, `under` (the backdrop page under an app-bar page), `layers`, `overlays`, `splash`, `gate`; prop `dir`), its slots also under their own names (`ContractTree`). It holds this moment's nodes: `{ key, contract, at, needs, entity, given, hire, component, props, slots, events, shown? }`. Its keys identify instances, so hover, press and focus never travel between pages.
- Platforms draw nodes. Each publishes `{ platform, implements: [...] }`; the rules check that every component composition hires is implemented on every platform (one that adds no slots or parts counts where its parent does).

## Component inheritance
A component can `extends` another: it starts as a copy of that one, and what it writes itself is added to the copy or replaces what has the same name (props, events, settings, states, parts, motion, `placeholder`, `provides`; visuals by visual and state). `picks` fixes options of the settings it inherits (`{ "shape": "square" }`); those are no longer offered to hires or its own children. One that adds no props, parts or events only restyles its parent: its parent's code draws it, and it never has a DC of its own (a rule checks it). Where a parent's code also draws slots or parts its child adds, the platform's manifest says so (`parentDraws`).
`props` maps each prop to its type; `'string?'` may be left out, `'slot'` is a hole for other components, and the value of a prop of type `'state'` is the state the component is drawn in (the front layer's position). `states` is one list: what the user does to it (hover, pressed …), what is true of it (selected, busy …) and states of its own (expanded, partial, full).
`parts` is a map, part name → the component that draws it (`PartMap`; null: a plain piece the component draws itself, such as text, an image or a glyph). The part `option` is each of its options (tabBar → tab). Motion names a part as `<component>.<part>`.
`events` maps each event to what it carries (`payload`) and the part it comes `from`, or a list of parts. A component that extends `interactive` is its own source and needs none; `scroll` events are exempt. The type check holds every other event's source to an interactive part of its component.

## Tokens at every level
Every visual of every component, child and hire is a token named after its owner (`listRow.fill`, `queueRow.fill:pressed`, `upNext.fill`, `iconButton.size[md]`), pointing at what it inherits unless set there. design/write-generated.mjs writes them all to generated/tokens.json, grouped by inheritance; the artifact's Tokens page lists them and lets you repoint one (a patch, applied live to the mockup, exported with Copy changes). "Interactive" components (state layer, ripple, focus) are those that extend `interactive`.

## 3.0.0 — surfaces, variants, layout from data
- **Surfaces** (`backLayer`, `frontLayer`, `appBar`, sheets, nav, dialog, snackbar) declare `provides`: colour roles such as `content`, `contentVariant`, `focusRing`. Components ask for a role (`{ "role": "contentVariant" }`), never a hex — the same icon button is white on the back layer and dark on an app bar. A rule checks every surface provides the roles of what is placed on it.
- **Variants**: a component declares axes (`iconButton.variants.size: xs…xl`), a placement picks one (`"variant": { "size": "md" }`), visuals choose by it (`{ "variant": "size", "cases": { … } }`).
- **Conditions in design**: `frontLayer.cornerTR` = `{ "if": { "env": "sheet", "equals": "beside" }, "then": 0, "else": "{radius.frontLayer}" }`.
- **Navigation per layout class** is config: `"navigation": { "compact": { "component": "navBar" }, "wide": { "component": "navRail" } }`.
- **Motion**: shells take every duration and easing from the choreography (`stepsFor`, `componentSteps`). The mockup has no timings of its own.

## 3.1 — status states
A control has an interaction state (enabled … keyboardFocus) **and** a set of statuses: `selected` (its action targets what is current — active deck, current tab, active filter), `busy` (its effect is in progress — blocks activation, not disabled), `error`, `checked` / `indeterminate` (`ComponentRef.checked`), `dragged`. Design visuals key on them: `chip.fill: { default: transparent, selected: { role: content } }`.

## 4.0 — back layer, header hiding, URL input
- (superseded: 13.0 moved the caret to the front header, 14.0 to its start side; 10.0 replaced matrix URLs with query strings.)
- The back layer header always ends in the **disclosure** caret (role `disclosure`); it turns with `back.expanded`. Tapping the back layer anywhere that isn't a control sends toggleExpanded, which toggles it where the page's state policy reacts to it.
- **Panels** are slots: `{ kind: 'panel', content: [ { component: 'panelRow', props: {…}, when: { path: 'back.input.active', includes: 'Tag X' } } ] }`.
- **App-bar children**: the front layer grows over the content, then fades through (`expandSurface`).
- **URL** carries basic-action input: `/bororo;f=Tag%20X/Bororo%20A1;q=x`. Input changes replace the URL; a search starting pushes, and back clears it first.

## 5.0 — back header hides on scroll, content-sized panels
- `BackLayerHeader.visible: 'hideOnScroll'`: the back-layer header slides away while the front layer scrolls down; the regions and the front layer move up into its space. Front headers never hide.
- `panel.height: 'content'`: the shell measures the panel and passes `measured` to `regions` / `frontLayer`; the front layer stops where its own header would be covered.

## 6.0 — motion is design
- **Event motion**: `choreography.json` maps state changes (`ChoreoPattern`) to steps (`stepsFor`).
- **Component motion**: a component's `motion` is steps on its own pieces (the component and its parts), by visual or trigger name: a `change` tween says how what is drawn gets there, `press` / `release` what an input runs — `componentSteps`; under reduced motion only steps marked `reduced` play. A tween with `from` or `keys` runs when the component asks for the motion by name; `loop` tweens go on while it says so.
- Adding a motion or a parameter (e.g. `scaleIn`) is a design change, not an API release.

## 7.0 — launch, texts, placeholders ✅
- **Launch**: with `AppConfig.launch` the app starts in `launch: 'starting'` on the splash component; the shell sends `launched` once state is restored and first data is in (not before `minMs`). The `app.launch` change's choreography takes the splash to the app: the logo fades with the splash (onto a sign-in page it moves onto that page's logo), then back → front → navigation + peek come in. Sign-in / onboarding gates use `app.session` the same way; leaving the app for a gate is a fade through. Since 7.1 a choreography rule can match `sessionChanged` by `signedIn` (the session after the change).
- **Texts**: every app-owned string is a `TextRef` (`{ text, args? }`, ICU subset). `Queries.text` resolves in `prefs.locale`, then the default locale, then the id. `Queries.dir` gives the locale's direction; it is also the `dir` env condition. Shells mirror logical motion directions and start / end geometry in RTL, and the glyphs design lists (`icon.mirrored`).
- **Placeholders**: while content loads, `ContentView.placeholders` says how many items to draw in the item component's `placeholder` form (design). Data components (item, multiSelectChips, tabBar) must declare one.
- **Content index** (18.0): a content node's value `index` is true while the group spec in force asks for an index and more than one group has items shown.
- **Content nodes, loading and offline** (18.0): a loading content node holds `view.placeholders` item nodes, value `placeholder: true` (empty title, no subtitle or image, `opens` null); every real item has `false`. listRow, gridCard and contentBlock take it as a prop. The content view is `offline` (no retry) with no connection and nothing saved, `offlineStale` with saved items, `error` for a failed load while connected. Its retry sends the content's `dataSource` and page, and core asks for it again (`loadAgain`) with that content's own params. A `contentState` node is made for empty, error and offline; offline is hired as `offlineState` (errorState, setting `cause: offline`, text `content.offline`).
- **Corners**: `expandSurface.cornerTo` — the surface's corners at the end of the growth. The web shell clips the page (and a surface beneath the front layer) to one shape animating from the front layer's rect and corners to the content area.

## 8.0 — params ✅
- The back layer no longer defines filters / tabs / search. Pages hold typed **params**; any slot binds a control to one (role `input`). Header, basic action and panels are just regions of a strict `RegionSet`.
- One `Bar` shape for every header. Repeats, policy reactions, draft vs submit binds and generic derived values (`count`, `summary`) make search predictions on top of filters expressible without engine changes.
- Types: choice · choices · text · flag · number · date (number / date as ranges). URL codec per type; tab URLs now carry the option value (`;tab=B`).

## 9.0 — presentation ✅
- How items are drawn is design: `presentations` map option values of a `view` param (or 'default') to a layout component + an item component. List / grid / scroller are just layouts; switching is a bound control (`viewSwitch`), not an intent.
- Responsive grid (design + platform): `gridLayout` visuals `minColumnWidth` (per layout class), `maxColumns`, `gap`; the web fills `repeat(auto-fill, minmax(…, 1fr))`, capped at maxColumns.

## 10.0 — URLs ✅
- One destination per URL: `/bororo/bororo-a1?f=tag-x` (deck stack + top-page params) · `/dedede/fliboo` (recorded layer) · `/sign-in` (gate).
- Lowercase slugs, '-' for spaces and other separators, case-insensitive matching; text values lowercased, spaces as '+'. Only the top page's url params.

## 11.0 — items are content, param motion by name ✅
- `ItemData { id, opens, …fields }`; presentation items bind `$item.<field>` and carry their own action (play). Role item supplies `navigable` only.
- `ParamSpec.motion` names a choreography rule (`slide`, `swap`, `default`); `axis` only gives the direction. Tabs that fade: `axis: true, motion: 'swap'`.
- `nowPlaying`: a design component, implemented per platform against its player.
- Types: every object shape is named; unions list named members.

## 12.0 — page templates ✅
- A menu closes once one of its items' actions has run: an item node's press is its config action followed by the menu's `closeOverlay`.
- Items say `opens: { template: 'person' }`; the app's `pages` define them. The opened page reads its item through `$opener.<field>` (title, content params, menus).
- `editParam { name, editing }`: the text cursor came into a param's control or left it. It changes nothing itself; a page can react to it (`set: { use: 'editing' }`), as Search does to widen its field while you type.
- `paramPending`: a value was typed or picked that waits to be applied (Search's field reveals its suggestions).
- `paramReselect`: picking the current option again (active tab) can drive policy reactions.

## 13.0 — component interfaces, player in config ✅
- **Roles declare slots.** A header is a ref: `{ "component": "frontHeader", "slots": { "start": [], "title": [ … ], "end": [ …, caret ] } }`. Roles: bar (back header regions, `expanded` slot), frontHeader (start begins with the disclosure), appBar (`expanded`), peek, layout, content states, splash, overlay. Rule: every role-typed ref declares the role's slots, slot refs implement the slot's roles, `max` counts refs shown at once, `last` names the closing role.
- **Front header** always shows and starts with the caret (14.0). Back headers end in whatever the config puts there (sample: user button).
- **Player state**: `$player.current.title`, `{ player: 'queue', of: '$opener.tracks', equals: 'contains' }`, `bind: { player: 'positionMs' }` (seek).
- **Local search** = `morph` (from: icon, to: field). `morphed` = scrolled ∨ `params.searching` ∨ find ≠ ''. `searching` resets on `scrollTop`.
- **Groups**: `presentations.grid.groups = [{ by: '$item.title', key: 'initial', when: sort = name, header, index }, { by: '$item.year', key: 'decade', when: sort = year }]`.
- **Inner sheet** (a player page, 18.0: PlayerPageConfig): `sheet { paramControl?, content }`; state `page.sheet.expanded`; back collapses it first.
- **Drawer** layers: `{ kind: 'drawer', wide }`; their edge, width and scrim are design.

## 14.0 / 14.1 — caret first, rail drawer ✅
- `SlotContract.first`: the front header's start slot begins with the disclosure (caret).
- `AppState.navigation.expanded`: on wide layouts the rail shows its labels in place (not modal; pushes the content), turned by `toggleNavigation` and by nothing else (`navigation.statePolicy`).

## Web shell: one DC per design component
The web shell (Backdrop Nav Skeleton) places the tree's root, drawn by App, which places the rest; every drawn piece is a component `.dc.html` fed its resolved visuals (design) and props (config + core). Surfaces read fills, scrims and shadows from their design visuals. List: platforms/web.json; status: docs/NOTES.md. Motion: `platforms/web/steps.js` plays choreography and component steps. `platforms/lint-web.js` checks the shell, the component DCs and the motion runtime hold no look-and-feel literals (Invariants.dc.html, "Platform check").

## 14.2 — app bar bottom slot ✅
- Role `appBar` gains slot `bottom` (optional, any roles): a row at the bottom edge of the bar that stays when it collapses. The sample album page puts its search (morph, span 'row') and play buttons there; start is ✕ (up).
- Design (appBar page form): top row topHeight 64 on back-layer colours; below it a sheet (front-layer fill + top corners) holding the album info and the bottom row; the bar shrinks from expandedHeight (268) to height (208 = 64 + 144) on scroll. The info stays and its artwork shrinks to infoArtMin.

## 15.0 — collapse-first scroll ✅
- A page's `scroll` collapses its bar first: 0 … `BarView.distance` (expandedHeight − height) shrinks the bar while the content stays put (the page grows); past it the content scrolls by `Layout.contentOffset` = scroll − distance. Scrolling back, the content returns to its top first, then the bar expands. Pages without an expanded slot: distance 0, unchanged. Detail pages no longer need extra scroll room.

## 14.3 — queued event ✅
- A playQueue (now) or enqueue (next | last) that takes effect yields `{ type: 'queued', position, count, from }` (core `playerAction`); choreography rules match `{ event: 'queued', position }`. Sample design (design/choreography.md): the item's image drops into the Now playing peek (onto its image · beside it then tucked behind · after its last control).

## 16.0 — component contracts (replaced by 18.0: roles, refs and slot paths are gone)
- A **contract** is the minimum config and the engine rely on: what a component is supplied from state, what its events become, which slots (refs) or parts (page / surface config fields) it has. A design component may declare more (extra slots); config may use those only on that component. Motion is not part of a contract (parts that motions name are design).
- **Typed refs** replace `SlotRef<R>` (removed): `BarRef`, `FrontHeaderRef`, `AppBarRef`, `PeekRef`, `NavigationRef`, `LayoutRef`, `ItemRef` with typed minimum slots (`BarSlots` …). JSON unchanged.
- **Page / surface roles**: backdropPage · backLayer · frontLayer · appBarPage · pageSheet · sheetLayer · drawerLayer · fullscreenLayer. Their parts are the config's own fields (`Role.parts`, `PartContract { field, role?, optional? }`). Design registers exactly one component per role (`Layout.componentFor`); config doesn't name it.
- **§M2**: per-role `…Supplies` (from state, `roleProps`) and `…Events` (each names the intent it becomes, `roleIntent`). Positions, heights and offsets stay Layout outputs (regions, frontLayer, barView, contentOffset). `activate` runs the ref's action (§20).
- `SlotContext.layer` for layer roles.

## 17.0 — motion as steps
- A choreography rule is a list of steps: `tween` (a piece's properties), `travel` (a copy flies to another piece), `swap` (fade through around the state change, matching old / new pieces), `keep` (a component keeps its old look until a point of another step), `reveal` (shown through a moving shape); `use` runs a named sequence. Steps name pieces (contract slots / parts, component parts, source / target), measure geometry after the commit, pick values by event fields, and run on time (anchored to other steps) or on progress (bar collapse, scroll). Platforms implement the four blocks once.

## 18.0 — component contracts, from scratch
- Config says what exists, as plain data (items, fixed back-layer regions, one header config, named presentations and overlay texts); no components, slots, sides, heights or widths.
- Contracts as data (api/contracts.js) generate their TS; composition hires free components for them; the contract tree joins state, config and composition.
- Schemas inherit one way (`extends` in contracts.js, TS `extends` in api.d.ts): a child writes only what it adds or
  narrows, in `XEntity`, `XContract`, `XSchema` and the parts `XNeeds`, `XComputed`, `XProps`, `XSlots`, `XIntents`
  (intents keyed by name). `layer` and `page` are bases, never drawn: a slot holding one takes every schema that extends
  it. `XGiven` is what a component of the schema is given. Config, state and state policy types extend along the same
  lines (`PageConfig`, `PageState`, `PageStatePolicy`; `LayerConfig`).
- A slot holds another drawn object, one with its own schema; a prop is a plain value about the object itself. Nothing
  crosses twice; `computed` is only for what is written nowhere (NOTES decision 91). No path leaves the schema: a shared
  button is filled into the config (NOTES decision 103), and a slot offered only sometimes says while what
  (`maybe(slot, path)`; TS: the fourth argument of `Slot`).
- A path to a written rule hands over its answer (`config.label`, `needs.param.label`). A slot's gives path may end in
  `$key`: the entry the held thing's `config.key` names (`needs.params.specs.$bind`, `needs.params.prefs.$pref`); of several paths, the first whose key
  it has is read.
- Layout reads sizes through composition (a Look, core/compose.js `lookAt`); createModel takes `sizes`.
- Local search open / closed is engine state (`find`, intents openFind / closeFind).
- Removed: roles, refs, SlotPath, region layouts, ScreenSpec, Layout.componentFor, `resolveRef` / `expandSlots` / `slotPath` / `roleProps` / `roleIntent`; design `implements` / `accepts`.
