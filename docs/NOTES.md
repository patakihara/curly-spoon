# Session notes — Backdrop navigation mockup

## Files
- `api/api.d.ts` — the contract (v15.0.0), language-neutral source of truth · `api/invariants.js` + `Invariants.dc.html` — 105 behavioural rules, plus the web platform check (lint)
- `core/` — the engine: `navigation.js` (state + intents), `layout.js` (state + design → what to draw / how it moves), `interaction.js` (interaction states; `playerAction` → player commands + queued event), `player.js` (optional playback)
- `app/` — `app-config.json` (AppConfig), `texts/<locale>.json` (en, fi, de, pt, he), `load-app.js`, `fake-backend.js` (mock catalog + fixtures; generated filler for scroll testing)
- `design/` — `design.json` (manifest), `tokens.json`, `choreography.json`, `motions/<kind>.{json,md}`, `components/<id>/{.json,.md,.d.ts}`, `load.js`, `build.js` (→ `generated/web/tokens.css`, `generated/android/DesignTokens.kt`, each `.d.ts`), `overrides.js` (Specs Editor patches)
- `platforms/web.json` — components + motion kinds the web shell implements · `platforms/web/motions.js` — every motion player (fade through, shared element, expand surface, enter app, drop into peek, state-driven CSS transitions, scroll-driven rule) · `platforms/lint-web.js` — flags look-and-feel literals and motion code in the shell
- `Backdrop Nav Skeleton.dc.html` — the web shell: only arranges component instances and says when motions run; no values of its own
- Component DCs (one per design component): FrontLayer, AppBarPage, NowPlayingSheet, UpNextSheet, PeekCard, DededeLayer, AccountLayer, IconButton, Button, Chip, Tab, NavItem, ListItem, ListRow, GridCard, ContentBlock, Symbol, Label, Logo, Title, PanelRow, Morph, Fab, DetailHeader, NowPlaying, TabBar, FilterChips, SearchField, Dropdown, RangeField, SuggestionRow, Placeholder, StaleBanner, EmptyState, Carousel, Menu, Dialog, Snackbar, DrawerItem, Artwork, TrackInfo, SeekBar, Row, Bar, NavBar, NavRail, Drawer, Scrim, SignIn, Splash, AppBarSheet. Interactive ones share `interactive.js`.
- `Components.dc.html` (every component × state, from design) · `Specs Editor.dc.html` (edit design values live) · `Backdrop Nav Skeleton v1.dc.html` (frozen pre-model version)

## Vocabulary
- **Deck** — nav bar / rail destination: Browse, Library, Search. Each keeps its own stack.
- **Layer** — surfaces outside the decks: **Now playing** (nowPlaying; sheet with peek = mini player), **Settings** (Dedede; circular reveal), **Menu** (drawer; on wide layouts the rail expands), **Account** (fullscreen).
- **Back layer / front layer** — Material backdrop. Back layer = named regions (header, actions, basicAction, panel); front layer = header + content. Back layer **concealed** / **expanded**; config `collapse`: partial | full.
- **Detail pages** — backdrop pages (artist: back header with detail info, play buttons below, filters) and app-bar pages (album: top row on back-layer colours + sheet with album info and a bottom row: search + play button).

## Navigation behaviour (decided)
- Decks keep independent stacks; switching never touches others; Search resets on opening. New pages push onto the active deck.
- Back: Android back and browser back behave the same on touch; Now playing pops its own pages but is never in browser history; Settings is. The in-app ← / ✕ is the `up` intent.
- Scroll is kept per page and resets when content changes. Collapse-first (15.0): the first scroll collapses a page's bar (the page grows), then the content scrolls; back up, the content returns first, then the bar expands — no extra scroll room needed.
- Local search: 🔍 morphs into a field (also on scroll); ✕ inside it clears and closes it (`searchClosed` keeps it shut while scrolled until 🔍 or scroll-to-top).
- Play / Next / Last buttons (album bottom row, artist actions region) queue tracks; they no longer open the Now playing sheet.

## Layout / presentation
- Devices: Phone 360 (touch), Tablet 720 (touch), Window 720 (pointer), Desktop 1100 (pointer).
- Compact: bottom nav bar; Now playing peek above it → bottom sheet. Wide: navigation rail (Menu expands it); Now playing = side sheet (beside / modal / auto-hiding edge) with a floating peek card.
- Settings expands circularly from its button; covers nav bar / rail, never a beside sheet.
- Front headers 48px (no FABs anywhere now). App bar page: top row 64, sheet from 204 down to 144 on scroll, shadow on its bottom edge.

## Motion (all in design: choreography + motions; played by platforms/web/motions.js)
- Backdrop push / pop (expandFromItem): content fades through; the shared image escapes any clip, then arcs into place (and back on pop); on push the new header, actions and filters slide in after it, staggered.
- App-bar push / pop (expandSurface): the front-coloured surface grows from the front layer into the page's sheet (not the top row); the page fades in. Popping to another deck collapses into that deck's front layer.
- Deck switch: fade through. Layers / sheet / drawer / rail / reveal: state-driven transitions from their choreography rules.
- Queue (event queued → dropIntoPeek): the item's image forms over the original, shrinks onto its top corner, slides, falls into the peek (onto its image · beside it then tucked behind · after its last control, which slide aside and back with a cover + shadow), the peek bounces.
- User scroll moves bars directly (no transition); scroll restores after a page change keep that change's motion.

## API design principles (agreed)
- Separate **config** (fixed), **state**, and **policy** ("metastate": preserve vs reset, defaults, scope) — policy mirrors state shape.
- Typed **input state**: FilterState / TabState / SearchState.
- Content comes from **data** via `dataSource` refs (`ContentData`, `ItemData`); anything may be data but nothing is forced to be (Bororo main filters are config).
- BackdropPageConfig nests BackLayerConfig + FrontLayerConfig; AppBarPageConfig separate. Header properties independent of content type.
- Back layer has `layouts.concealed` / `layouts.expanded` over regions; regions in both stay put, others fade (only animate if they moved).
- Layers: LayerPresentation includes content; layer pages are a fixed set, content partly from data.
- `fromRect` is view-only (motion), not model state.
- Contract v1.1.0 adds: versioning (semver, majors must match), content states (loading/empty/error/offline + retry), focus (trap + restore), single window everywhere.

## Architecture discussion
- Layers: contract (`api.d.ts`) → model (pure, no UI) → presentation (pure geometry/visual values) → design (tokens, components, choreography) → per-platform view/motion.
- Portable to any language: re-implement model against the contract; invariants are the conformance test (portable via JSON fixtures / generated tests).
- Considered Rust core (UniFFI → Kotlin, WASM → web, native desktop). Decision: keep `api.d.ts` as the contract source; Rust is optional later for a shared core / fast desktop; UI stays native per platform. Audio playback is platform-side; player model is portable.
- Flutter rejected (text selection, web IME).
- Real project: Kotlin + web, design system → design → code pipeline. Flexible parts (components, layouts, visuals, motion) live in specs/presentation, not the contract.
- Backend: real backend uses Zod. Plan: keep Zod backend-only; export OpenAPI/JSON Schema; generate client types (Kotlin/TS/Rust). Client-side contract stays `api.d.ts`; optional JSON Schema validation for config/specs.

## Logo (design only, no contract change)
- Geometry from logo.fig: tokens `size.logo.unit` 24, `size.logo.width/height` 237 × 365, `radius.logoBar` 12; visual `bars` = rest heights in units `2 5 13 7 3 11 2`.
- Motion kind `levels` (design/motions): level-meter loop while `playing`; logo uses it on key `levels` (trigger loop, ms = motion.duration.medium, 1–13 units). Reduced → instant. Figma's Easing variable didn't import; uses motion.easing.standard.

## v14.0.0 / v13.0.0 (approved items 1–12)
- Header API was a shape (`Bar`), not a component; slot rules were hard-coded per region name. Now roles carry slot contracts and every component-like part is a role-typed ref (bars, peeks, layouts, FAB, content states, splash, overlays).
- Caret back in the front header (mandatory, `last: disclosure`); back header end = user button (disabled for now); hamburger (edge variant, clipped) beside the logo opens the Menu drawer.
- Player reachable from config (closes the old "logo playing" blocker too: `{ player: 'status', equals: 'playing' }` can drive `logo.playing` — not wired yet).
- Now playing = app-bar page with body + inner sheet (user's pick); Up next rows play their index; Lyrics / Related from the fake backend; ⋮ opens Recently played / Saved.
- FAB play opens Now playing via choreography `layerOpened nowPlaying → containerMorph`.
- Item 10 also covers backdrop pages: person header region `expandedHeight` 216 with a `detailHeader` in the bar's `expanded` slot.
- Fixes after review (no contract change): front header 48 / app bar 56; a header with a FAB grows by `size.fab.edge` (20) at its bottom only. FAB circular, centred on that edge under the search icon, drawn inside the page's content layer so it moves / fades with its page. Back header draws its `expanded` slot (person: art, name, subtitle, counts), collapsing with scroll; the bar title fades in as it collapses.
- 14.0.0 (approved): caret on the start side (SlotContract `first`). Front header 48px (back from 40 at the user's request; caret / search / view switch md); FAB bars +20 at the bottom only; FAB circular, centred under the last end item; peek 48; hamburger half off the edge (logo unmoved); detail info stays when the back layer expands; morph animates icon ⇄ field (container width / radius / fill, field fades in after the split); scroll-driven moves have no transitions; symbol morph only when the same placement changes icon.
- Tapping the active tab toggles (config, every tabbed page: back.expanded on { paramReselect: <tab param> } → toggle — Library tab, person section; Now playing sheet on tab). The person page had no reselect reaction before — it did nothing.
- Wide: logo + hamburger at the top of the rail, Settings / Account at its bottom (config: navigation.wide slots top / bottom; navRail declares them). Back-header hamburger is compact-only. Menus (⋮) on wide open as an anchored popup under their button; compact keeps the bottom sheet. Carousel entries / content blocks padded 10 with radius.md (no gaps; row starts at 16 − padding). Collection pages (albums, books, shows) draw the app bar's expanded slot (detailHeader) instead of the shell's own block; the title fades in and the FAB rides its bottom edge, pinning to the bar when collapsed.
- 14.1.0 (approved): the rail hamburger expands the rail (menu layer, wide 'rail'): one-line pills (icon + label), not modal (content pushed aside), back / hamburger collapse it. Logo stays in the back header on wide too.
- Sweep fixes: local search field spans the bar (title and other end items give way; placeholder readable on light bars); app-bar search spans too; front header ink fills the header; front layer is its own stacking context (its overlays never show through app-bar pages); text-id leaks in aria labels fixed (nav items, clear search, next track); search Enter submits and conceals the back layer (verified).
- Rail review (tablet): collapsed bottom items are centred 48px circles (were left-clipped pills); expanded = pills with labels; floating peek: its controls painted above the Now playing sheet (z-index escaped the card) — fixed by isolating the card; it stays visible as configured (persistsWhenOpen). Filter panel headers mono, uppercase.
- NEXT (user, top priority): nothing in the mockup may be drawn inline — every piece becomes a component DC (rule in CLAUDE.md). Done: IconButton, Button, Chip, Tab, NavItem, ListItem, ListRow, GridCard, ContentBlock, Logo, PanelRow, Symbol, Label, Morph, Fab, DetailHeader (variants shape + layout), Title (variant size sm / lg), GroupHeader, AlphaIndex, NowPlaying (peek, floating card and the bar above an expanded queue are one 48px component; peekCard visuals for the card surface), TabBar, FilterChips (+ choiceChips; `wrap` in panels), SearchField, Dropdown, RangeField, SuggestionRow (shell switched; their sizes / colours moved to design visuals, new tokens color.backLayerDivider / backLayerFill; dropdown / rangeField border now color.chipOutline as drawn). Then (shell switched, values moved to design visuals / tokens): Placeholder, StaleBanner, EmptyState (+ errorState variant), Carousel, Menu, Dialog, Snackbar, DrawerItem, Artwork, TrackInfo, SeekBar, Row, Bar (header / frontHeader / appBar page | layer), NavBar, NavRail, Drawer (new design component `drawer`), Scrim, SignIn (signInPage), Splash. Surfaces (front / back layer, sheets, fullscreen layers) take fills, scrims and shadows from their design visuals; mini-player and peek controls come from the layer presentation's peek header slots (config) instead of shell code. The never-shown tracking header was removed. Components page previews every one of them (plus the item placeholder forms). generated/ rebuilt; rules 102 / 102. Fix: full-size Scrim mounts swallowed every click (the mount box covers the screen even while the scrim is off) — each Scrim now sits in a pointer-events:none wrapper; the scrim turns events back on only when shown. Left in the shell by design: the side panel (debug harness, not app UI) and mock artwork colours (fake backend).
- RULE (user): no mockup-only changes. (Done in this pass — the list below is kept for history.) Values that were hard-coded in the web shell:
  - Now playing sheet: white fill, shadow, handle padding 10 / gap 6, tab inset 16, tab height 48, queue row 48 (thumb 40, pad 4), queue current-row fill, mini player (64 high, art 44) → design components (bottomSheet / tabBar / queueRow / nowPlaying) + config (mini-player controls as refs).
  - Rail: collapsed item 48 circle, expanded pill 48 / padding 12 / gap 12, label size → navRail / drawerItem visuals.
  - Subtitle / filter-header mono font per place → read font.subtitle token.
  - Menu popup sizes, carousel heading inset, detail header fonts, alpha index, FAB size / edge offsets, front-header title font, app-bar title font.
- Screenshot caveat: the DOM-rerender screenshots don't draw masks (logo) and mis-stack some z-indexed children; check in the browser before "fixing" those.
- Components page rebuilt: real DC instances per forced state for interactive components; drawn previews for every other component (grouped). Heavy (≈100 instances) — consider lazy sections.
- Open (mockup / platform):
  - Shared image: open and back on backdrop pages (both directions); app-bar pages fly on open only. Flight timing from the choreography (sharedMs, sharedEasing). FAB → Now playing container morph still not drawn.
  - Backdrop push / pop (expandFromItem, design): no growing surface any more — old content (back + front) fades out, the page opens, new content fades in (ms · split · easingOut / easingIn · scaleIn); the front layer moves to its new top meanwhile; the image flies card → detail on push and detail → card on pop (sharedMs · sharedEasing). The motion id keeps its old name.
  - Layer mistakes (platform code holding design / config values): carousel heading inset 16, rail item padding 12 / pill 48, menu popup row 44 / font 14, detailHeader title / meta font sizes, alpha index sizes, FAB 40 / edge offsets, front-header title font 14. These belong in design visuals (tokens) and should move there.
  - Person page: expandedHeight 272 (config) — the info needed room; detailHeader artSize 96, gap 8, padBottom 24 (design).
  - Now playing reviewed: no divider under its app bar; tab labels one line; tapping the current tab toggles the sheet (config: sheet.expanded on paramReselect tab → toggle; core emits expandedChanged for sheet reactions); expanded sheet leaves a mini player (art, title, play / next) above it; empty Up next says "Nothing playing". Album title vs subtitle overlap seen in screenshots: measured in the browser — no overlap (title 159–183, subtitle 187–201); a screenshot-tool wrap artifact. Shared image on app-bar opens measures the laid-out target and flies with transforms (was choppy).
  - Now playing sheet: white, same shadow as the other sheets, peek 69 (handle + tabs, config), anchored to the bottom; tabs inset 16 with one divider (selected underline overlaps it); queue rows without dividers; with the sheet open the app bar collapses and the mini player sits at the top.
  - Fixed: transitions stayed off after a scroll (fade-through and front-layer move looked gone); detail info wasn't part of the back-layer fade.
  - symbolMorph runs in IconButton on icon change; NavItem / drawer icons don't morph yet.
  - Components page: previews for the new components (symbol, morph, fab, dropdown, rangeField, seekBar, artwork, trackInfo, row, queueRow, drawerItem, frontHeader) and the older ones still missing.
  - api.rs: still 11.0.1 — regenerate for 15.0.0.
  - Logo looks like a white block only in DOM-rerender screenshots (masks not drawn); the mask and PNG load fine in the browser — not a bug.
  - Wide layouts not reviewed after the change.

## v12.0.0 (built overnight, approved)
- Item 4 fixed: page templates (shelf, person, collection) in app-config.json; fake backend sends only data (fields: title, subtitle, image, domain, track / tracks, collectionCount / trackCount, entries). Recursion 1–3 kept (Box in Rust; cheap).
- Browse: carousels (shelves) in a scroller; tapping a shelf opens it as a backdrop child (sort chips, local search, grid). Hosts removed (no data for them); podcasts' Show options drop people.
- Library: re-tapping the active tab expands the back layer (paramReselect). Local search: an icon in the front header / app bars, a thin squarish field once the content scrolls or after a tap; bound to the page's `find` param; the data source filters.
- Open (not done tonight):
  - Regroup api.d.ts top-down (approved) — still dependency-ordered with interleaved sections.
  - Components page: previews for every registered component (carousel, localSearch, menu, nowPlaying, suggestionRow, choiceChips, layouts…).
  - Component DCs share interaction code by copy (IconButton, Button, Chip, Tab, NavItem, ListItem, ListRow, GridCard, ContentBlock each have base()/ripple). Plan: one helper (interactive.js) loaded in helmet; each DC delegates.
  - Dialog buttons: ix passes component 'button' + variant; hover looked missing — check the dialog surface's state-layer role.
  - Shelf pages draw people square (one presentation per shelf); api.rs is a 11.0.1 snapshot (regenerate).
  - Carousel entries aren't individually tappable (the carousel opens its shelf).

## v11.0.1
- api.d.ts is dependency-ordered (define before use). Cycles are inherent (recursive conditions / values; pages ↔ items ↔ intents ↔ actions): one forward reference each, marked 'recursive'. The §N sections now interleave.
- Open (approved, with 12.0): regroup api.d.ts so sections read top-down (shared shapes first).
- Decision: api.d.ts stays the readable source of truth; Rust (api.rs) is a mechanical rendering of it — the boilerplate is generated, not written. Dart rejected for the contract (no untagged unions / flatten; JSON needs code generation).
- api/api.rs: Rust rendering of api.d.ts (generated, for comparison only; not built). Recursion there = Box on the recursive fields — cheap; reason to keep conditions / prop / visual recursion.
- 12.0 proposal: items name page templates instead of carrying page configs (breaks the ItemData → PageSpec → … → OpenIntent cycle); keep recursion 1–3.

## v11.0.0 decisions
- What a component shows (title, subtitle, image) and does when the item opens nothing (play) is component business: ItemData is { id, opens, …fields }, presentations bind $item.*.
- Behaviour vs motion: axis = direction only; ParamSpec.motion names the choreography rule. Config picks a name, design owns the look.
- nowPlaying: platform component (like trackedTitle), not a derived value.
- api.d.ts style: no anonymous object types in fields; unions of named members.

## App restructure (no contract change)
- Decks: browse (one-of filter f: all / music / audiobooks / podcasts + sort in the panel; generic scroller), library (tab: music / audiobooks / podcasts; picking a tab expands the back layer via policy on; panel: show (people / collections / tracks, labels per tab), genre (choices), year / released (per tab) — options from data sources keyed by tab, all scoped per tab; kind picks the presentation), search (q + suggestions repeat in the panel; list / grid).
- Mock catalog in app/fake-backend.js; people open backdrop profile pages (sections: collections / tracks / similar), collections open app-bar pages (tracks, ⋮ menu: play, add to queue, copy link).
- Design: choiceChips (one-of chips), suggestionRow, menu (overlay), gridCard shape variant (square / circle via artRadius). Item DCs draw artwork from the item id (no images in ItemData).
- Mockup: chips / chip groups / suggestions in panels; menu overlay; copyLink shell action (clipboard + snackbar); Nonono peek shows the playing track (shell); app-bar overlay shows the page's real content; placeholder stripes and fake toggles removed.
- Done in 11.0: param motions by name (browse f / sort, library kind / genre / year: swap = fade through; tabs and profile sections: slide); items bind $item fields; tracks play on tap; Nonono peek title = nowPlaying.

## v10.0.0 decisions
- URL = one destination (gate > recorded layer > deck). Routes: bororo / libibi / serere, dedede, sign-in / welcome.
- Slugs: lowercase; runs of non-letter/digit/'.' → '-'. Item ids like 'Bororo — Entry 1' → 'bororo-entry-1'. Sibling slugs must be unique (rule).
- Query: only the top page's url params; lower pages' params are lost on reload (accepted). Text values lowercase, spaces '+'.
- Samples: /bororo/bororo-entry-1 · /serere?q=hello+world · /libibi?tab=b · /dedede/fliboo · /sign-in.

## v9.0.0 decisions
- List / grid / generic were engine kinds; now presentation: a view param + presentations (layout + item components). Libibi / Serere / list-or-grid child pages: `view` (list | grid, data: false; Libibi per tab). Bororo and generic pages: a single `default` scroller.
- Responsive grid: gridLayout visuals (150px min on compact, 200px on wide, ≤ 6 columns, 2px gap). Phone shows 2 columns, desktop 4+.
- `viewSwitch` steps through the view options; the shell computes the next option from role input.

## v8.0.0 decisions
- The back layer API was too opinionated (filters / tabs / search). Pages now hold typed params; controls bind to them (role input, `accepts`). Header, basic action and panel are layout: regions of a RegionSet; the deck back layer is its strict form.
- Tab motion comes from the param, not the UI kind: `axis: true` → paramChanged carries a direction → choreography `{ paramChanged, axis }` → sharedAxis.
- State paths: `params.<name>` everywhere (conditions, binds, scope, persist). Expanded stays engine state (layout depends on it); params may set it through policy `on`.
- Search predictions on top of filters: draft + submitted params (`bind: { change, submit }`, `data: false` on the draft), a repeat over a suggestions source, `back.expanded.on` paramChange. Not added to the sample (ask first).
- Mockup: the basic action renders the bound control by component (filterChips / tabBar / searchField) from role input; child tab pages conceal on a tab pick through policy `on` (was shell code).
- Logo: below 64px the platform draws the design's pre-rendered mark (design/assets/logo-small-4x.png, visuals smallImage / smallBelow) as a mask in the content colour; the bars (and their levels loop) only above. Pixel snapping was tried and looked worse.
- Open: the mockup draws panel rows only as text (no bound controls in panels yet); Specs Editor / Components preview don't show params.

## v7.1.0 decisions
- Placeholders pulse (design only): `motion.placeholder` (pulse, loop, motion.duration.pulse 1200, smooth) on listItem (→ listRow, gridCard, contentBlock), tabBar, filterChips. Component motion keys are free names; the template's trigger says when. Comment in api.d.ts fixed in 7.1.1.
- `placeholderList` removed (unused since 7.0): design manifest, web manifest, component folder.
- Splash appears (design: states entering → enabled; logoOpacity 0 → 1 fade, logoScale 0.8 → 1 move; extraLong2 = 800ms, decelerate). `launch.minMs` 2400 → 1000.
- enterApp reworked (design only): fade through — cover fades out (medium), then back content, front (+stagger), nav (+2·stagger), peek (+2·stagger + peekStagger 80ms) each fade in rising 40px (extraLong, emphasizedDecelerate). Logo flight long (300), emphasized; the screen and the front layer reach the bottom edge of the phone; the nav bar and peek sit on top and occlude it (front content is padded to end above them). The phone background is the back-layer colour: the back layer is the bottom-most surface, so nothing light shows anywhere before the layers above it arrive. Logo levels: beat long + `smooth` easing; stopping settles over `settleMs` (long). New tokens: easing emphasized / emphasizedDecelerate / smooth; extraLong 450 → 500.
- `ChoreoPattern` now covers every event the choreography uses (`launched`, `sessionChanged`, `urlChanged`, `retryRequested`, `focusRestore`, `exit`). `sessionChanged` takes optional `signedIn` (the session after the change): sign-in → `enterApp`, sign-out → fade through. `enterApp` loses its exit-only params.

## v7.0.0 decisions
- Opening (design, no API change): splash shows the logo in `color.accent`, its levels loop running (no text; label is the accessible name); `launch.minMs` 2400. New motion `enterApp` for `launched` and `sessionChanged`: logo stops and moves + shrinks onto the back-header logo while the cover fades (back layer first), front slides up, then rail / nav bar / Nonono peek. Sign-in page shows the logo instead of the circle and plays the same motion. Launch while signed out: the splash logo moves onto the sign-in logo. Sign-out stays a fade through. Tokens: `color.accent`, `motion.duration.extraLong`, `motion.duration.stagger`; splash's `pulse` indicator removed.
- Launch splash; texts as TextRefs in 5 locales (he = RTL); placeholders required for data components.
- Mockup: splash + launched fade-through (Simulate restart / Reset replay it); sign-in ↔ app fade-through (sessionChanged); Language switch in the side panel (dir on the app; tab indicator logical, sharedAxis mirrored); placeholders per item form (list / grid / generic) from the design's placeholder visuals; content-state, dialog, snackbar and gate texts localized.
- App-bar push: the front layer no longer moves. The page and a surface beneath the front layer are clipped to one shape that animates from the front layer's rect + corners to the content area (corners → cornerTo); pop reverses it. Approved by the user — keep as is.
- Open (mockup): remaining hard-coded side-panel / peek strings.

## v6.0.0 decisions
- Motion moves to the design, like components: `design/motions/` declares kinds; choreography (events) and component `motion` (visual changes, press) use them; platforms declare which kinds they implement. The API keeps only the generic descriptor shape and the rules.
- App-bar child fade-through scales the incoming page from 0.92 (`scaleIn`).

## v5.0.0 decisions
- Hide on scroll is for the **back-layer** header (sample: Libibi); the front-layer header never hides.
- Tapping the back layer (outside controls) toggles it.
- Panels size to their content (shell measures, layout stacks, capped so the front header stays visible).

## v4.0.0 decisions
- Back-layer header: right side is always a caret (disclosure role), every backdrop page; it rotates with back.expanded on the expandedChanged timing.
- Panel content reacts to the basic action (slots + includes conditions). Sample: per-filter rows, per-tab rows, recent searches / tips.
- App-bar child: one motion — the front layer grows over the content area (not nav) while its content fades out and the page fades in; it stays grown under the page, and pop reverses it. The mockup drives it with Web Animations on the nodes.
- URL carries filters, tab and query (routes.input 'all'); input replaces the URL; only a search starting adds a history entry, and back clears the search before popping.

## v3.1.0 decisions
- Status states are API (§20): derived by the core from the action (selected, busy, error), the control's value (checked, indeterminate) and input (dragged). Busy blocks activation but isn't disabled. Design keys visuals on declared statuses.

## v3.0.0 decisions
- Naming: model → `core/navigation.js`, presentation → `core/layout.js`. Layers: api (rules) → core (engine: navigation, layout, interaction) → app (config) + design (looks, motion) → platform (draws).
- Player stays in the API as an **optional** domain; `Wire.sync` removed.
- Colour by surface role, size by placement variant, layout facts as conditions in design values; navigation component per layout class in config; all motion from choreography.
- Every turn that changes the API is a release; this one is major (removals / renames / a required config field).

## v2.1.0 decisions
- Every turn that changes the API is a release (CLAUDE.md).
- Mockup: interactive controls are real component instances (one .dc.html per component). The shell only builds their props (slot path, resolve, look, activate); no global interaction table.
- Placement identity: a component instance is its slot path; interaction state is keyed by it. Root cause of the stuck-press, ripple carry-over and shared-hover bugs: identity was built ad hoc per call site.

## v2.0.0 decisions
- The app is a JSON document (AppConfig + design). No functions in config: `encodePage` removed, URL segments = percent-encoded item ids.
- Division of powers: API = roles + state + behaviour (a component-like thing is in the API only if the engine's behaviour depends on it). Config = which roles, arrangement, policies, which component fills each slot. Design = what components look like. Presentation = where/how things move. Platform = draws.
- Headers are slots filled with ComponentRefs (component + props + action + when + slots); values via state paths, derived values, conditions — no expressions.
- Roles: the API can demand a kind of component in a slot (tabBar, filterChips, searchField, item, interactive). Components declare `implements`; the engine supplies role props and maps role events to intents; config only picks the component.
- Design system split: one folder per component (roles, props, states, component tokens in .json; usage in .md; .d.ts generated, extending the parent's props). Tokens that are also groups were renamed `….default` (`state.hover.opacity.default` etc.). `gridTile` removed (duplicate of `gridCard`).
- Inheritance: `extends` (roles union, props/visuals merged, own values win) resolved by `design/load.js`; `variant: true` = drawn by the parent's code. Children: logo (variant of iconButton), chip / tab / navItem (button), listRow / gridCard / contentBlock (listItem). Specs Editor edits the raw design, so a parent change reaches its children; inherited cells show "↑ value".
- Platforms out of the design: no `platforms` in components; each platform publishes a manifest; the rule checks only what the config uses.
- State layers: tinted with the component's content colour ('content'), strength per component (subtle for large surfaces), shape from the component's `radius` visual. Press = ripple from the press point (`ripple` visual + `motion.ripple.duration`; off with reduced motion). Basic-action parts are `chip` and `tab`.
- Pointer focus (after a click) has no state layer; only keyboard focus shows one (layer + ring).
- Specs Editor saves a patch (only changed tokens, visuals, platforms, transitions) under `backdrop-nav-specs-patch`; everything else always comes from design/.

## Open (old list — see the latest sections for current open items)
- Logo `playing` (design prop) is not set by the app yet. Since 13.0 config can reach it (`{ player: 'status', equals: 'playing' }`); only the app-config.json wiring is missing.
- ListItem surfaces (front header, Nonono peek / card / title) use an interaction layer over the surface; nested controls sit above it.
- Back-layer region heights and sheet sizes are config (layout decisions per app); fine as is unless the design should own them.
- Questions for the lead: backend stack, API definition method, where nav lives today, design system → code path, automated checks, playback per platform, desktop plans.
- Map real backend schemas onto §3/§16 data types once the repo is available.
- Possible: config editor section in Specs Editor; screen-reader announcements; notifications.

## v1.2.0 decisions
- §20 InteractiveComponent: six states (enabled, disabled, hover, pressed, focus, keyboardFocus). Disabled = action null (not implemented) or unsupported (unknown type / dangling ref). Idempotent actions stay enabled. Mockup: every unimplemented control is disabled.
- Reselect: depth > 1 → pop to base with motion (`popped`, `depth`); at base → lifecycle event `reselect` on the base page; policy decides (sample: scroll to top + collapse). Only the base page fires `reselect`.
- Actions span domains (nav / player / shell). Mockup: every app control goes through `resolveInteraction`; side-panel debug tools are not app controls.
- Return keeps `back.expanded`: popping back shows the page as the user left it (rule checks every deck × device).
- Tabs: shared-axis X transition from the `inputChanged` event; indicator slides.
- Layer `policy.open` is live (deckSwitch closes the layer if configured; sample: none).

## Hard-coded values check (platforms/lint-web.js)
- Scans the web shell, every component DC it imports and the motion player (`lintWeb`) for colours, px lengths (except 0 / 1px), ms durations, easing curves and two-digit numeric fallbacks after design lookups. Skips lint:off … lint:on regions (simulated devices, fake-backend artwork, debug side panel), data-harness elements, hint-size placeholders and data-props preview defaults. Shown on Invariants.dc.html under "Platform check"; currently clean (0).
- Removed in this pass: the growing surface (bAnim), all design fallbacks (|| 48, || 140 …), loading-stub colours, hard-coded dialog / snackbar strings (now texts), rail leftovers, the never-shown tracking header values. New design values: frontLayer scroll thumb (size, inset, timing), fabEndPad; alphaIndex slotWidth / insetBottom / offsetTop; bottomSheet handleRadius; header / frontHeader / appBar spanInset, detailFade, detailShrink, titleFadeFrom; label slotWidth; localSearch minWidth / width / slotPad; iconButton offsetTop (edge); gridLayout scrollbarGutter; token color.backLayerAlt (palette tweak).
- Not caught by the check: single-digit and unit-less numbers, font names; review those by hand.

## Motion runtime (platforms/web/motions.js)
- Every motion player lives in platforms/web/motions.js (phased fade through / fade / sharedAxis, cover fade, shared element flight, expandSurface, enterApp, timing + easing). The shell only says when (event, elements, commit) — no motion code in Backdrop Nav Skeleton. platforms/web.json `motionRuntime` points at it; lint-web.js checks it too (clean).
- Shared element: elements mark themselves `data-shared="image"` (GridCard, ListRow, ContentBlock, Carousel entries, DetailHeader). The flight waits for the target after the commit and follows it per frame; size and corners interpolate directly (radii clamped to half the box), so circles stay circles. Fixed: the ghost stayed frozen (target lookup ran before the new page existed) and turned square (scale transform distorted the corners).
- Still in the shell, not yet moved: drawer / sheet / rail transitions driven by CSS transitions in the template (durations read from design); circular reveal clip. Candidate for the next pass.
- State-driven transitions (layers, sheet, drawer, rail, circular reveal, app-bar page, expand moves, scroll thumb, placeholder pulse, splash logo) now come from motions.js (css / cssAll / cssFor / flash / pulse) per event — the template only binds `mx.*`. pulse gained design params `low`, `stagger`. lint-web.js has a shell-only `motion` rule (no .animate / style.transition / literal transition lists in the shell) — clean.
- App-bar page → another deck's base (back to start deck, back across decks, nav switch): expandSurface reverse (page clips down + rounds into the destination front layer, which stays put) instead of fade through + front layer sliding.
- Fixed: choosing another song flashed every play/pause control — the player passes through 'loading' and the config's `{ player: 'status', equals: 'playing' }` icons flipped to play and back. Config now uses `any [playing, loading]` (6 places).

## Auralis, the backend (app/auralis)
- `version.json` pins the release of Auralis (a tag and its commit) this app is built against; `openapi.json` is its API, copied by `tools/auralis.mjs`, never
  edited. The tag is the version: on Auralis's branch main the file says 0.0.0 on purpose. Releases promise nothing about what breaks, so compare before moving.
- The rules' `auralis` part fails when a handshake whose path begins with `/api/` asks for what Auralis lacks, when the fake backend answers in another shape
  than Auralis, or when Auralis's Home has a row we neither draw nor list in `NOT_DRAWN` (`browse.js`). A handshake with a `/v1/` path is not matched yet: made up.
- Browse (Sofia: "discover") shows Auralis's own rows in its order, `browse.js`. The shelves we had made up (Artists to know, Popular audiobooks, Authors, Jazz & folk …) and
  the Popular / Newest sort are gone: Auralis has none of them. Its period (last six months / all time) is what the panel sets.

- Songs alone are never a carousel (Sofia): a shelf of only songs is a `rowShelf`, whatever row of Auralis's it is. Featured books are `featureCard`s.

## Mock catalog (app/fake-backend.js)
- Generated filler for scroll testing: +4 albums per artist and 20 more artists (9–14 songs per album, every album ≥ 10 songs); +3 books per author and 12 more authors; +16 episodes per show and 10 more shows. Deterministic word lists; names unique. Search's empty-query results interleave people and collections (24).

## Corner shape
- Squircle corners (radius.shape / radius.shapeScale) tried and removed at the user's request; corners are round. Kept from that pass: contentBlock.artRadius, listRow.thumbRadius, menu.handleRadius (literal radii moved from the DCs into design).

## App bar page (14.2)
- Top row + AppBarSheet (album info shrinking with the sheet, bottom row: search + play buttons). Gate pages (sign-in, onboarding) keep ←; their headers have no expanded / bottom slot, so they draw only the top row (no sheet).
- Open: the field's width needs the buttons' measured width (one extra render after the buttons change).
- Fixed: app bar page icons were dark on the dark top row — header items on deck app-bar pages now sit on surface backLayer (top row) / frontLayer (bottom row), so their colours come from those providers (shell surfaceOfTheme).
- Fixed: opening an app-bar page grew the front-coloured surface to the very top. expandSurface takes `surfaceTo` (motions.js): for a page-form bar with a sheet the surface lands on the sheet (below the 64 top row, sheet corners); the page itself still clips to the full area and fades in. Same in reverse on pop. Checked: surface clip ends at inset(64px … round 16px 16px 0 0).
- Fixed: the first app-bar page open drew placeholders while its component files (AppBarSheet, DetailHeader, Button, ListRow) loaded; the shell now fetches those files at start (no hidden instances — mounting propless components logged an error).
- Fixed: first app-bar page open after load — the content box was placed with the previous top-row height (0) and then slid to 64 over the top row; the top-row height is now set before the content box is placed.
- Fixed: intermittent console error on load — Logo.dc.html read prevState in componentDidUpdate, which the DC runtime doesn't pass; it now compares against its last synced vis / motion.
- Fixed: first app-bar page open showed an empty sheet (its DCs mounting late) — the shell keeps one hidden AppBarSheet instance (real props) so its files are set up before the first open. Its hidden detail image is outside backRef / ovRef, so scoped shared-image lookups never pick it.

## Queue animation (14.3)
- dropIntoPeek in platforms/web/motions.js; checked in the preview: Next slides the peek text aside and back, Last slides the last control aside and back, Play drops onto the peek image. The shell finds the source image (the tapped item's, else the page's detail image) and the visible peek.
- If the peek isn't visible (Now playing sheet open), no animation runs.
- Artist page: play buttons in an `actions` back region below the details (button tone inverse on the back layer). Search deck components warmed up at start.
- dropIntoPeek `corner` param (top | bottom); sample design: top.
- Detail pages always scroll far enough for their bar to fully collapse: the front content (backdrop) and the app-bar page list sit in a wrapper with min-height 100% + the collapse distance (back header expandedHeight − height; app bar expandedHeight − height). Checked: an artist with few albums scrolls 216 (collapse 192), a short album collapses its sheet to 144.
- dropIntoPeek `last`: all controls slide aside together (controlStagger), with a cover in the peek's colour under the leading control (clips the text, coverShadow).
- dropIntoPeek: controls move rightmost first (both ways); the cover's shadow appears only once its edge passes the text's glyphs; the travelling image casts `dropShadow`.
- dropIntoPeek: subtler coverShadow; closing over the queued image shades its leading edge (shade / shadeWidth, clipped to the image).
- Fixed: the front layer's scroll thumb was painted under the content (now z-index 2 inside the front layer). The app-bar page list has its own thumb, running in the visible part below the sheet.
- Fixed (artist push / pop while scrolled): the shared image ghost starts / ends clipped to the visible part of a card hidden under the front header (sharedFlight `clip.from / clip.to`); the page's scroll restore no longer turns off the front layer's slide — motions.js owns the rule (restoreScroll / userScrolled / forMove: user scroll moves bars without a transition, a restore doesn't count as user scroll); the shell only calls it.
- Shared image clip: the cut edge's corners round in with the opening (inset … round 0 → shape radius), no spikes where a straight cut meets a circle.
- Fixed: grey boxes on first open (any component whose file is still loading — group headers, alpha index, search parts) — those are the DC runtime's loading placeholders; the shell's body reset hides them (load errors still show). The warm-up instances stay, so first-open layout doesn't jump.
- Shared image: no more corner rounding hack — a partly hidden image slides clear of its clip, then curves into place (sharedEscape, sharedArc); landing under a clip mirrors it. Artist push: header, actions, filters slide in after the image, staggered (enterDelay / enterStagger / enterMs / enterDistance).
- Local search: ✕ inside the open field (localSearch `end` slot, config: iconButton close → setParams { find: '', searching: false }; text find.close in 5 locales). Scrolling still opens the field; ✕ also sets the page param `searchClosed`, which keeps it closed while scrolled until 🔍 is tapped again or the page scrolls back to the top (policy resetOn scrollTop, plus the page's own search resets). (I first removed the scroll-open by mistake — restored.) Checked: album page search opens, ✕ closes it.
- Local search ✕ now matches the field's text colour: it sits on surface localSearch, which provides content / contentVariant = the text colour (was the layer's secondary ink #444).

- Shared image rewritten from scratch (motions.js sharedFlight): start = the source as seen (rect, radius, inset clip down to its visible part — cut by data-occluder bars / peek / nav bar and clipping containers); end = the target the same way, measured once it exists with its incoming page's motion skipped to the end (atRest). One Web Animations keyframe pair on a copy (left / top / size / radius / clip-path), sharedMs + sharedEasing; real images hidden until it lands; same both directions. The shell's old clip argument and visibleRectIn are gone.
- dropIntoPeek: fall duration = fallScale (12) × √(drop height px) from where the fall starts (fallMs removed). The corner it shrinks onto is raised to minFallHeight (60) above the destination if lower — part of the shrink move, not a separate rise; clipped by the peek during that move (inline clip, cleared after). Empty peek (nothing playing): its image hidden until the falling image lands (NowPlaying data-empty / data-filled-at).
- dropIntoPeek: the landed image rides the peek's bounce (composite add on its transform), which starts only once it lands; the peek's image and the copy stay aligned; `now` removes the copy after the bounce.
- Fixed (my mistake): the controls stopped covering the image in `last` — the fall / rise animations held a clip-path (fill forwards) that beat the close clip; no held clip any more.

- Demo slow motion (motions.js, debug only): every duration in a descriptor passed to the runtime × 2^step, step in localStorage `backdrop-nav-slow-motion` (0 = real speed). Control: "Slow motion" stepped slider in the side panel under Layout width (1× – 16×); changing it re-renders the shell so render-bound CSS transitions pick it up. (Demo.dc.html wrapper removed.)

## 15.0.0 — collapse-first scroll (approved)
- core/layout.js: `barView` → + distance; `contentOffset(page, specs)`. Rules +2 (105).
- Shell: `bindCollapse` (wheel / touch while the bar isn't fully collapsed → scroll intent, preventDefault; a touch gesture that began collapsing keeps scrolling the content by hand), `pageScroll` (native scroll → collapse + offset), restores use contentOffset (clamped to the scrollable range). App-bar list spacer = current sheet height. Extra scroll room removed (front content and app-bar list); padding behind peek / nav bar untouched.
- Not checked on screen: trackpad momentum across the collapse boundary (leftover delta of the collapsing wheel event is dropped).

- Fixed: album (app-bar) pop had no shared image — collapseFrom never ran the flight though the design declared `shared: image`. It now flies the detail image back into the item it was opened from (choreography popped appBar `sharedDirection: reverse`; expandSurface declares sharedDirection).

- Shared image easing: new token motion.easing.inOutSoftEnd = cubic-bezier(.45,0,.1,1) (ease in and out, softer landing) on all four push / pop rules. Soft landing in both directions.

- dropIntoPeek: dropShadow softened to 0 2px 6px rgba(0,0,0,.18) (kept after landing). Alignment: the destination was measured while the peek could still be mid-bounce / mid-slide from an earlier drop — those animations are cancelled before measuring. Next misalignment (my mistake): the live-follow fall kept measuring the peek's image after the hit, i.e. mid-bounce, and handed that bounced position to the tuck — removed; the fall goes to the destination measured at the tap.

- dropIntoPeek next: on landing the copy moves into the peek, just behind its image (z below the art), bounces as part of it, then slides under the art, which covers it — no clip (the clip left a hairline at the art's edge) — and casts tuckShadow on it during the slide. Fixed: cancelling the copy's animations dropped its corner radius back to the source's — now set to the peek image's radius.

- dropIntoPeek is one throw from the tap: the copy's centre follows a single parabola (original's centre → apex → destination's centre; one parabola in space; the run along it eased with throwEasing (accelerate, fast out linear in — as the old fall; standard (slow in) was my mistake) over throwMs (extraLong) — physical gravity timing was tried and dropped, too fast at the end; fallScale removed). Apex: the tiny square's top at the original's top, or minFallHeight above the destination if higher — it always goes up first; it shrinks on the way up and is tiny by the apex. Clipped by the peek while rising. Params corner / shrinkMs removed (the rise time sets the shrink).


- Make-room slides (next: text aside; last: controls aside) had started at the apex time under gravity (0 when there was no rise) — they now start when the image is tiny, as after the old shrink.

- dropIntoPeek: throw duration back to ∝ √(drop height, apex → destination): fallScale 29 (300 px ≈ 500 ms; throwMs removed). Slides back to normal (next: text; last: controls + cover) slow in: closeEasing = decelerate, used for the text return and the image sliding under the art (next) too.

- dropIntoPeek last: the image's clip (and the shade) now follow the trailing control's edge exactly (keyframes where the overlap crosses 0 / size, same easing and delay) — before, a linear 0 → size over the whole close lagged behind the control. Next: slides back use tuckEasing = standard (slow out, ends at rest). Note: decelerate also ends at rest (zero end velocity), but starts at full speed.

- dropIntoPeek last: the cut under the sliding control is done with transforms (an overflow-hidden window moving right, the image inside moving left by the same amount) instead of an animated clip-path — the clip-path ran on the main thread and stuttered against the controls' composited transforms once it tracked their edge.

- Detail page push / pop (backdrop) rewritten from scratch: motions.js `detailTransition` runs the whole sequence (lift + old content out → commit → front surface moves top0 → top1 with WAAPI while visible, new content in + stagger, image copy flies from the source's visible part to the target's, measured after the render settles). Shell: `detailMove` only commits (front layer CSS transition off meanwhile) and hands over elements; a render queue runs the post-commit step after scroll restore (componentDidUpdate → didUpdate + queue). Album (app-bar) push / pop still use expandSurface + sharedFlight.

- Detail push / pop image (backdrop detailTransition + app-bar sharedFlight, both via motions.js cutCopy): a copy flown by transform (translate + scale, sharedMs / sharedEasing), corners on an inner element; no clip-path. Its top is cut where the header meets it; on album pages also its bottom where the peek / nav bar ([data-occluder="bottom"] in NowPlaying / NavBar) meet it. The cut is part of the image (window + counter-moved image, transforms only) and goes from the source's cut to the target's over the flight, same easing.
- Detail push / pop: fixed back-header parts don't cross-fade. Bar marks start / end items and the title `data-fixed` (slot + icon / text); parts in both headers stay put (slide if moved), the rest cross-fade (old ones as ghosts). The back layer's own surface doesn't fade, only its loose content.
- Push crossfade (backdrop + app-bar): fadeMs = long (timing() reads fadeMs for every kind; falls back to ms). App-bar push is a fade through: the old content stays out (fill forwards) until the new is in, then is released under the page (was snapping back mid-fade → overlap).
- Backdrop back headers 64px (config region heights · design header.height). Library: hideOnScroll removed (its two rules now skip; library's headerHidden policy left, unused).
- dropIntoPeek path: straight up, a semicircle as wide as the horizontal distance with its top at the apex, straight down; tangent joins, so vertical speed is 0 at the apex. Apex = min(original top − riseHeight 20, destination top − minFallHeight 60). One eased run (throwEasing) by distance along the path, msPerPx (0.9) × length; shrinks by the apex, clipped by the peek while rising.
- dropIntoPeek next closes like last: holdMs, then tuck + text back together (closeMs long, closeEasing smooth, text stagger).
- App-bar push / pop: the page's sheet (AppBarSheet, data-sheet) starts where the front layer is and slides to its place with the surface (ms / easing); pop slides it back down. The sheet's own fill / corners don't fade or scale (solid, like the surface); only its children and the page's other parts fade (pageParts). Fixed: the push fade-out release cancelled the wrong animation (index shifted), leaving the front content hidden.
- One fade through for the WAAPI players (motions.js fadeOut / whenOut / fadeIn): detailTransition and expandSurface both fade the old out, and only when that has actually finished (not a timer) commit / start the new fade-in. Fixes the backdrop pop cutting the old content at ~⅓ opacity (the commit timer fired before the fade-out, which started a frame late, had finished). phased / cover (CSS transitions via shell state) keep their timer form, same timing().
- App-bar push / pop: no page growth. The page shows only in its top revealBand (100) px, still, and from its sheet's top down — that edge moves with the sheet; scaleIn 1. Only the sheet moves. (My mistake before: only the parts above the sheet were cut, so the page's dark container showed everywhere else.)
- AppBarPage.dc.html: the app-bar page was drawn inline in the shell (rule break); now a component the shell places once. It marks what fades (data-fade: rows, top row); its fills (surface, back-layer fill, track list fill, sheet) stay solid in push / pop. Fixes the dark back-layer fill showing under the faded track list.
- Shell no longer draws UI itself: the front layer (surface, expand surface, content, scroll thumb), the Now playing sheet (bottomSheet / sideSheet), its inner Up next sheet (bottomSheet: handle, tabs, queue rows), the peek card, and the Dedede / Account layer pages are component DCs the shell places once (mount display:contents, so placement is unchanged). Checked: Browse, artist push / pop, album push / pop, Now playing (sheet + inner sheet tabs), Settings, Account, wide layout (side sheet).
- Content renders under the peek / nav bar / rail: the front layer runs to the screen bottom; its scroller pads by screenBottom instead (checked: front + scroller bottom 760 = screen; fully scrolled, the last item ends at 632, above the peek at 656).
- AppBarPage is preloaded (hidden instance, no live refs) so the first open after load finds its sheet / fading parts.
- Rules: fadeMs declared on expandFromItem; dropIntoPeek's 2px overlap is design (cutOverlap). API header comment says 15.0.0 (was 14.1.0). 103 pass · 2 skipped · 0 fail; web lint clean.
- The demo's Slow motion control was at 4× during today's measurements (shared localStorage) — my earlier "fade stuck at 1.00" readings were at 4× time, not a bug I've shown.
- Fade through everywhere: backdrop detail header parts that differ now fade through (old ghosts out, then the new parts in; matched parts stay). phased (deck switch, param swaps…) and cover (splash / gate) start each phase's timer only once its transition is drawn (afterPaint), so the old is fully out before the new comes in and the new fully in before the style is released (were timed from the call, a render early).
- Fade through is design: one look in tokens motion.fadeThrough.{ms 300, split 0.3, easingOut, easingIn, scaleIn 1}; every fade-through rule (deck switch, param swap, sign-out; the fade in expandFromItem / expandSurface / sharedAxis) reads them — push and pop alike. Which parts fade is design too: expandFromItem fixedParts ('stay' | 'fadeThrough'); expandSurface fadeParts / slideParts by AppBarPage data-part names (rows · bar · list · fill; sheetContent). Changes in look from unifying: pops' fade 250 → 300; deck switch / sign-out / param swap 250 → 300 and no 0.92 scale-in; swap / sign-out now use the accelerate / decelerate curves.
- Design checks (design/checks.js — design data, not engine behaviour, so not api/invariants.js): every declared motion param gets a value (rule / template or default); motion params that name parts (param `parts: <component>`) name only parts the component declares (component `parts`, design-only — core ignores it), and every platform implementing the motion lists them (manifest `parts`). appBar parts: fill · list · rows · bar · sheet · sheetContent.
- Player defines no look of its own any more: fade split / scale (fade.json split 0.5, scaleIn 1); dropIntoPeek bounceAt 0.4, tuckShadowIn 0.3 / Out 0.8, coverShadowRamp 0.05, controlOrder 'endFirst', apex 'higher' — values unchanged, now design. A missing easing logs an error. fadeThrough no longer declares `easing` (it uses easingOut / easingIn).

## Component contracts (16.0.0, released — see CHANGELOG; items below still open)
- 16.0 done: typed refs, 8 page / surface roles (parts = config fields), §M2 supplies / events, roleProps / roleIntent mappings, Layout.componentFor, 4 new rules. Changed from the draft: supplies hold only state-derived values (backLayer expanded / headerHidden, frontLayer position, pageSheet expanded, layer open / form / side); regions, offsets and content state stay Layout / query outputs (core navigation has no specs or measurements). Rules 106 pass · 2 skipped · 1 fail: backdropPage (and likely appBarPage, sheetLayer, fullscreenLayer — the rule stops at the first) not in platforms/web.json; the web DCs for them are the next step. app-config.json changed only in contractVersion. Roles single source done: api/roles.js → core (ROLES), rules, design/build.js; api.d.ts §M2 generated by api/gen-roles.js (rolesDtsInSync checks it — not yet shown on the Invariants page). Rules 107 pass · 2 skipped · 1 fail (same: web manifest). The web loaders (shell loadModules, Invariants run) now resolve relative imports inside blob-loaded modules (load each dependency the same way, rewrite the specifier); core imports api/roles.js normally. Components.dc.html / Logo.dc.html load only design/load.js and core/layout.js (no imports) — unchanged. Still open: generated .d.ts for the new / changed design components (build.js not rerun).
- Two meanings of "parts": Role.parts (API, 16.0: the config fields a page / surface role draws) vs design component `parts` (appBar: names motions animate). Different things, same word — rename one (open).
- Direction: typed contracts = the minimum config and engine rely on, not a full shape. Config fills what the contract guarantees; a design component declares its own full shape (may be bigger: extra slots, parts); a rule checks config only uses what the contract or that component declares. Config types stay the parts (app-config.json mostly unchanged). Motion is not in contracts: parts that motions name are design (component `parts`, design/checks.js); the API only types that design data may declare them.
- Contracts per place (from api.d.ts + core):
  - backdropPage: parts back → backLayer, front → frontLayer. title / params reach components only through refs; id = identity (slot paths); kind = which shape; policy engine-only.
  - backLayer: parts regions (header bar + slot regions), layouts; supplies expanded, headerHidden, per-region top / height / opacity / interactive; emits toggle (toggleOnTap) → toggleExpanded.
  - frontLayer: parts header → frontHeader, content; supplies position, content offset, content state; emits scroll, retry.
  - appBarPage: parts header → appBar, content | body, sheet → pageSheet; supplies content offset, content state; emits scroll.
  - pageSheet: parts header → bar, content; supplies expanded; emits toggle.
  - sheet layer: parts open page, peek.header → peek; supplies open, form, sideMode; emits open (peek tap), close.
  - drawer layer: parts open page; supplies open, form; emits close (scrim).
  - fullscreen layer: parts open page; supplies open.
  - Existing roles: slots become minimums (a rule forbids extra slot names today).
- To settle:
  1. Drawing-only values in config (region height / expandedHeight, peek.height, peekHeight, drawer width, coversNav) → design (user: design). Core reads several (regions, frontLayer top, barView, geometry) → it reads design visuals instead; how design addresses config region names is open. Major.
  2. core/layout.js peekPlacement literals 32 / 16 → design.
  3. Settled (decision 106): the front layer's position has one set of words, FrontPosition.
  4. PageConfig.id means a hand-written name in config and a computed path at runtime (templates are overwritten with parent id + '/' + item id; layer pages are found by id). Drop it from page configs; runtime pages get `path` (user: path). Major.
  5. Role events with no intent mapping in core roleIntent: interactive / fab activate, overlay close, emptyState / errorState / staleBanner retry; plus surface events the API doesn't declare (back-layer tap, peek tap, scrim tap, sheet drag).
  6. API types missing fields design / platform use: ComponentDef.parts, MotionParam.parts, PlatformManifest.parts / motionRuntime (added in an "Unreleased (no contract change)" block).
  7. queued missing from ChoreoPattern (14.3); core matches() ignores position, so all three queued rules resolve to the first; the invariant's event list lacks queued.
  8. Two ways config names a component: refs vs bare ComponentId (splash, contentStates, OverlaySpec.component) — 13.0 made refs the rule and left these three.
  9. Token audit (design only, no API change): component visuals hold literals that duplicate tokens (bottomSheet / peekCard fill "#fff" = color.surfaceRaised; peekCard radius 12 = radius.md; backLayer panelDivider rgba(255,255,255,.15) vs color.backLayerDivider .2; header height 64 repeated in config; appBar page-form heights 208 / 268 not tokens) and whole categories have no tokens (shadows ≈15 literal strings, type sizes, most opacities). Earlier passes moved values from DCs into visuals as literals. Plan: list duplicates → point them at tokens; propose shadow + type-scale tokens.
- Also found, not decided: FullscreenPresentation has no design component; Specs.screens unused; nowPlaying (design) claims to be the peek but implements no role and config doesn't use it; signInPage, trackedTitle, revealFromItem unused.

## Component DCs rebuild (agreed, starting)
- The existing DCs' look is what the user has been reviewing (keep it); their DOM / structure is not trusted (rebuild). Order: leaves → bars → surfaces → pages. A new DC takes its design component's name; the old one is deleted when the shell switches to it. DCs without a design component (Bar, EdgeHandle, Scrim, Placeholder, AppBarSheet, UpNextSheet, NowPlayingSheet, DededeLayer, AccountLayer, PeekCard, SignIn, NowPlaying) go once their real counterparts exist. User OK'd shell edits for the switch.
- Convention for every component DC:
  - props = the design component's `props` (role-supplied ones included, filled by the shell from roleProps) + `visuals` (resolved by the shell: resolveVisuals for its state / variant / surface / env) + `ix` for interactive ones (the interaction view + handlers from interactive.js);
  - slots: a prop per slot holding the resolved child refs (ResolvedRef[]), drawn through one renderer (see open question);
  - every slot and declared part is marked `data-piece="<slot|part>"` (motion pieces, 17.0); no other data-* markers;
  - events leave only as the role's events (`on<Event>` props → roleIntent in the shell) or `activate` (the ref's action); no shell state or app knowledge inside;
  - no literal look values: everything from `visuals` (lint).
- Done: Symbol (parts glyph; props icon / fill / weight / grade / opticalSize, a prop wins over the same-named visual), Label, Title (dropped the undeclared `height` prop; the bar row centres it). No literal fallbacks left in them.
- Open (asked): (a) a component drawn with another design component inside (iconButton → symbol, symbol.md says so; iconButton.json doesn't declare it): where the child's visuals come from; (b) `variant: true` = "drawn by the parent's code" (logo, caret → iconButton), yet Logo.dc.html exists — rule "one DC per design component" vs variant.
- Open: rendering a slot's children needs one place that maps a ResolvedRef's component id to its DC (today Bar has a per-kind sc-if chain). That mapper is platform plumbing, not a design component — allowed? (asked)

## Motion as steps (17.0.0, in progress — agreed)
- Why: motion kinds were black boxes: choreography picked a kind and set numbers; which elements move was decided by the web player through DOM markers the DCs put down (data-peek, data-shared, data-fixed, data-sheet, data-occluder, data-part), none declared in design. Found by reading platforms/web/motions.js (dropIntoPeek 379–504, detailTransition 154–207, expandSurface 298–345, enterApp 350–373).
- Agreed: four blocks (tween · travel · swap · reveal) + pieces (contract slots / parts, component parts, source / target, step copies, lists) + measures + ByEvent + clocks (time with anchors · progress on bar / scroll / contentOffset) + loop / stagger / hold + conditions. Scroll: progress clock (collapse-driven fades / shrinks become choreography; header detailFade / detailShrink / titleFadeFrom are shell meanings today), scroll as a tweenable prop (scroll-to-top, scroll-into-view before a travel), pinning by live edges; momentum across the collapse boundary, scroll-to-top, sticky / snap are design. Scroll itself is broken (separate).
- Travel: whole by default; `from: 'visible'` + `cutBy` (declared pieces) keeps the clipped start where design wants it (the bad case: an image under the front-layer header — or scroll it into view first).
- Platform mechanics stay in the player: sampling paths into keyframes, overflow-window tricks instead of clip-path, measuring at rest, z-index of copies, cleanup.
- Done (step 1): types, core (stepsFor / componentSteps, pattern matching on every field), design data as KindSteps, rules +2, checks / overrides / Specs Editor follow. Nothing moves differently yet (same kinds, same values; queued now picks its own rule — the three rules had identical values).
- Next: port shared image, detail push / pop, app-bar push (its fadeParts / slideParts named workaround pieces — needs a redesign in real pieces), the rest, onto the step player (decision 76); measure each; remove KindStep.

## Component contracts, from scratch (agreed 2026-10-08, with Sofia)
Restart of the component model from the v1.1 design (docs/v1-recollection.md); replaces roles, refs, supplies / emits,
roleProps / roleIntent and Role.parts once built. Starting point: the backdrop page (back layer, front layer, their headers).
- **Config** (app/app-config.json) says what exists, as plain data. No slots, no look values (no region heights, no sides).
- **Contracts** (API) say what each drawn config object offers: its config, its values (from State, queries and Layout
  outputs alike), the intents it accepts, and its children (config fields that hold other drawn objects). Engine-only
  config (policies, routes, layouts …) is never a contract's subject.
- **Free components** (design): props, events, slots, parts, visuals. They know nothing of the API. A free component may
  be built from other free components inside design (iconButton draws a symbol).
- **Hired components** (composition): one free component hired for one contract, with clauses and variant picks. One
  hire wraps exactly one free component and meets exactly one contract. Look changes for a job are variant picks only,
  never values.
- **Clauses** connect the two sides: prop ← a contract path, event → an intent type, slot ← a child. A clause is implied
  where the names already match; only mismatches are written. Tools list which clauses were implied.
- **composition.json** (new file, after config) places only hired components, by config kind, with per-page exceptions.
  It also decides arrangement (which side of a header an item sits on).
- Slot vs part: a slot is a hole filled from outside (by the hire composition picks for a child); a part is a piece a
  component draws itself, named so motion can address it (web components' ::part). Role.parts (16.0) was slot-like.
- Style: every type named; no `Record<string, X>` in API sketches (use a named spec type with a named key type).
- Rejected: clause sets on the component (design would hold API names and grow a set per job); separate adapter files
- Tokens: a hire's fixed values are tokens minted for it (`<hire>.<name>`), each aliasing a design token, as Sonora's
  tokens alias their scales (`--surface-fg: var(--neutral-50)`). Composition holds no literals.
- Built (18.0.0, branch component-contracts-switch): api/api.d.ts (config, contracts, composition types), api/contracts.js
  (single source; api/gen-contracts.js writes the TS), app/app-config.json (converted by script), app/composition.json,
  core/compose.js (placements, sizes), core/contracts.js (the contract tree), api/composition-rules.js. Findings: fixed back
  regions (header · actions · basicAction · panel; panel only expanded) fit every page; every back title is the page
  title; every front header starts with the caret; every control maps from its param's spec (choice → chips, axis →
  tabs, choices → filter chips, number range → range field, draft → search field; one exception: Library sort is a
  dropdown). Design would need: events on interactive free components, `items` slots on layouts, a `content` slot on
  panelRow, slots on backdropPage / backLayer / frontLayer for their children, top / contentOffset props on frontLayer,
  icon tokens.
- Motion: no step names a piece yet (all 48 are kind steps), so nothing breaks. Pieces become `<contract>.<child>` and
  `<free component>.<slot|part>`; hires are never named by motion.
- Decided (Sofia): the engine owns the local search's open / closed state: FrontLayerState.find { opened, closed } with a
  mirroring FrontLayerStatePolicy.find; intents openFind / closeFind; open = (scrolled and not closed) or opened or text not empty.
  The params searching / searchClosed and the morph condition leave config. Content params: a named list (ContentParam).
- Decided (Sofia): items always open a detail page; bare songs do not belong in carousels (sample data to change). An
  item may hold entries (ItemData.entries, from data); data decides which shelves exist. The front header and the back
  header become one free component (`header`), the front-header hire picking a variant. Contracts as data generate the
  TS (roles.js pattern); the contract list doubles as the marker of which config types are drawn.
- Rule (Sofia): as few free components as possible; merge similar ones; inherit wherever possible (variants for looks).
  Proposed tree (69 design components today → about 17 roots):
  text ← label, title, panelRow, groupHeader, trackedTitle · symbol · artwork · morph · row · alphaIndex · seekBar ·
  interactive → button ← chip, tab, navItem, drawerItem → iconButton ← caret, logo, viewSwitch, fab ·
  interactive → listItem ← listRow, gridCard, contentBlock, carousel, suggestionRow, queueRow ·
  choiceGroup ← filterChips, choiceChips, tabBar · field ← searchField, localSearch, dropdown, rangeField ·
  header ← frontHeader, appBar (+ the peek's row) · info ← detailHeader, trackInfo · layout ← grid, list, scroller ·
  surface ← backLayer, frontLayer, bottomSheet, sideSheet, drawer, peekCard (+ empty backdropPage, appBarPage,
  sheetLayer, fullscreenLayer) · message ← emptyState, errorState, staleBanner, snackbar · dialog ← menu ·
  navigation ← navBar, navRail · page ← splash, signInPage. nowPlaying (peek content) = row of artwork + info + buttons.
- Decided (Sofia): a shelf is an item holding entries (Browse's carousels; fake-backend shelfItem already says so). The
  page template `shelf` becomes `shelfPage` (draft pages.json; app-config.json / fake-backend opens at the switch).
  (a second place to look, no home for per-job looks).

### Decisions made while Sofia slept (2026-10-09, 00:15–02:13) — review these
Each was my call; say if you disagree and I redo it.
1. The draft lived beside the old API until it was whole; it has now replaced api.d.ts / app-config.json, and roles.js,
   gen-roles.js, the draft files and the ref / role rules are deleted.
2. The back layer has fixed regions (header · actions · basicAction · panel; panel only when expanded) instead of free
   regions + layouts. All five backdrop pages fit; a page wanting another region would need an API change.
3. One header config and contract for the back header, the app bar and the peek; composition tells them apart by the
   contract they sit in (Placement.within).
4. Items are named (ItemName) so composition can single one out (menu, up, playNow …). Names came from the icons
   the converter found; they are config names now.
5. Icons are looks: composition picks them through hire tokens aliasing new design tokens (icon.menu …). Deck icons
   left DeckConfig for the same reason. Buttons whose icon changes with state carry `state` (a name such as 'pause'),
   and composition maps it to tokens.
6. A presentation keeps `itemAction` for items that do not open (bare tracks play; queue rows play their index). Sofia
   said shelves' entries always open; this keeps tracks in lists playable.
7. Overlays lose `component` and `props`: composition picks the component by kind; texts become named texts and a
   menu's items become button items.
8. The built-in caret's label comes from fixed texts (backLayer.reveal / backLayer.conceal), as the find ✕'s comes from
   find.close: core reads these text ids.
9. Content states (empty / error / stale banner) are children of the content contract; composition picks their
   components (was AppConfig.contentStates).
10. Merge tree for free components (above) is my proposal; applied when design moves to the new model.
11. Breakpoints.railWidth (80, config) duplicates navRail's design width: it leaves config; the side-sheet and rail
    widths reach sideMode as model `sizes` (see the switchover plan).
12. ContentView loses `component` / `banner` ids (composition picks content-state components); keeps the state, whether
    items show, placeholders, retry and whether the stale banner shows.
13. Placement identity (SlotPath) becomes the contract tree's path keys (core/contracts.js), so interaction state still
    belongs to where a component sits.
14. Peek detail is drawn by detailHeader with a new `peek` layout, the player's artwork + track info by a new `player`
    layout (the `info ← detailHeader, trackInfo` merge). Values copied from artwork / trackInfo, gap between art and text
    guessed (12 / 24). The DetailHeader DC does not draw these layouts yet: the shell still draws the peek and the player
    with the artwork / trackInfo visuals.
15. The generated token files (generated/) were stale at the baseline; regenerating them also brought in older design
    changes (fadeThrough tokens, header height 64).
16. Items whose `when` does not hold stay in the contract tree with `shown: false` (the contract note said lists hold
    only shown members): the old shell kept them drawn at zero width so they fade in and out (Library's filter summary).
    So a hidden item still needs a placement (the menu button is placed on wide too).
17. A new clause, PropText (prop ← a design text): range field labels (range.from / range.to moved from app texts to
    design texts) and content-state texts (content.empty / error / stale). contentState lost its `text` value.
18. Design may mark props optional (`optional`, inherited): a button's icon, the logo's inherited icon, search / seek
    options. A new rule says every other prop of a hired free component is fed by a clause or a same-named value.
19. Contract values were widened to feed props by name: item (title, subtitle, image, shape, current, navigable — `item`
    itself went), input (label, min, max), switch (options), navigation (selected), overlay (title, body, confirm,
    cancel, text, action; OverlaySpec.texts is a named object now).
20. backTitle and appBarTitle were the same hire: merged as pageTitle (a new rule flags duplicate hires).
21. Menu items get icons through hires by name (playNowMenuItem, playLastMenuItem, linkMenuItem; icon.link added) —
    the converter had dropped the old icons.
22. The inner sheet's peek height (69) was dropped by the converter: back as design token size.pageSheet.peek, minted by
    the pageSheet hire.
23. Opened pages keep their template in page state (`template`), since composition's page exceptions name templates
    while opened pages are ids like browse/Arcadia.
24. Instance ids are contract-tree keys; the shell makes its own keys only for instances the tree has no node for
    (the peek card, the Dedede circle, dialog buttons) and reads surfaces from the key prefix.
25. Episodes open an episode page (template `episode`, like an album's without the track list); Fresh episodes stays a
    shelf of episodes (Sofia asked for this mid-night). Inside a show's page, tapping an episode now opens its page
    instead of playing it.
26. The 12 old invariants that tested refs, roles, slot paths and repeats are deleted, not ported; the composition rules
    and the contract tree replace them. Later the same night six more went for the same reason (supplied props, role
    slots, surface parts, role events, roleProps, one component per surface role) and "content state components are
    registered" (config no longer names them).
27. An app-bar page may have neither content nor body (api.d.ts comment amended in 18.0.0: "at most one"). The episode
    page is only its header; the alternative was an empty `body: []`, but the shell reads a body as "player-like page"
    (transparent header, no title), which would have changed how it looks.
28. platforms/web.json lists backdropPage, appBarPage, sheetLayer and fullscreenLayer, since composition hires them and
    the web platform draws them. Only appBarPage has a DC of its own (AppBarPage); the other three are drawn by the
    shell's arrangement (BackLayer + FrontLayer, NowPlayingSheet, DededeLayer / AccountLayer) until the one-renderer step.
29. Design `implements` / `accepts` keys are removed: composition alone says what fills a contract. "Interactive" is
    design inheritance (extends interactive), not a role. The Components page's chips now show the contracts composition
    hires each component for.
30. "Every surface a component is placed on provides every colour role" is skipped, not ported: surfaces per contract
    node are not derived yet (the shell reads them from node keys).
31. design/write-generated.mjs writes the design outputs (tokens.css, DesignTokens.kt, every component .d.ts, notes
    from the .md's first paragraph). The token files come out byte-identical; the .d.ts files had been empty since the
    baseline export and now carry their props (tsc --strict: 0 errors). CLAUDE.md's file layout now lists the script
    (a one-line CLAUDE.md edit made without asking, since you said not to ask overnight; revert if unwanted).
32. The renderer question ("is a component id → DC table allowed in the platform?") is decided yes, as platform
    plumbing: it names no look or behaviour, only which file draws a hired free component (web.json already says which
    components the platform implements). The one-renderer step builds on it: node → hire's component → its DC, fed the
    node's props, slots and events. Not started tonight (time).
33. api/api.rs (an unused 11.0.1 Rust snapshot) is deleted as superseded; RUST.md says to generate it when the Rust core
    starts. CLAUDE.md's "How it works" and file layout now describe 18.0 (contracts, composition, the contract tree)
    instead of roles and refs — a CLAUDE.md edit made without asking; revert if unwanted.
34. The icon font is served from the repo (design/assets/fonts: Material Symbols Rounded, the same Google Fonts query
    the DCs linked, all four axes, Apache 2.0) — Sofia asked; it works offline and in headless checks.
35. A DC that draws a design component inside itself gets that component's resolved visuals from the platform as
    `<component>Visuals` (SearchField and SuggestionRow: symbolVisuals). Before, they passed Symbol only a size, so its
    font family resolved to 'undefined' and the glyph showed as the word "search" (old mockup too).
36. Layer headers draw their config (Sofia, 2026-10-09: "today's look except dedede should get back"). The old shell
    ignored parts of it. Config now matches today's look: Dedede's and the Recent / Saved pages' search fields, play
    buttons and action-less ⋮ are removed; Dedede's first page keeps `up` (back arrow) with closeLayer, since up does
    nothing on a layer's first page; composition hires closeButton for Now playing's collapse on wide.
37. The logo opens the drawer on compact (Sofia, 2026-10-09: the ≡ at the edge is hard to hit). API 18.0.0 amended:
    LogoItem gains optional `action`, the logo contract sends `action`. Actions have no conditions, so config gives the
    decks' logos the action and composition decides per layout: pressableLogo (press → action) on compact, the inert
    logo elsewhere. The drawer's own logo has no action. The ≡ stays.
38. A press never changes a control's size (Sofia, 2026-12-28); its tint and disc answer it.
39. Decision 35 corrected: the platform passes Symbol's visuals resolved without a surface (no colour, so the glyph
    inherits its parent's ink, as before) and the parent sets padEnd 0 (it spaces its own children). The first version
    passed back-layer visuals: white and 8px after the glyph. Fixed in the same day's work (search, drawer, rail); the same
    bug, fixed the same way, in Carousel (shelf chevrons), Menu, EmptyState, StaleBanner and EdgeHandle.
40. Names (Sofia, 2026-10-09): a config type's state, policy and contract take its full name — BackLayerState,
    FrontLayerState, PageSheetState; every policy is a state policy (StatePolicy<T>, XStatePolicy, config field
    `statePolicy`; PersistPolicy unchanged, it is about storage); BackLayerRegionName / BackLayerRegionView, and
    RegionInstance (same fields) removed. Page states share PageStateBase<C> (config · opener · template · params).
41. Param controls (Sofia, 2026-10-10, discussed and approved): the back layer's basicAction + panel are one list of
    rows, `back.paramControls`: a row is { controls, shows: 'always' | 'expanded', when? } (split into two lists by
    decision 46), a control is { bind,
    options?, when? }. The words are the param's (ParamSpec label / placeholder). A param may wait to apply
    (ParamSpec.apply 'onApply'): its changes go to the page's `pending` (path `pending.<name>` reads pending, else
    applied) until applyParams; discardParams drops them; setParams { apply: true } applies at once. A control's values
    give every option with `selected`; a chip, tab or suggestion sends its own option (change → setParams, toggle →
    toggleParam, pick → setParams + apply). Search: `qd` is gone; `q` is 'onApply'; the suggestions are a second control
    on `q` with its own options (data source `suggest`, prefix `pending.q`), drawn by a new design component
    suggestionList (one suggestionRow per option; SuggestionList.dc.html). Composition tells the two `q` controls apart
    by ParamMatch.options (the control brings its own choices). A row's label is its first control's (my call: panelRow
    needs the text "Sort by" from somewhere; a row has no words of its own).
42. Pending changes are not param changes (my call): no paramChanged event, no policy reactions, no motion. So typing in
    Search no longer resets the back header's hidden state or the front scroll on every key (both resetOn
    paramChange); submitting does. Looks the same in all 16 screens.
43. Layout counts the controls region as 'always' rows × backLayer's basicHeight (60); a row's `when` is not counted
    (Layout has no conditions). Every page today has one 'always' row.
44. More (Sofia, 2026-10-10, approved as discussed): a control may offer "More" (`ParamControlConfig.more:
    { paramControls? }`; default: one row, a control for the same param with all its options). Which More is open is
    back-layer state (`BackLayerState.more`: params, newest last); intents openMore { name } / closeMore; event
    moreChanged { name, opened } (choreography: the same front-layer move as expandedChanged). Opening reveals the back
    layer; back and up close the newest More before anything else; concealing closes every More (however it is
    concealed). The open More is the whole back layer (Sofia, same day, correcting my first take, which kept the header
    and the 'always' rows): the panel region holds it at the top, every other region fades out and takes no input, and
    the front layer sits below it (backLayer visuals morePadding / moreDivider for its panel). Its contract `paramControlMore` (title: the param's label;
    closeMore; children: its rows) is drawn by a new design component morePanel (✕ + title; its rows follow it, like a
    panelRow's); inside a More, choice / choices params are drawn by a new checklist (one checkRow per option, a check
    on the selected). How many options a chip row shows before its More chip is design (filterChips `moreAfter`, 4);
    the More chip shows only when some options don't fit (or the More has rows of its own); their order is config's; the chip's word is the design text `more.open`. Rule: at most one control per page param
    has a More. Sample: Library's genre.
45. Option components (Sofia, 2026-10-10: "the tab bar component declares that its children must be tabs"): design
    says which component draws each option of a control, `ComponentDef.option` (tabBar → tab, filterChips → chip, and
    choiceChips through extends, suggestionList → suggestionRow, checklist → checkRow). A design check (design/checks.js)
    requires it to be registered and interactive. The shell reads it (also for the Now playing sheet's tabs) instead of
    naming tab / chip / suggestionRow / checkRow itself; the More chip is drawn as the chips' option too.
46. Two groups and a scrolling panel (Sofia, 2026-10-10, approved; names hers): a row no longer says when it shows
    (`shows` removed); the back layer has two lists, `controls` (shown concealed and revealed) and `panel` (shown only
    revealed). The panel is the part that scrolls: Layout holds it to the room above the front layer's header
    (BackLayerRegionView.height) and says `scrolls` when its content is taller; the header, actions and controls rows
    stay put. Before this nothing scrolled: a tall panel's bottom (Library's year range) hid under the front layer.
    An open More scrolls the same way; its ✕ bar stays at the top (morePanel `pinned`, on its own `fill`). The scroll
    offset is not engine state (nothing in the engine depends on it). Also found: the composition rules' list of drawn
    places still used the pre-param-control shapes (basicAction, old panel rows, `input`), so since decision 41 they
    had not checked any param control; they now walk controls, panel, each More and the sheet's paramControl.

### Switchover (2026-10-09): done, with what is still open
The mockup runs on 18.0 (config + composition + design → contract tree → shell). Checked in headless Chrome against the
pre-switch mockup, same clicks, PNG hashes: 14 of 14 screens pixel-identical (browse, expanded, artist, search,
collection, Now playing, drawer, account, collection ⋮ menu, library panel, desktop browse / rail / Now playing, Library).
Library first looked shifted: its shot was taken 2 s after the tap, while the grid was still animating in; shot at 4 s,
old and new are identical (and all 658 element boxes match to 0.01 px). Motion was not sampled frame by frame.
Layout numbers old vs new: 169 / 169 cases equal. Rules (01:30): 103 pass · 3 skipped · 0 fail (90 invariants + 13
composition). The dev panel's stack readout no longer lists the searching / searchClosed params (find is engine state).
Motion (02:00), measured: Chrome's animation clock slowed 50× (CDP Animation.setPlaybackRate 0.02), same clicks on
the old and new mockup. Play on an album: two runs of the new mockup give identical screenshots at all 5 sample times;
against the old, 3 are identical and 2 differ by 65 pixels in the peek's art square. Sampling that square's box at 8
times (20–160 ms into the motion) gives identical positions in old and new to 0.1 px, so the 65 pixels were the two
screenshots landing at slightly different moments. Last (the header button again): the 58 moving or fixed pieces on
screen match at 6 sample times within 0.1 px (one press ripple). Next (Blue Hours, after playing Arcadia): the 57
moving or fixed pieces match exactly at 6 sample times; the screen before the tap is pixel-identical.
(Virtual time, Emulation.setVirtualTimePolicy, did not pin the animations: two runs of the same code differed.)
Steps: 1 sizes ✓ · 2 core ✓ (navigation, compose, contracts, layout) · 3 API ✓ (api.d.ts 18.0.0; roles / refs / draft
deleted) · 4 config ✓ · 5 shell ✓ (view code reads nodes) — the DCs are unchanged and still take the shell's flattened
fields, not nodes · 6 verify ✓ (screens above).
- Sizes (my call, checked: every size config sets today comes out the same, 24 / 24): Layout reads sizes from design
  through composition — a bar's
  height / expandedHeight is its hire's visual (hire tokens named after a visual override it: personHeader.expandedHeight
  → a new design token for 272); the back layer's basicAction / actions region heights become backLayer visuals (60 /
  56); the panel stays measured by the platform (as today); peek height, side-sheet width, rail width come from the peek /
  side sheet / rail hires. Breakpoints keep compactMax and minContent only (behaviour thresholds). sideMode then needs the
  side-sheet and rail widths: the model gets them as `sizes` at creation (Layout.sizes(specs, composition)).
  core/compose.js sizeOf does it: the hire's own token named after the size, else its free component's visual.
- Shell survey (2026-10-09): no DC receives refs or slot lists; the shell flattens refs into plain view fields (about 70
  calls to resolveRef / expandSlots / roleProps / roleIntent / slotPath, by region: bars 674–779, back layer 791–846,
  content 856–861, layer sheets 929–945, app-bar pages 1004–1020, Now playing 1062–1089, menu / account 1100–1108, nav
  1127–1131, peek 1173–1175). So step 5 rewrites the shell's view-model code; the DCs and the DOM markers motion uses
  (data-occluder, data-fixed, data-shared, data-sheet, data-part, data-peek) can stay. The shell also makes choices of
  its own that belong in composition: app-bar form page / layer (965, 1235), the component per item kind (KIND table
  715, branches 840–846, 1071–1078, 1105–1108); events go through runAction (749–772) and surfaceOf parses slot paths
  (651–658), which the contract tree's path keys replace.
47. Collapsible headers scroll from every surface (Sofia, 2026-10-10, approved): a back layer's panel scrolls
    collapse-first like the content (BackLayerState.scroll; the header collapses by the larger of the two; concealing
    resets it), and a header's detail is a scroll surface: dragging or wheeling on it scrolls the panel while the back
    layer is revealed, else the content (header contract intent scroll; ScrollIntent.surface). My change to the
    approved shape: no relative `by` — the platform turns a drag into an absolute offset, since only it knows how far
    the content can scroll. The scroll offset of the panel is state because the header's collapse depends on it.
48. Who times the back layer's moves (Sofia, 2026-10-10): for now the platform passes it. The engine already reports
    each change (expandedChanged, moreChanged, headerVisibilityChanged); draw.js hands each component the timing of the
    latest one, from its choreography rule, and the shell's lastMove flags go. No API change. Later (Sofia: "later it
    will be 2"): the motion player (platforms/web/motions.js) moves the regions as choreography steps on named pieces,
    and BackLayer draws only where things end up; the passed timing goes then.
49. The back layer is drawn from its node (Sofia, 2026-10-10: "fix these limitations and all other such limitations").
    BackLayer.dc.html (design backLayer) places its regions from the node's `regions` (now a design prop, type list) and
    draws its slots: the header (Header.dc.html, design header, which had no DC: Bar drew it from shell props), the
    controls rows (hire controlsRow: panelRow variant place controls, no heading, chips scroll; core names a back layer's
    rows by their group, `controls` · `panel`, and placements match it as match.name), the actions, and the panel's rows
    or the open More (MorePanel draws its bar and its rows). The header's detail fades and shrinks with progress and is a
    scroll surface (decision 47, now drawn: Sofia's "swipe on the back layer to collapse" = collapse the header). The
    panel reports its height through draw.js (measure) and scrolls collapse-first; its scroll reaches the engine through
    the back layer's own scroll intent (API 18.0.0 amended, approved: "Back layer sends scroll"). Collapse-first input
    moved out of the shell into platforms/web/scroll.js (the content and app-bar page use it too); mock artwork into
    app/fake-backend.js (imageCss, mockArt). The shell's back-layer code is gone, with backOverride / BACK_KEYS (never set).
50. The album header keeps its two-part look (Sofia, 2026-10-10: "yes that design is correct"): the dark top row and
    the light rounded part below it holding the album info and the bottom row (design appBar page form "sheet",
    AppBarSheet). That design "sheet" is only a look; it has nothing to do with the API's page sheet.
51. Player page (Sofia, 2026-10-10: "the app bar page with a sheet should be its own interface, one that extends
    appbarpage"; name chosen: PlayerPage; no proposal needed). PlayerPageConfig extends AppBarPageConfig with a required
    `sheet`; plain app-bar pages have no sheet. kind stays 'appBar' (the engine treats both alike; `sheet` tells them
    apart), so no engine change. Contract playerPage extends appBarPage; contracts may extend (placements within the base
    hold within the extension; rules see the merged contract). Design playerPage is a variant of appBarPage (slot sheet),
    drawn by AppBarPage.
52. Children, hires and their DCs (Sofia, 2026-10-10).
    - Words: a system token (design/tokens.json); a free component (design/components/<name>/); a child (a design
      component that `extends` another and is marked `variant`); a hire (composition: one free component or child
      drawing one contract, wired by clauses). "Variant" alone is ambiguous: a setting a component declares is a
      variant axis (`variants`), a child is a variant component.
    - DCs: one per free component; hires never get one. A child whose slots and parts are its parent's is drawn by its
      parent's DC (agreed rule); only a child with pieces or an arrangement of its own gets its own DC.
    - A child inherits everything through `extends` and re-declares nothing. It cannot drop a parent's slot ("fills"
      considered and left out: a fixed piece is a part, an interactive one is a config item).
    - `picks` (name chosen by Sofia): a child or a hire fixes options of the settings it inherits, as an object
      `{ "shape": "circle" }`; optional for both. `variants` stays the field that declares settings.
    - Hires and children take the same shapes: `picks` and `visuals` mean the same in both. A hire keeps `hires`.
    - Rename ComponentId → ComponentName.
53. Hire files (Sofia, 2026-10-10): one folder per hire, like a component's: app/hires/<name>/<name>.json (HireDef:
    hires · contract · picks? · visuals? · clauses; its name is its folder's), <name>.md (a short note), <name>.d.ts
    (generated: its props type and the note). app/composition.json keeps the placements and page exceptions.
54. Tokens at every level (Sofia, 2026-10-10: option B). Every visual of every free component, child and hire is a
    named token (`listRow.fill`, `queueRow.fill:pressed`, `upNext.fill`, `iconButton.size[md]`) aliasing what it
    inherits unless set there; marks set · new · inherited. Sources stay each owner's file; design/write-generated.mjs
    writes one generated/tokens.json grouped by inheritance (system by group; each free component with its children
    nested, hires under what they use; inside each, tokens by kind: colour, size, radius, type, motion). Clause prop
    tokens name design tokens directly; the hire's `<hire>.<prop>` token is generated from them. A tokens page reads
    generated/tokens.json: a new page in the same artifact (not its own), with a side table of contents of all the
    artifact's pages, as Sonora's design-system artifact has. Edits on the page write back to the owner's file (look at
    Sonora's docs/edit_writeback.mjs first). Sonora itself lists only system tokens (aliases token to token).
    Built: Sonora's write-back needs a local server, so edits use the Specs Editor's patch instead (design/overrides.js,
    extended with hires: applyHires), applied live to the mockup in the same browser and exported with Copy changes.
    The Tokens page builds the tree live with buildTokenTree (the same function writing generated/tokens.json) so edits
    show at once. The artifact's front page is Backdrop Nav.html (side table of contents; the pages stay their own files).
    Look (Sofia, 2026-10-10: "doesn't look enough like sonora's"): the Tokens page and the front page take Sonora's
    design-system page look, measured from its render (ground, cards, serif titles, 52px table rows, mono names). Like
    Sonora's page, the side list picks one section (a system family, or one free component with its children and hires
    nested as sub-headings); a search shows matches across all. All 3,725 rows as one page did not paint.
    The system tokens are also in a Design System artifact of their own (https://claude.ai/artifact/JR2cQU3KYQCzkYgrYR4LqD),
    the same type as Sonora's; that type caps non-colour families at 60, so the component and hire levels stay here.
    InteractiveComponent removed from the API (Sofia: components handle their own state transitions through interactive).
    Containers naming the interactive piece each event comes from: done in decision 61.

55. Surfaces are interactive (Sofia, 2026-10-10: option 1, "make all surfaces tappable by default, this way we can decide
    later what happens on tap"; name `surface`). design/components/surface extends interactive and turns the look off
    (state layer, ripple, disabled dimming; arrow cursor). The 14 surfaces with `provides` extend it; their
    `press` replaces backLayer's and bottomSheet's own `tap` (hires backLayer, pageSheet send it). peekCard turns hover back
    on. Inputs (searchField, rangeField, dropdown, seekBar) extend interactive. interactive.cursor (per state) replaces
    interactive.js deciding the cursor. frontLayer lists the six interaction states plus its three position states.
    Open: the surfaces' DCs don't use interactive.js yet (no press, no peek hover drawn): part of shell step 3. Containers
    naming the interactive piece each event comes from: done in decision 61.
56. Components page (Sofia, 2026-10-10): chips show contracts it is hired for (black), contracts those extend (black,
    italic) and components it extends (grey); each card lists its component-level tokens (as the Tokens page). Its notes
    showed "not found": 66 component .md files were never published, and the page showed the server's 404 page; pages now
    treat a failed fetch as missing. Icons inside preview DCs showed as words: the page didn't pass symbol visuals.
57. The peek from its node (shell step 3, 2026-10-10). The shell hands NowPlayingSheet and PeekCard the sheetLayer node,
    drawn (draw.js); tapping the peek / the card sends the node's open (close while the wide peek persists open) through
    ixFor, instead of shell-built handlers. The peek's look is design peekCard in both forms: hover and pressed state
    layer, ripple, hand cursor (what it had as a listItem row). sheetLayer props openLabel / closeLabel (hire: design
    texts nowPlaying.open / .close; the card had a shell-written "Open nowPlaying") and peekRect (hire: value peek, the
    engine's placement; core now gives it the under page's measured panel, as the shell did). PeekCard takes its place
    from peekRect and its fill / radius / shadow from its interaction's look (peekCard visuals).
    Needs Sofia's OK (app/app-config.json): the peek's title, subtitle and art are still the shell's (peekTitle / peekSub /
    peekArt). Config binds the peek detail to $player.current.*, which is empty while nothing plays; the shell shows the
    layer name and "Nothing playing", and while playing a status line (status mark, position / duration, the id's tail).
    Drawing the detail from its node needs config for that: an if / else around the binds (nothing playing → the layer
    name, player.nothing), and the status line as config or a derived value.
58. Overlays from their nodes (shell step 3, 2026-10-10). Dialog: the shell hands Dialog its overlay node (draw.js);
    its OK / Cancel buttons (ixFor) and the scrim send the node's close with ok / cancel. core: a node's closeOverlay
    names its own overlay (n.config.id), not whichever is on top. design dialog: props confirmLabel / cancelLabel (the
    hire feeds design texts common.ok / common.cancel; config's confirm / cancel texts win) and visuals confirmEmphasis
    (filled) / cancelEmphasis (text) for its buttons, which the shell used to pick. The scrim's cursor is now design's
    (surface: the arrow); it was the browser's default.
    Snackbar: drawn from its overlay node; its button (ixFor) sends the node's close. design snackbar: prop actionLabel
    (the hire feeds design text common.dismiss; config's action text wins) and visuals actionEmphasis (text) / actionSize
    (sm), which the shell used to pick. Its box (left, bottom, width from margin / maxWidth / bottom*) is still placed by
    the shell: the "Snackbar: the wrapper box" item.
    Drawer: the shell hands Drawer its drawerLayer node; Drawer is shown while the node is open in its modal form (form
    rail: the expanded rail instead, which the shell decided before), draws its own scrim (design drawer.scrim, as dialog
    and menu do) and sliding panel (drawer width / maxWidth; the shell measured the hire's width through the look), and its
    scrim sends the node's close. The shell's drawer Scrim instance and wrapper box are gone; the drawer scrim's cursor is
    design's arrow (it was a hand). Still from the shell: the title and rows (its page's header and body; the rows' fill /
    navIndicator bg) and the layer's motion (mx.layer.menu).
    Menu: not converted, needs Sofia: composition hires its items as drawerItem (menuItem, playNowMenuItem ...), but the
    shell draws them as listItem rows with menu's own row visuals (rowHeight, rowPadX, iconSize ...). Drawing them from
    their nodes means either drawing them as DrawerItem (a look change) or a design child for a menu row (a new design
    component, to propose). Its popup anchor was the shell's measurement (menuAnchor; decision 60).
    Side-sheet scrim: NowPlayingSheet draws it from the sheetLayer node (shown while open with side modal; design
    sideSheet.scrim through the shell's sv bundle) and it sends the node's close. The shell's Scrim instance and its
    modal decision are gone. Scrim.dc.html stays for FrontLayer's scrim; it has no design component of its own (see the
    EdgeHandle / Scrim proposal below).
    EdgeHandle / Scrim proposal (needs Sofia; not done). Neither has a design component, but both draw what design
    already declares on a surface, so neither needs one:
    - EdgeHandle draws design sideSheet's handle* visuals (handleWidth … handleIcon). Proposal: declare `handle` a part
      of sideSheet; NowPlayingSheet draws it from the sheetLayer node (side auto, not open) and sends the node's open on
      pointer enter; EdgeHandle.dc.html goes. Open question: the shell also hides it while the Dedede layer is open
      (dOpen), which the sheetLayer node doesn't know. Either a sheetLayer value for it (an API change: contracts.js
      values) or drop that condition (the Dedede layer covers the screen once revealed; during its reveal the handle
      would show until the circle reaches it).
    - Scrim.dc.html is left only for FrontLayer's scrim (design frontLayer.scrim). Proposal: FrontLayer draws it as a
      part `scrim` (as dialog, menu, drawer and now the side sheet do), and Scrim.dc.html goes.
59. Sofia approved four items (2026-10-10), done in this order:
    1. The peek's text from its node. Config (app/app-config.json, both peeks) now says the fallback itself with an IfValue on
       PlayerIs (no API change): title = if player status is idle then text layer.nowPlaying else $player.current.title;
       subtitle = if idle then text player.nothing else $player.current.subtitle. The words already exist in all five
       locales. The sheetLayer hire fills its `peek` slot from its peek child (header, whose title slot holds the detail);
       NowPlayingSheet and PeekCard read art, title and subtitle from that detail node. The shell's peekTitle / peekSub
       methods and nn.peekTitle / peekSub / peekArt are gone. The status line the shell wrote while playing (glyph,
       mm:ss / mm:ss, id tail) is gone: it showed only for a track without a subtitle, and every catalog track has one.
       Still the shell's: the peek controls (pl.peek / pl.card), npVis, mx.
    2. menuItem. New design component design/components/menuItem (extends listItem, variant, parts icon and label, props
       text and icon, icon optional): the menu row visuals the shell drew moved here from menu (rowHeight, fontSize, rowPadX,
       rowGap, iconSize, iconColor became height, fontSize, padX, gap, iconSize, iconColor; ink is the content role, iconColor
       the contentVariant role, both the same colours as before). All six menu hires (menuItem, recent / saved / playNow /
       playLast / link MenuItem) hire menuItem instead of drawerItem (the hire named menuItem keeps its name; write-generated
       aliases the clash). Registered in design.json and in platforms/web.json implements (own DC: it declares parts its
       parent listItem doesn't draw). MenuItem.dc.html draws a row; Menu.dc.html draws its rows from its slot items and
       its scrim sends the node's close; the shell hands Menu its overlay node (draw.js). menu gets a visual `form` (popup
       on wide, sheet on compact) instead of the shell deciding. Screens identical, the open menu's screenshot identical
       compact and wide. The popup anchor (menuAnchor) went in decision 60.
    3. Edge handle as a part of sideSheet. design sideSheet declares part `handle` (its handle* visuals); NowPlayingSheet draws it
       from the sheetLayer node (shown while side is auto and the layer is closed) and sends the node's open on pointer
       enter (as before) and on tap. EdgeHandle.dc.html, the shell's placement (showNnEdge, edgeVis, nnEdgeEnter) and its
       Dedede hiding are gone. Sofia accepted that the handle now shows during the Dedede reveal until the circle covers it.
       The Components page previews the part through SheetLayer fed a minimal closed auto node.
    4. Scrim stays its own DC (Sofia: reused in the app-bar page for album pages). New design component design/components/scrim
       (extends surface; variant `tone` dark | wash; visuals fill and cursor), registered in design.json and in
       platforms/web.json implements; Scrim.dc.html names it in its header and reads its resolved visuals. Colours: dark is
       color.scrim; wash is the new token color.scrimWash (rgba(250,250,248,.6)), the literal frontLayer's own `scrim`
       visual held, which is gone from frontLayer; FrontLayer's scrim uses tone wash (the shell resolves scrim with it, the line
       that resolved frontLayer's scrim). The cursor is design's pointer (the DC wrote it by whether a tap handler existed). The
       fade timing stays the engine's latest change (ms from the platform transition, like the other scrims), not a design
       visual. Screenshots with the scrim shown and after tapping it are identical to before.
60. Menu popup place (Sofia approved the API change, 2026-10-10; 18.0.0 amended, not bumped). The overlay entry keeps what
    opened it (decision 66) and the menu hire feeds Menu's optional prop `openedFrom` from it. Design menu gets visuals
    popupGap (0) and popupMinEdge (8), the two literals the shell's placement held. Menu.dc.html places the popup from the
    sender's rectangle: top = its top + h + popupGap, end = max(popupMinEdge, the menu's own width - (left + w)). The
    Components page previews the popup with a rectangle at the frame's end edge (left 10000) so it sits 8 from the end.
61. Parts name their drawer, events name their source (Sofia approved 2026-10-10; 18.0.0 amended, breaking, no bump).
    `ComponentDef.parts` is `PartMap` (part -> `PartDrawer` = component name or null); `FreeEventSpec.from?: EventFrom`
    (a part, a list of parts, or 'option'). Existing parts map to null, except logo in signInPage and splash (Logo.dc is
    imported there); the Symbol wrappers (checkRow check, suggestionRow icon) are plain pieces, null. New parts: dialog
    confirm / cancel (button), morePanel close (iconButton), emptyState / staleBanner retry (button), filterChips more
    (chip), sheetLayer peek (peekCard) and scrim (scrim). Sources: dialog close from [confirm, cancel]; morePanel close
    from close; emptyState (errorState) and staleBanner retry from retry; suggestionList pick, checklist change / toggle,
    tabBar change and filterChips (choiceChips) change / toggle from option; filterChips more from more; sheetLayer open
    from peek, close from [peek, scrim]. Rule (96 pass): every event of a non-interactive component, scroll excepted, has a
    source that is an interactive part or option. Surfaces (drawer, menu, snackbar) extend interactive through surface, so
    they are exempt and not filled. The side sheet's edge handle also sends open but is a plain piece of sideSheet, not
    an interactive component, so it is not a source (open: make it a component or leave it). DCs still hard-code the
    component in their ixFor calls; they do not read the part map yet.
62. Loading and offline on content nodes (Sofia approved "placeholder", 2026-12-24; 18.0.0 amended, breaking, no bump).
    ContentViewState 'offline' (no connection, nothing saved; no retry); ItemValues.placeholder, with view.placeholders
    stand-in item nodes while loading (keys `<content>.items:placeholder:<n>`); hire offlineState draws errorState with
    setting cause offline. The shell leaves placeholder nodes out of the rows it builds itself (app-bar page, layer,
    Now playing queue).
63. The content area is drawn by its layout's DC (conversion step 4, first half; 2026-12-24). ListLayout, GridLayout and
    ScrollerLayout draw banner, state and items from the content node through draw.js; FrontLayer gets that one child. Each
    item DC draws its own placeholder form (carousel declares `placeholder` too), so Browse shows placeholders while
    loading. Offline with saved items that the filters all hide shows the banner and the empty state; an empty state never
    has a retry.
64. The front layer is drawn from its node (conversion step 4, second half; 2026-12-24). FrontLayer draws the frame,
    header, FAB, content, alphabetical index, scroll thumb and scrim; its header is Header, fed the frontHeader node.
    Design: frontLayer parts `index` (alphaIndex) and `scrim` (washScrim, a new scrim variant); frontHeader visuals
    `spanKeepsStart` (an open find field keeps the disclosure) and `lightField`; frontTitle picks size sm. API, additive:
    `ContentValues.index` (the active group spec asks for an index and more than one group has items shown), with a
    rule. The back header's menu button is in flow, its glyph on the 16 px margin, with the logo and title after it:
    it was half off the screen edge. iconButton loses variant `edge` and visuals offsetStart / offsetTop, and hire
    railMenu, now identical to menuButton, is gone.
65. The app-bar page is drawn from its node (conversion step 5, 2026-12-25). Header draws its bar, the sheet below it
    (detail, find, buttons) and works out the sheet's sizes from visuals and the node's progress; the content slot is its
    layout's DC, so loading, failing and offline look as on the front layer. A layout's surface is `<slot>Surface` in
    the component's visuals where the slot sits on another surface than its component. Track rows on a collection page
    are hire trackRow (thumbnail 40). Not drawn: a FAB and a body slot (no app-bar page on a deck has either).
66. One config, one sender (Sofia approved, 2026-12-25; 18.0.0 amended, breaking, no bump). A contract path into config
    hands over the answer of the rule written there, so `computed` holds only what is written nowhere. Each kind of layer has
    its own config (no `presentation` wrapper; "presentation" means only content's ways of showing a list). `sentBy` replaces
    `returnFocus` and `openedAt`. Still computed, with why: a destination's label and the splash's (the config holds a text
    id or nothing, not a rule); a param control's, row's and More's labels and placeholder (the page's param spec, not the
    object's config). An item detail node's `entity.config` is its `DetailConfig`, so one path fits both details. A rule that
    finds nothing to say answers empty text. The web runs the focus command by DOM id, so a node key moves no focus there yet.
67. Now playing is drawn from its node (conversion step 6, first part; 2026-12-25). SheetLayer draws the sheetLayer node
    (bottom or side sheet, peek, scrim, handle), its page slot by AppBarPage in the layer form (the player body, Recently
    played, Saved), a page's sheet by BottomSheet. The track under the artwork is a detailHeader, so the artwork and
    trackInfo components are gone. A layer page's rows are hire layerRow; an empty sheet is hire sheetEmptyState.
68. Settings, Account and the drawer are drawn from their nodes (conversion step 6, second part; 2026-12-25). One DC,
    FullscreenLayer, draws every fullscreenLayer node (fill from its design visuals, page by AppBarPage, how it opens from
    choreography's rule); DededeLayer, AccountLayer and Bar are gone. AppBarPage draws a body without a sheet as a centred
    column (appBarPage visuals bodyPadding / bodyGap). Items carry `computed.opens` (the kind its link says); layerRow's
    trailing icon follows it (chevron_right for a page in the layer, else arrow_outward). A player action with no track at
    all is unavailable, so a row with nothing to open and nothing to play is not pressable (layerRow keeps it undimmed). Every
    fullscreen layer leaves a side sheet beside the content in view, as Settings did (API.md); Account used to cover it.
69. The navigation is drawn from its node (conversion step 3's last part; 2026-12-25). NavBar and NavRail draw the
    navigation node, their own place and movement included; the node says whether the bar shows (`computed.visible`).
    While the rail is expanded a destination's placement is by state `expanded`: hire railExpandedDestination (drawerItem,
    size rail), so no DC reads another component's look. The screen beside an expanded rail is still placed by the shell.
70. Snackbar places itself from its node and the frame's insets. The copy-link toast is config: the link button's action
    is a list, the shell action copyLink and then openOverlay (2026-12-25).
71. The splash and a session gate's page are drawn from their nodes (conversion step 7, last part; 2026-12-25). Splash
    draws the splash node, its appearing included. A gate's page is in the contract tree (`gate`, an app-bar page as it
    starts), hired by signInPage for the gate pages; SignInPage draws its header's title, and the body's text and button,
    which are app config (the button's action is the session event, its look hire gateButton). Which cover → app motion
    runs stays choreography's. draw.js also gives a node its visuals per design state and its parts' motions.
72. The fake player's timing is the fake backend's (simulateAudio). The warm-ups are one hidden row of bare component
    DCs: the DC runtime loads a component's file only for a written dc-import, so it stays in the shell, with no props
    (2026-12-25).
73. The last plumbing is out of the shell: the phone's fill is the back layer's, the search field's placeholder ink is
    design's (searchField placeholderInk), heights and side insets come from layout's geometry, and the tracked title,
    which nothing showed, is gone. What the shell conversion list still holds is motion (2026-12-25).
74. Older bugs (2026-12-25). Core's focus command reaches the control that sent the intent (the platform's sender
    places). RTL mirrors the drawer's sheet, and texts from data are laid out by their own language (`dir="auto"`, aligned
    to the card's start side). A control whose options could not be had is left out. An app-bar page's header sheet is a
    scroll surface for its content. Cards have no fill of their own. trackedTitle and listenNowRailItem are removed.
75. Right-to-left is the whole look, mirrored (2026-12-25). Layout and motion are written for left to right and core says
    start / end; the platform turns that into left / right (logical CSS; the shell's `insets`; the motion player, from the
    element's own direction). Glyphs that point along the reading direction are mirrored: design lists them
    (`icon.mirrored`, symbol visuals `mirrored`). Media transport glyphs, the media timeline and the order of the transport
    controls are not mirrored, as Material has it (visuals `direction` / `controlsDirection`: ltr); the controls still sit
    at the end side. `Rect.left` of `peekPlacement` counts from the start side (renaming it to `start` needs approval).
76. The step player (platforms/web/steps.js) plays the queue drop from its steps (choreography.md reads them in words);
    the dropIntoPeek kind is gone (2026-12-25). Pieces are the DCs' `data-piece` names, from design parts. It plays what
    that motion uses (tween, an arc travel that joins, a reveal by a moving edge) and throws on the rest. A new play on
    the same component ends the earlier one: two taps in a row no longer leave two copies flying.
77. Fade through and shared axis are the swap block (2026-12-25): the deck switch, param changes and the covers list
    their pieces in choreography.json, each rule with its own reduced form; the fadeThrough and sharedAxis kinds are
    gone. 'app' names the app under its covers. The fade kind stays for what still changes by CSS transition under
    reduced motion, and for the overlay rules, which play nothing (no dialog, menu or snackbar fades; to decide). The
    sign-in page fades in from the first sign-out on; before, the first one after a load showed it at once.
78. A backdrop page opens and closes by steps (2026-12-25): `swap` with `match: 'slot+content'` (and `slide`, its move) for
    the back header's items, a second swap for the rest with `enter` on the way in, a tween of the front layer's `top` from
    where it was, and a straight `travel` of `source.image` to `target.image`. Push and pop are two rules (`grew`), alike but
    for the entrance. A page stack's `source` / `target` come from the event: the tapped item and the new detail header, or
    the detail header and the item `openedFrom` names. Pieces are contract slots (`backLayer.header.title`) and parts
    (`header.row`); the `data-fixed` and `data-enter` markers are gone. `data-occluder` and `data-shared-role` stay for the
    app-bar page's hand-built motion.
79. Dialogs, menus and snackbars fade (2026-12-25, the rules always said so; nothing played them): a tween of `opacity` on
    `dialog`, `menu` and `snackbar`, in decelerating, out accelerating, `duration.short`, the same with reduced motion. For a
    change to `app.overlays` the player plays a step only on what the change brings in or takes away; what it takes away
    fades as a still copy, so the shell keeps nothing drawn.
80. Moving from where it was (2026-12-25). A `tween` track with no start means "where the piece was before the change", on
    screen, so an interrupted move goes on from there; with no end, "where it is after it". Revealing the back layer, a
    More and the Up next sheet are such tweens (sequences `backFrame` and `backShows`); every rule that changes what they
    move names it too (page stacks, deck switch, params): what no rule names changes at once. A height set by the content
    changes at once, as in CSS. The app tells the player when it has drawn a change (`drawn()`), and a play starts then.
    What a play's own change sends about pieces it already moves is part of that play.

81. Layers move by steps (2026-12-25): the drawer, the account page, the bar, the rail and what gives way to them are tweens
    from where they were. A tween that only moves from where a piece was to where it is moves every instance of a component it
    names. The shell hands every event the engine sends to the player; one played without a commit plays no swap and nothing
    for components a running commit moves. The default reduced motion is no steps.
82. Now playing opens and closes by the same kind of tweens, as does the floating peek card (2026-12-25); nothing drags the
    sheet.
83. Settings is a circle reveal step (2026-12-26): `reveal` with `shape: { circle, else }`, `reverse` on closing. The layer
    DC draws a layer in its place or below the frame and knows no motion; the player stands a revealed piece in its place
    while the circle grows. The circle is centred on the control from the first frame (the old first opening drifted
    there from the header corner, an accident of its CSS transition). Added: `CircleShape.else`, for no control.
84. App-bar pages open and close by steps (2026-12-26): a `reveal` by rects for the surface and the page (`fromRect` /
    `toRect`, with `open: 'bottom'` and `band`, both added), a tween for the sheet, a swap that does not commit (the change
    is made at once, under it) for what fades, and the straight travel of the image, on the same clock as the sheet it lies on. Leaving is its own sequence
    (`pageCollapses`), the same on a pop and on a deck switch (`app.activeDeck` with `page: appBar`): its pieces are named
    `…@before`, and the player leaves a still copy for them, so the shell keeps no ghost page. New part
    `backdropPage.surface`, seen only while revealed. The `layer.stack` app-bar rule played nothing and is gone. The old
    motion wrote screen px into the scaled preview frame (sheet and page edge 10–18 px low); measured in the frame now.

85. Coming into the app is steps (2026-12-26): tweens on the cover's fill and text and on the layers that rise (anchored on
    each other, so no value adds two tokens), and a straight `travel` of the whole logo (`props: { color }`). A step's
    `when` (`shown`, `not`, `all`) picks between launching signed in and signed out, so the shell asks no query. A change
    that takes a cover away without a swap keeps the cover drawn until the play is over: that is all the shell does.
86. A component's own motions are steps, played on the instance's pieces (2026-12-26): the DC draws how it looks now and
    calls the player after each render; a `tween` (trigger change) then goes from what a property was drawn with (while it
    moves: from where it is) to what it is drawn with. Nothing is measured unless a drawn value changed. A press runs its
    `press` steps at once and its `release` steps after the ones they are anchored on; the ripple is a disc the control
    draws (part `ripple`). Under reduced motion only steps marked `reduced` play. Added: `TweenStep.reduced`, MotionProps
    `background` · `outlineColor` · `fontSize`; parts interactive.ripple, tabBar.indicator, morph.box / icon / field,
    splash.mark; tokens motion.ripple.fade, motion.morph.fade / fadeDelay. The rail's width motion for its items is the
    drawer item's own. The header's moves (items, row height, divider, the front header's title) are its own steps too:
    the visuals `moveMs`, `moveEasing` and `titleMs` are gone, they follow slow motion and reduced motion (only the fades
    play), and a step may name a component's slot. MotionProps `maxWidth` · `borderColor` added. The state layer now fades as design says: the old CSS transition of a `currentcolor` mix never
    moved, it appeared at once when its time was over.
    Rotation, a new glyph turning in, the scroll thumb's flash, placeholders' pulse and the logo's level meter are the same:
    a named motion whose tracks say where they start runs when the DC asks, `loop` tweens go on while it says so
    (`Loop.period` may be a list, one per piece in turn). Every placeholder drawn now pulses; the shell's old one only
    reached those drawn when the shell itself rendered. The unused `revealFromItem` motion is gone.
    A play asked for again while it holds only starts its hold over (the scroll thumb). The symbol's `fill` plays on a selected
    or checked glyph, its `icon` turns in a Button's glyph; rows that scroll under a still pointer are not hovered.
    With every motion a step, the hand-built kinds are gone: their types, `design/motions/` and `motions.js` (what was
    left of it is in steps.js and scroll.js). The Specs Editor lists each rule's and sequence's steps and edits their
    timing; its patch holds `sequences` too.
118. The queue, and moving rows (Auralis's, 2026-12-28). Up next shows Played (fainter, `ItemData.past`), Now playing and
    Up next in play order, the last header saying how many and how long; opened, it scrolls to the playing row. The player
    takes `moveNext`, `remove`, `clearNext` and `undoRemove`, and `move` under shuffle moves the play order. A list takes
    moves where its presentation has `onMove` and its items are `movable`: the row's handle is a button (`buttons.move`,
    whose action is `onMove`, with `$item` and `$move`), dragged or moved by the arrow keys (`platforms/web/reorder.js`,
    motion: the sequence `rowDrag`), and what it says afterwards is its `announce`. A playlist's songs move too, by a
    `DataAction`; the order lasts while the app runs. A group may have a button in its header (`GroupConfig.action`: Clear),
    and a `note` item is one line of words in a list (nothing is up next).
119. Fixes (2026-12-28). A group header takes the colour of the surface it lies on (the role `surface`, which the surfaces
    with lists provide). A snackbar sits above what covers the bottom of what is on top (`Geometry.coveredBottom`: nothing
    under an open player or full-screen layer). The player's `unremove` is `undoRemove`. An item's needs say that each
    gift may be null, as their slots give them.

## Hires, picks and tokens: work list (decisions 52–54; tick as done)
API 18.0.0 amended (breaking: renames and removals). Then back to the shell conversion list, step 3.
- [x] 1. Rename ComponentId → ComponentName (api.d.ts, docs).
- [x] 2. ComponentDef.picks: design/load.js (a picked axis leaves the child's offered variants), visuals resolve with
      it (core/layout.js resolveVisuals), node variants include it; rules: a pick names an axis the component still
      offers and one of its options.
- [x] 3. Hire shape: HireDef { hires, contract, picks?, visuals?, clauses } and Hire extends HireDef { name }; remove
      VariantPick, HireToken; clause tokens name design tokens; hire visuals merge over the component's per visual and
      state (core/compose.js visualsAt, core/contracts.js dress); composition rules (token, picks, visuals, sameHire).
- [x] 4. Files: app/hires/<name>/{json, md, d.ts}; app/composition.json = placements + pages; one loader for both
      (app/load-app.js or a composition loader) used by the shell, Invariants, Components and the rules scripts;
      write-generated writes the hire .d.ts; publish list.
- [x] 5. Rule: a child with its parent's slots and parts has no DC of its own (platforms/web.json). Added (api/invariants.js).
      suggestionRow (icon, text), checkRow (text, check) and drawerItem (icon, label) draw pieces their parents' DCs don't:
      declared as their parts in design and marked data-piece in their DCs. errorState removed from platforms/web.json
      implements (Sofia, 2026-10-10): it had no DC; EmptyState draws it.
- [x] 6. generated/tokens.json (every level, grouped, marks, resolved values) from design/write-generated.mjs.
- [x] 7. Tokens page in the artifact, plus a side table of contents across the artifact's pages (mockup, Components,
      Invariants, Specs Editor, Tokens); write-back of edits (study Sonora's first).
- [x] 8. Docs: API.md, CHANGELOG (18.0.0), RUST.md, CLAUDE.md file layout and composition line; screens identical;
      rules count; commit; republish.

## Shell conversion list (kept current with every change)
Goal: the shell (Backdrop Nav Skeleton.dc.html) draws nothing and decides nothing itself. It places the root's
component (App); every node is drawn by the DC of the component composition hired for it (platforms/web/draw.js), from its
node's props, slots and events; all values come from config, design and composition.

Nothing remains. What was moved:

- [x] Backdrop pages opening and closing are choreography steps: the shell only hands the step player the event, the
      control and the commit.
- [x] App-bar pages opening and leaving are choreography steps: the shell only hands the step player the event, the
      control and the commit.
- [x] Fades through (deck switch, param changes, covers) are choreography steps: the shell only hands the step player
      the event and the commit.
- [x] The shell works out no event: core says what an intent would change (preview).
- [x] The boxes those motions move are drawn by their components: BackLayer's own root, and AppBarPage's on a deck
      (its bottom offset and scale). The shell places the DCs.
- [x] Cover → app entry: steps on `app.launch` and `app.session`; the target logo is a piece.
- [x] Clip shapes for the front layer and the app-bar sheet are `reveal` steps between the two rects.
- [x] The settings reveal is a `reveal` step: no transition string goes to a layer's DC.
- [x] Revealing the back layer, a More and an app-bar page's sheet move by choreography steps; the shell only hands the
  step player the events of a change.
- [x] The queue drop is choreography steps: the shell only hands the step player the control that was used.
- [x] Placeholders pulse by their own component's loop steps: the shell looks for none.
- [x] back, up, a deck switch and a reselect take their motion from what core says they would change.
- [x] Tapping the deck closes an auto side sheet: the sheet's `open` policy reacts to the `focus` intent; the shell only
      sends `focus`.
- [x] The app's frame: the tree's root is the `app` contract, drawn by App, which places the backdrop page, the
      navigation, the layers, the overlays and the covers; BackdropPage draws the backdrop page's box. The shell places App
      and adds what only the platform knows to its nodes.
- [x] The front layer's visuals in the state of its position: design names the prop that says it (`stateFrom`), and draw.js
  resolves them so.

### Stays (platform mechanics or harness, not app UI)
- Module loading, design overrides from the Specs Editor, keyboard shortcut input, launch and snackbar timers,
  scroll restore after render, the content's and pages' native scroll handlers.
- What only the platform knows, handed to DCs: refs, motion state, measured heights, the frame's size, and the sides
  the rail and a side sheet cover (from layout's geometry).
- The page's CSS: font link, body reset, hidden scrollbars, the `.ms` icon class (the harness panel uses it).
- One hidden row of bare DCs that loads their files early.
- The harness panel beside the phone (layout width, slow motion, language, address bar, simulate, back buttons,
  focus / history, stacks, flow rules, log, reset) and the mockup's palette tweak (the alternative phone fill).

## Open (current)
- 18.0: three rules skip: the two hideOnScroll back-header rules (no deck sets back.hideHeaderOnScroll) and surface
  colour roles (decision 30).
- 18.0: option components (decision 45): the DCs still import their option's DC by name (TabBar → Tab, FilterChips →
  Chip, SuggestionList → SuggestionRow, Checklist → CheckRow); a different design option would need the platform to map
  it.
- 18.0: More (decision 44): the More chip no longer shows when every option fits but the More has rows of its own
  (more.paramControls): FilterChips only counts the options. No config has such a More.
- 18.0: More (decision 44): only chip rows show a More chip (tab bars, dropdowns and the rest have no More event). A
  selected option past moreAfter is not shown in the row (only in the More). No URL or snapshot keeps which More is open.
- 18.0: the free-component merge tree is proposed, not applied.
- design/checks.js runs only from the rules harness, not on the Invariants page (needs Invariants.dc.html).
- Still in the player (ordering, not yet params): detail transition order (out → swap → front move + in → header parts), flight cut sources (top: header / bars above the middle; bottom: peek / nav bar), app-bar sheet start (front layer top), the reveal band shape.
- Components page: no previews drawn by their DCs for FrontLayer, AppBarPage, BottomSheet, PeekCard and FullscreenLayer
  (SheetLayer: only its side-sheet handle).
- Backdrop detail: header parts that differ still cross-fade (old ghosts fade out after the commit) instead of fading through.
- Non-uniform scale when source and target aspect differ (wide ContentBlock → square header) stretches the art slightly during the flight.
- Local search ✕ uses the field's text colour (could go back to the button grey).

## How the API is built
- **Schema** (api/contracts.js; api/gen-contracts.js writes it into api.d.ts): one per drawn object, three parts. `needs`,
  `entity`, `contract`. A wrong path in it is a type error.
- **Needs**: what whoever holds the thing must give it (`needs: { label }`, `title: From<'needs.label'>`). The holder's
  slot gives it from its own fields, so a value from higher up is handed down level by level. `needs` never appears in the
  app's config.
- **Entity**: the thing itself, with only the parts it has: `config` (the app's author writes it, app/app-config.json) · `data`
  (from the backend) · `state` (core keeps it) · `statePolicy` (how the state behaves, written in app/app-config.json) ·
  `computed` (everything core works out, layout `regions` included).
- **Contract**: only what crosses between core and a component. `props` it is given, `slots` for what goes inside (each
  typed by the contract its content must meet; every slot is mandatory for the component, `| null`: may be empty), and
  the `intents` it may send. A component satisfies a contract when it takes the props, has the slots and sends the
  intents; the hire says how they map. Settings only core reads never cross. A config means the app's author writes the
  thing; a contract means it is drawn. Parts (what a component draws itself, listed in design/) are in no contract.
- **From / Slot**: every prop and slot says the path it comes from (`From<'state.expanded'>`,
  `Slot<HeaderGiven, 'config.header', { title: 'needs.title' }>`). A path starts at the thing's own `needs` or entity.
  A path to a config value that is a rule (text, bind, derived, if) hands over its answer. A path through a written name
  (`params[bind]`) is checked with the config by api/invariants.js. Prop names match their field's unless they mean
  different things.
- **Reactions**: all behaviour is in the state policy, as `reactions: [{ on, set }]`. `on` is a lifecycle event or an
  intent, both a `type` plus details; `set` is a value, `'default'`, `'toggle'` or a field of the intent
  (`{ use: 'top' }`). "Rule" means a check in api/invariants.js; a config's `when` is a condition. A config's `action` is
  an intent, or a list of them.
- **Intents**: each intent's type names the state fields it asks core to change (`AsksToChange<'backLayer.expanded'>`),
  which is not part of the message. What else follows is in the state policies. Every intent may carry `sentBy`, the node
  key of the drawn thing that sent it (one item can be drawn twice, so not the item's id): core returns focus to it, a
  menu opens at it, a motion starts from it. `OpenIntent.origin` and `StackEntry.openedFrom` are something else: which
  stack a page goes on and which item it was opened from.
- **Events** are not defined one by one: a change is `{ changed, id, from, to, by, details }`, the field and the intent
  that changed it.
- **Data**: app/app-config.json names the kinds of item and filter option in `dataTypes` (named fields of kinds the API knows:
  text, number, flag, image, link, track, tracks, items) and how the backend's answers map to them in `dataHandshakes`
  (path, what it asks, the data type it gives, the backend's field names where they differ). A `dataSource` names a
  handshake. The mockup has no server: it makes up its data and nothing reads the handshakes' paths or field names.
- **Empty text**: a list may name its own (`empty: { text }`); left out, it is the design's.
- **API page** (artifact BZE7Ng5nGaMXJWhFrXYZVL): built from the code by `node docs/api-page/build.mjs <out.html>`; the
  words are in docs/api-page/words.mjs (the app-config: config-words.mjs), the look in page.css. Rebuild and update it after every change to api/ or
  app/app-config.json.
- Add no more rules to api/invariants.js: the API's types should say these things themselves. `node tools/typecheck.mjs` holds every
  data file to them, names included (2026-12-30, with Sofia's yes; it replaced 14 rules and parts of 6).
- **Open**: contracts as interfaces that say
  what a kind needs, instead of lists of allowed kinds (parked) · `needs` makes things pass on what they don't use.
87. Core says what an intent would change before it changes it (2026-12-26): `Model.preview(intent)`, the events of
    `dispatch` with nothing changed. The shell has one path: it previews, plays one event's steps with the dispatch as
    their commit (the one that swaps, a pushed page's before a deck's; else the first with steps) and leaves the rest to the dispatch. `app.activeDeck`
    says when an app-bar page is left; `switchDeck` to the active deck is `reselectDeck`; the step player commits an
    overlay's change like any other. The boxes the motions move are the
    components' own (BackLayer, AppBarPage), so a still copy (`@before`) goes into the box that places the piece.
88. A component's look is its design visuals (2026-12-27): no size, gap, padding, font or colour is written in a DC, and no
    DC has a number or colour of its own to fall back on (CSS's neutral keywords, 0 and 100% are not looks). The focus
    ring's width and offset are `interactive` visuals. Where a component draws something other than what it inherits from
    `button` (chip, tab, navItem), its own design says so.
89. Closing an auto side sheet by tapping the page is config (2026-12-27): nowPlaying's `open` policy reacts to `focus` on
    each deck, limited by the new `Reaction.side: 'auto'`, and core does it in the `focus` intent. The shell previews the
    intent like any other, so the close plays its motion.
90. What a review of the API found is fixed (2026-12-27): a content's retry asks for that content; a menu closes once an
    item's action has run (core); a stack's and a layer's `open` policy are honoured like any state policy; core asks for
    a timed overlay's close; `seek` is a player action; config and types that nothing read are gone (CHANGELOG 18.0.0).
    Left for Sofia: param types `flag` / `date`, `discardParams`, `resetParams`.
91. A contract says nothing twice (2026-12-27): a slot holds another drawn object, one with its own schema; a prop is a
    plain value about the object itself. Nothing crosses twice, not as a prop and a slot, not in a parent's prop and again
    in its child's. `computed` is only for what is written nowhere, neither config nor data. An item's data therefore
    arrives complete from the data handshake, and a component tells whether it opens something by `opens`.
92. Keyboard focus always has somewhere to go back to (2026-12-27). A return into a layer that has closed goes where that
    layer's return went (core). Where the control to return to is gone once the screen settles (it left with its page, or
    its drawer closed), the platform puts focus on the first control on top where it was: Back on a new page, the drawer's
    opener after Settings. The harness's sample snackbar says "Link copied".
93. Every button is a button object (Sofia, 2026-12-27). Whatever is pressed and drawn as a button is a `ButtonConfig`
    in a slot, with its own name, label and action; composition hires what draws it, and no contract passes a button as a
    label, a yes / no or an intent of its holder. One that belongs to one object is written with it; one that is the same
    everywhere is written once (app-config.json `buttons`), and core puts it where it applies, its binds reading `$here` (page ·
    dataSource · param · placeholder). The buttons: a dialog's `confirm` and `cancel`, a snackbar's `action`, a
    content's `retry`, a front header's `disclosure`, find's `openFind` and `closeFind`, a param control's `more`
    (`openMore`) and the More's `close` (`closeMore`), besides those that already were (header items, actions, navigation,
    menu items, the sign-in page's). Not buttons: a control's options, destinations and items; clearing a text field (part
    of the field); a press on a row, card, handle or scrim that is the object's own (the front header's row, the peek
    card, the sheet's title and handle, a dialog's scrim), whose words (`openLabel` / `closeLabel`) only say what the
    press does.
94. The app is a drawn object (Sofia, 2026-12-27: "I want the entire mockup to be built from our building blocks"). The
    contract tree's root is the `app` contract's node, drawn by the design component `app` (App), and a backdrop page is
    drawn by BackdropPage. While an app-bar page is on top, `under` holds the backdrop page beneath it. A node that no
    drawn ancestor gives a surface sits on the one its own design names (visual `surface`: an app-bar page on the front
    layer, the sheet layer on its form's sheet), else on itself.
95. The keyboard reaches find and an open More (Sofia, 2026-12-27). A closed find box is a tab stop, pressed by Enter or
    Space. `openMore` sends core's focus command to the More's close, `closeMore` one back to what opened it, through the
    same focus returns layers and dialogs use. The platform finds a control it did not send from by its node key
    (`data-key`, interactive.js).
96. A button that is always there is not computed (2026-12-27). Its slot's path names it where it is written
    (`app.buttons.closeFind`, a root the types check like the others): find's `openFind` / `closeFind`, the More's
    `close`, the front header's `disclosure`. One offered only sometimes (`retry`, a control's `more`) stays computed.
97. Concealed is inert, and Escape closes what is open (Sofia, 2026-12-27). Each DC marks a piece of its own `inert`
    where it decides that the piece is hidden (a closed layer, a region that takes no input, a covered page); App marks what
    is under a gate, the splash, a dialog, a menu, a drawer, a fullscreen layer, an open sheet. What is leaving counts as
    closed. Escape sends `back` with `dismiss`: a dialog or menu, a drawer, an open More, an opened find box, an expanded
    sheet or a layer closes (a layer's opened page first); else a pointer device goes back in history and a touch device does nothing.
98. Every pref is real, and settings are pages of controls (Sofia, 2026-12-27). Config gives each pref a ParamSpec and a
    default; a param control binds a pref as it binds a param. A theme is a set of token overrides and text size a factor on
    the visuals design lists (`textSizes`), both resolved before anything draws, so no component knows either. Lines that
    grow past one wrap where the visual set says `enlarged`. `tokenOverrides` and overlay kind `actionSheet` are removed.
99. Library has a flag, a date range and Apply / Cancel (Sofia, 2026-12-27). A row holding a pending value (not a text
    param's) gets Apply and Cancel, buttons written once; a scoped param's pending value is dropped when its scope moves.
    "Clear filters" is a button under the panel's rows, shown by its own `when` over derived `changed`. A touch back closes
    an opened find box, and a snapshot carries the prefs.
100. Filters are counted from the config (2026-12-27). A param says it is a filter (`filter`), and derived `filters`
     counts those off their default, for the front header's "n filters"; a filter's extra fields (`years`, `published`)
     are part of it. Podcasts' publishing dates are the "From – to" choice of Released. A range is put in order when
     applied, a year typed out of bounds is held to them when the field is left, and a restore focuses the top layer.
101. One way to inherit (Sofia, 2026-12-27). Schemas extend schemas and every part follows: `XEntity`, `XContract`,
     `XSchema` and the named parts (`XNeeds`, `XComputed`, `XProps`, `XSlots`, `XIntents`) extend their parent's, so a
     child writes only what it adds or narrows. `layer` and `page` are bases, never drawn; a slot holding one takes every
     schema that extends it. Intents are an interface keyed by name, not a union, so that a child adds one with `extends`.
     What a component is given is `XGiven`. Headers, items and param controls stay apart: they share too little (the two
     headers only their items slot and two needs; their titles and intents differ).
102. A control is handed what it controls (Sofia, 2026-12-27: "Yes, hand it the param"). `paramControl` needs `param`, its
     ParamSpec, and reads its words and bounds from it. The holder says which: a gives path ending in `$bind` / `$pref`
     reads the entry the held control's config names. Every path to a written rule hands over its answer. The row's
     `label` and the More's `title` stay computed: core picks the control, and a More's config names no param.
103. No path leaves the thing's own schema (Sofia, 2026-12-27: `app.buttons.…` was "the only kind of path that reaches
     outside the thing's own schema", which is odd). Each object with a shared button has a field for it in its config,
     named as the slot; contracts.js `SHARED_BUTTONS` says which app-config.json button each takes when left out, and createModel
     fills them in once (core/config.js), app-config.json staying as short as it was. The types hold core's config as `Filled<…>`,
     so the slot's path is never null. A button offered only sometimes comes from config like the others, and its slot
     says while what (`maybe(slot, path)`): `config.more`, `computed.pending`, `needs.offersRetry`. The control's slot
     `more` is `openMore`, since `more` is its config's More itself. A param's `label` and `placeholder` are words.
104. What is covered is core's one rule (2026-12-28). `covered` says whether the page, the sheet layer and the other
     layers take input, and focusOrder follows the same rule: an auto side sheet covers nothing. A front layer that is not
     expanded takes no input below its header. A blocking overlay takes the focus and names itself; drawer and fullscreen
     layers are dialogs named by the layer. A restore gives every deck page its saved fields (`scroll` for app-bar pages).
     The header FAB is gone; Listen now goes to the start deck.
105. The top bar is always the same row (Sofia, 2026-12-27): the start button, the end buttons, filled
     circles, and on the main decks the search button between them, a pill over all the room; a page opened from a deck has
     its title there instead (an artist's once its details have scrolled past). The decks show no title, and the header
     has no logo. On the Search deck the field takes the whole top row, with no buttons beside it, while the text cursor is in it (see 151). The search button is config
     (app-config.json) and its hire; nothing in api/ or core/ knows search. What it needed in general: `switchDeck.focus` and a
     travel that moves a piece's size (`props.size`). Between decks and pages the row stays still; only what differs fades.
106. One name for one thing (Sofia, 2026-12-28). A sheet layer has one `peek` for both layouts. An overlay's config is
     `DialogConfig`, `MenuConfig` or `SnackbarConfig`, each with only what it draws; `AnyOverlayConfig` is any of them.
     The front layer's position is `FrontPosition` ('expanded' | 'partial' | 'full') in queries, layout and design. A
     layer's pages are a list, found by id. `Point` and `DataLayer` are gone: `DataSource.offline?` says there is no
     network, loading is in `ContentData`, loading again is `LoadAgainCommand`.
107. The colours are Sonora's (Sofia, 2026-12-28; colours only, type and shapes later). `design/tokens.json` is dark and
    `$themes.light` the other theme, and the theme preference starts at dark. The dark front layer (`color.surface`) is
   the colour the bar's round buttons have on the back layer. The token list stays ours: tokens that now mean
    the same are one (one ink and one muted ink on both layers), and the new ones are `color.play`, the rose of playback
    (play button of the player, seek bar; the queue's playing row is a rose tint), and `color.miniPlayer`, the mini player's
    surface. Violet is `color.accent` everywhere else, a shade deeper than Sonora's so that white text on it reads at 4.5:1.
    Filled buttons are violet. On desktop the old header row is gone before the search bar crosses its buttons' place,
    and the new one fades in after it has left.
108. The type is Sonora's (Sofia, 2026-12-28). Text is Inter (`font.text.family`, set on the app at weight 500, card and list
    titles 600); page titles, section headings and big detail titles are Archivo (`font.title.family`; page and detail
    titles at `font.title.stretch`, 112 %). Subtitles are the text font too: `font.subtitle.size` stays; only the
    mini player's is mono (`font.mono.family`). Sizes are unchanged. The fonts are in `design/assets/fonts`, cut to the app's languages; Hebrew is the system
    font.
109. The first Sonora components (Sofia, 2026-12-28): chips, tabs, navigation items, section and group headings, cards and list
    rows take Sonora's look. One token is new, `color.accentInk`, the violet for text and marks
    (navigation labels, the tab underline); the mini player keeps its own low
    shape, 48 (`size.peek.height`), with a mono second line and plain buttons; only its colour is Sonora's. Chips have no outline; where they wrap in a panel an
    unselected one keeps a quiet fill, so that it reads as something to press. A navigation item's pill holds its icon
    only and its label stays under it. Section headings are Inter on every size. Differs from Sonora: tabs have no icons
    (a param option has none), and the selected tab's label is in full ink.
110. The rest of the components after Sonora (Sofia, 2026-12-28; only where the difference shows). Changed values and
    visuals only; no new token or variant, `color.chipOutline` and the button's `tone` are gone. Play is the rose on every
    page (one `playNowButton`; the `play*Filled` hires are gone), Next and Last are the quiet outlined button. Fields are
    filled pills without outlines; shuffle and repeat are muted when off and in `color.accentInk` when on; the offline bar
    is violet; a detail title takes two lines; the player's title and artist start at the cover's edge. The mini player
    closes the cover's place while nothing plays. Differs from Sonora: the seek bar is one thin line with a round thumb on
    both layouts; a dialog, the snackbar and the drawer keep their shape. Not done: the playing track's marker in a track
    list. `ItemData.current` is set only by the now playing queue's data, and `listRow` has no `current` prop.
111. An item says its state itself (Auralis's progress and status, 2026-12-28). Fields of `ItemData`: `progress`, `dot`,
    `dimmed`, `badge`, and words the app has in its locale files (`titleText`, `notes`, `line`); core words them and builds
    the label a screen reader hears. Rows, cards and carousel entries draw the marks with `coverMarks` and `badge`. A shelf
    says its `layout`: a row, a row with subtitles (`detailed`), or small tiles in columns (`tiles`: Jump back in). The
    marks belong to the cover: a flying cover carries them, moved, sized, cut and rounded with it as one drawing (Sofia,
    2026-12-28), and they fade out on it as it leaves a cover that has them, or in as it reaches one.
112. Detail pages (Auralis's, 2026-12-28). An item's words are `ItemText` (written out or a `TextRef`; a subtitle may be
    several), so `titleText`, `notes` and `line` are gone. A book, album or show is the `collection` page and an episode the
    `episode` page: the app bar's info has a link under the title (`DetailConfig.link`), and under the bar a deck page's
    `body` (facts as a `detail` with no art, show notes, headings) scrolls above its rows. The player's track is marked
    in every list by core (`computed.current`), not by each data source. A numbered item shows its number instead of art
    (`ItemData.number`), a finished one a check (`done`). Subscribing keeps an id in a named set (`toggleMark`,
    `$marks.<name>`). Why something cannot play is the list's empty text (an ICU select on the item's `reason`). Not there
    yet: a series page, so a series is text.
113. Row menus (Auralis's, 2026-12-28). One definition, `app-config.json` `buttons.more`: a button that opens a menu about one
    thing (`MenuConfig.item`, read as `$item` by its items' words and `when`s). A content gives it to each row (`more`, a
    shared button; `listRow` slot `more`, beside the row's button), and a header takes it with `{ kind: 'shared' }`, where
    `$item` is what opened the page. A button whose menu would hold nothing is not drawn. A `when` with `equals: null`
    also holds for a field that is not there. Play and Copy link are the page's only. Marking as finished is not offered:
    `done` is the backend's, and nothing would read a mark. Beside it: a header's other buttons are their icons while its
    find is open, a list with nothing in it has no search (`$content.empty`), and a popup menu with no room under its
    control opens above it.
114. Playlists and series (Auralis's, 2026-12-28). Library's kinds have Playlists (music) and Series (audiobooks); both open
    the `collection` page. `ItemData.image` is an `ImageRef`: one picture or several, and the app's image function draws four
    or more as four cells. A playlist's rows have their album's cover; a series' rows are its books, "Book 1" on, and its
    Resume plays the book you are in. A book's series line is a link and its menu has Go to series. A shared header item may
    say its own words, so the find switch is written once (`buttons.find`). A `ShellAction` says what runs when it is done
    or has failed (Copy link: the snackbar says which). A playlist's rows are moved by their handles (decision
    118).
115. Leaving an app-bar page, the still copies of its fill and its sheet fade away as the front layer's content fades in
    (2026-12-28). Both lie over the front layer, so held to the end they hid the list under the flying image, and the card it
    lands on.
116. Requests (Auralis's, 2026-12-28). Library's fourth tab: what was asked for, under In progress, Failed and Done, with a
    filter by kind, and in the row's and the page's one menu Cancel request, Try again and Remove (with Undo). Nothing in
    api/ or core/ knows what a request is: an action may be a `DataAction` the data source carries out (`send`), a page's
    `$opener` is read again where the source can give the item as it is now (`item`), a presentation may hold by itself
    (`when`: the tab is a list), and an empty list may offer a button (`emptyAction`). A requested thing keeps its badge
    everywhere and is listed in its library tab as before; once cancelled or removed it is not in the library. Pick another
    release is not there. Tabs are as wide as their labels at least, share the row while they fit and scroll when not; the
    indicator sits where the selected one is measured to be.
117. Search (Auralis's, 2026-12-28). Under the field, a chip row picks the kind once something is typed. Results are
    grouped: Top result (with every kind shown), In your library, Not in your library, the best match first; suggestions
    are ordered the same way. A list may give its rows buttons of its own beside their menu (`rowActions`, each where its
    `when` holds): Request, a show's Subscribe, the top result's Play. An item may be `featured` (a row drawn large). A
    thing that is not here has Request on its row and its page; asked for, it says so and the snackbar's View opens
    Library's Requests. A button is heard by its label, its hire's words only where it has none. A badge takes its `short`
    words where its line does not fit. Library offers no genre or year for playlists and series, which have none to pick by.
120. Lyrics and spoken things (Auralis's, 2026-12-28). A track says whether it is speech (`spoken`), its unit and who made
    it; core knows no books or podcasts, config conditions read those. The player holds a `speed` for spoken tracks, a sleep
    timer (a time, or the end of the track) and `seekBy`. Items placed in a track (`data.at`) mark the one reached and fade
    those ahead; a sheet's list follows it until scrolled by hand (`PageSheetState.away`), with a button to follow again,
    and a press on a line seeks there. A spoken track has speed, back, play, forward (by the skip interval) and the sleep timer in place
    of the music transport, and music has the sleep timer in Now playing's menu. Under the transport, a card about the
    maker is reached by scrolling.
121. Settings (Auralis's, 2026-12-28). Playback, Downloads, Library and Appearance are app-bar pages of param-control rows
    over prefs, above the made-up ones; each row of the first page says what is set, worded by config and handed to the
    data source. The app has prefs of its own (`Prefs` and `PrefSpecs` take any name), read as `$prefs.<name>`. On these
    pages a flag is a switch with its line (`ParamSpec.description`) and a choice is a row saying what is chosen, which
    opens a menu of the choices (`openOverlay` from the control). A control may do more on a choice
    (`ParamControlConfig.action`: the speed also sets the player's), a param may take its value from a pref until set
    (`defaultPref`: Library's view), and `seekBy` takes `times` (the skip interval). Keep playing, Wi-Fi only, new
    episodes and quality are only stored.
122. Editing on the Components page (Sofia, 2026-12-28: "edit the components in the artifact, so that you can see the changes I
    make and then adapt accordingly"). The page is an overview; a component opens to its visuals as controls, beside its real
    previews. A visual that differs by a setting or a screen is one row per value (`leavesOf`, `withLeaf` in design/overrides.js).
    Edits are the one patch every page and the mockup read. In the artifact the patch is also the document `edits/current`
    of its own database (build-artifact.mjs `syncEdits`): Claude reads it with db_get, writes the changes into the design
    files, updates the artifact, then deletes the document, which clears the edits on every device.
123. The scrollbar answers the mouse (Sofia, 2026-12-28: "The scrollbar must be responsive to mouse hover and click! it
    should remain visible, increase slightly in opacity, and double in width when hovered"). On the strip at the end edge
    the thumb stays, twice as wide and a little stronger; dragging it scrolls, the bar collapsing first and expanding last;
    a press above or below it moves a page. The thumb shows the whole offset, collapse included, on the
    expanded surface's track, so scrolling down always moves it down. Touch and pen scroll as before. Where the
    alphabetical index shows, the thumb and strip stand inside of it.
124. The whole page scrolls from anywhere on it (Sofia, 2026-12-28: "In artist pages, it's not possible to scroll just from
    the back layer"). A wheel or a vertical swipe on the back layer (its buttons, tabs and top row too) or on the front
    layer's header does what one on the header's detail does: the panel while revealed, else the content. Of nested
    surfaces the innermost answers; a sideways swipe stays with what is under it.
125. While a page's bar collapses under a scroll, only what moves is drawn (Sofia, 2026-12-28: scrolling "is super patchy
    still"): the bar, the layers it moves, and in the wide form the sheet layer, whose peek floats on their edge
    (`MOVED_BY_BAR` in the shell). `createKeep` (platforms/web/draw.js) keeps every other node as it was last built and drawn,
    and its components skip the drawing; `contractTree` takes such nodes from `opts.kept`. Any other change draws everything,
    and so does the end of the scroll. A wheel's notch glides and a flick runs on (scroll.js), as in what the browser scrolls.
126. A dropdown is a button of ours that opens the app's menu with the choices, the chosen one ticked (Sofia, 2026-12-28), as
    the choice rows of Settings do: its hire sends `openOverlay`. The browser's own select is gone. A popup menu of a control
    in the frame's start half hangs from the control's start edge.
127. The navigation has a state of its own (Sofia, 2026-12-28: "why is navigation expanded not part of state? its state policy
    should obviously say that it doesn't reset even when a page changes"). `AppState.navigation.expanded`, by
    `navigation.statePolicy`; the rail's toggle sends `toggleNavigation`, and nothing else turns it. It is kept in the
    snapshot. Before, the drawer layer was the expanded rail on a wide screen, so the drawer's policy (closed on a deck
    switch) collapsed it, and back closed it. The drawer is the narrow screen's menu only: `wide: 'rail'` and `form` are gone.

128. Filter chips and choice chips are two components (Sofia, 2026-12-28): `filterChips` (several on; its option
    `filterChip`, no check) and `choiceChips` (one on; its option `choiceChip`, a check while selected). They share only
    their spacing (`chipRow`) and a chip's shape and colours (`chip`), and each has its own DC. Before, both drew the same
    `chip`, so a check meant for choice chips showed on filter chips too.
129. One button size (Sofia, 2026-12-28: "I have no idea why you're keeping this size 48, i don't want it"): every button and
    icon button is 36 (`size.button`, `size.iconButton`); `button` and `iconButton` have no `size` setting. The play button of
    the player (`fab`) and the search field are not buttons of this kind and keep their sizes.
130. A hire has no look of its own (Sofia, 2026-12-28: "WHY THE FUCK ARE THERE RANDOM OVERRIDES?", "it should all come from
    code below"). `HireDef.visuals` is gone, a rule checks it. What a hire used to override is a setting of its component
    (button emphasis `play`, detailHeader layout `person`) or a child component (backHeader, peekHeader, trackRow, link …).
    The hires that then were the same are one (`filledButton`, `textButton`, `outlinedButton`).
131. The Components page draws nothing by hand (Sofia, 2026-12-28: "the components shown must also not be made by hand, but
    instead be as what's shown in the mockup"). platforms/web/examples.js runs the app through scenes and takes each component
    as drawn there; the first picture of a card is live: its scene's app does what it asks and the page takes what it then
    draws. The shell and that page share platforms/web/context.js. Only what can be seen in a
    scene is mounted (closed layers and covered pages are left out), and a page starts from the sizes it last reported, so most
    scenes are drawn once: all of them in about 4 s where it was 8.
132. `contentBlock` is gone: nothing used it.133. A component's own motions stay in the `motion` section of its own file (Sofia, 2026-12-28); choreography.json keeps what a
    change in the app starts.
134. No more arc (Sofia, 2026-12-28): a played or queued cover shrinks on its way to right above its place in the mini player and falls
    straight down. "The distance that it falls is affecting its speed. it shouldn't": the fall speeds up the same way every time, to
    a top speed (`FallPath` speed, speedUpMs), where before one eased run was stretched over the whole way.
135. A delayed tween that is the second one on a property leaves the property to the first until its time comes. Since ebb3fb0 it
    held its own first value from the start, which made title and controls jump aside, and put the clip and the shade of
    `last` (reveal) one place off, so the picture was neither cut nor shaded by the controls.
136. No button has an outline (Sofia, 2026-12-28: "I don't want that disgusting outline on buttons"): the visual `border` of button and
    chip is gone, and the emphasis `outlined` is `tonal`, a quiet fill.
137. Icon buttons are 40 (Sofia's edit on the Components page, 2026-12-28); buttons with text stay 36.
139. The check is on chips where several can be picked (Library's genres), not where one is (Browse) (Sofia, 2026-12-28: "it's the other
    way around", "the names you used are unclear"). choiceChips / filterChips are singleSelectChips / multiSelectChips, as are their hires.
138. On the Components page an opened component links to those inside it (Sofia, 2026-12-28: "Components should link to the
    components they use inside them"): the ones the app draws right in it, read from the scenes (`insideOf`), and the parts it
    names; nothing is listed by hand. "it should be possible to search them": by name first, then by description.
140. The search bar and the field it opens are 40, a range field is 36 (Sofia's edits on the Components page, 2026-12-28).
141. The step `keep` (Sofia, 2026-12-28: "the currently playing image changes before the new one lands", "apply the same principle more
    generally"): a component keeps the look it had until a point of another step. Played now, the mini player keeps its cover, text and
    controls until the new cover lands. It already works, and is read, as the new one. Of the other rules none needs it: page changes,
    launch hide the piece a copy flies to until it lands, next and last change nothing in the peek, and the rest move no copies.
142. Busy controls dim only after `state.busy.delay` (500 ms): every play dimmed the play button for the moment a track took to load.
143. The mini player row is always on a layer of its own (`will-change` in NowPlaying.dc.html). Before, a play put it on one at the press (steps.js, tween) for the dip at the landing. That is why its lines and controls shifted by some pixels at the press (Sofia, 2026-12-28, who saw it gone). The title, the subtitle and each control
    are too, for `next` and `last`, which move them on their own.
144. A copy that lands lets go of what `keep` held in the same moment (steps.js, `ctx.landed`), instead of two clocks ending side by side, and from then on rounds to pixels with the row it joins. For a cover seen landing under the kept one and a little off it (Sofia, 2026-12-28). A step anchored on one that did not run is skipped before its piece is looked up: playing a chapter whose cover isn't on the screen threw an error.
145. Going to Search leaves its front layer up; its filters are behind the reveal button, as on the other decks (Sofia, 2026-12-28).
    A press on the search bar collapses it (Sofia, 2026-12-28; `editParam`), and so does typing on after a search (the new lifecycle event
    `paramPending`): the filters and suggestions are there.
146. `docs/api-page/api.md` is the API page as Markdown, written by the page's own build (markdown.mjs), for a Claude's context (Sofia, 2026-12-28). Build the page after a change in api/, app/app-config.json or words.mjs.
147. What starts playing is what flies into the mini player: a row without a picture flies itself and becomes the cover on its way (Sofia, 2026-12-28).
148. `last`: the skip button starts to slide aside before the play button. The other order was tried and taken back (Sofia, 2026-12-28).
149. `last`: the controls move aside over 300 ms with a soft stop (was 150), 60 ms apart (was 30): it ended too abruptly (Sofia, 2026-12-28).
150. Queueing from a row menu shows no message (Sofia, 2026-12-28): the item is seen flying into the mini player. Removing from the queue and clearing it still offer Undo.
151. Search's bar looks as on the other decks until the text cursor is in it; then the buttons beside it go and it takes the row (Sofia, 2026-12-28). The field
    is an item of the header itself (`kind: 'paramControl'`), so it is one field that grows, and Search's row is where every deck's is. The page keeps
    `params.typing`, set by the new intent `editParam`. On wide screens the bar has its full width anyway, so nothing beside it goes.
152. A menu is a popup beside what opened it at every size; only what a ⋮ button opens is a bottom sheet on a phone (Sofia, 2026-12-28): `menu` and its
    child `menuSheet`, placed by the overlay's id (`menu`, and `menuSleep` for the sleep timer's opened from one).
153. The main decks share one top row (Sofia, 2026-12-28: "just make the header the same on all of the decks"). The search button on Browse and Library is
    drawn by Search's own field (hire `searchBar`), so it is the same field that takes the cursor and widens; the deck switch plays nothing on the row, and
    `searchBarMoves` and the component `searchBar` are gone. What a `focus` in `switchDeck` leads to (`editParam`) is part of the same change.
154. Tabs have no line under them, on the back layer and in the player's sheet; badges are 20 tall, tabs 40 (Sofia, on the Components page, 2026-12-28).
155. Jump back in is a component of its own, `tileGrid`, holding `tile`s (Sofia, 2026-12-28: "it's clearly a different component"); it was the carousel with a
    setting. A placement may now say `layout`, so composition picks the component by the shelf's layout. Both draw their heading with `shelfHeading`.
156. Tabs are as wide as their labels at every screen size, from the start side (Sofia, 2026-12-28); they shared the bar's width before.
157. The web's player plays every combination of the blocks its types allow (Sofia: written once, combined freely): every property in a tween, both axes at once,
    loops and holds, travels onto a press or an edge, joins at the end of straight ones, reveals by any side of an edge, swaps along y, matching ones without a commit,
    conditions on the event and the app. Only a progress clock in a rule stays an error, as no rule needs one: what follows a scroll is laid out by core. Checked against the player before it: the click-through plays the same animations.
158. On Browse and Library, while the back layer is revealed, the account button is an X that conceals it, and the menu button and search field fade out (Sofia, 2026-12-29; first it was the menu button).
    One item does both: a button's action may be a rule (`IfActions`), as its label and state may.
159. The last button of a front header sits under the account button: both end 16 from the edge (Sofia, 2026-12-29).
160. On Components every picture works, whatever its size, not only the first small one (Sofia, 2026-12-29). A menu row is 48 on every layout, as she set it there.
161. In Library, while the back layer is revealed, the tabs are gone and the name of the tab in use is the top row's title, beside the X (Sofia, 2026-12-29).
    The controls row has a when; a text item `tab` in the header carries the name. A controls row that is hidden stays drawn, with shown false, so the region can fade, but takes no room: the panel moves up.
    The name flies between the two (travel, props size: the same words in another size of letters grow as one drawing). Tapping another tab reveals too, so that change says `reveals` and has its own rule; there the new tab's name flies (`@after`).
162. A chip's and a tab's colours fade when it is picked (Sofia, 2026-12-29).
163. The top bar of a layer (Now playing, Settings, Account) is as tall as a page's, 64, with the same round filled buttons 16 from the edges (Sofia, 2026-12-29).
164. On a phone Library's front layer goes all the way down, only its header left at the bottom, as in Search; on wide screens it stops under the panel (Sofia, 2026-12-29). A front layer's collapse may be a rule.
165. The tab's name goes to the title in an L: along the tabs to the start, then up, round a corner; and back the same way (Sofia, 2026-12-29). It is a travel path of its own, CornerPath.
166. The mockup's data is Auralis's example data with its pictures (app/catalog.js, app/art), from this repo's main (Sofia, 2026-12-29). No generated titles. The songs and episodes Auralis doesn't name were made up.
167. Add to queue: the play button moves aside first, then skip (Sofia, 2026-12-29; it was the other way around).
168. Library's tabs: picking another tab leaves the front layer where it is; only pressing the tab already picked collapses it (Sofia, 2026-12-29).
169. Library has no search of its own any more: its front header ends in a filter icon (filter_list), which collapses the front layer to show the filters (Sofia, 2026-12-29). The search bar on top still searches everything. Collections and person pages keep theirs.
170. Changes that came too early (Sofia asked for all of them to be looked for): opening an album covered the old page's content at once, so it never faded; the album's own fill now fades in over it. On a wide screen the front layer's corner beside Now playing now rounds and squares with the slide. Checked by comparing each press's first moment with the picture before it.
171. Touch: a press shows after the finger has stayed 100 ms or lets go, and not when it scrolls or stops a scroll; a finger never hovers (Sofia, 2026-12-29: things answered to taps while scrolling). interactive.js, scroll.js.
172. The bottom bar has the colour of the page's content and no shadow, nor has the closed player above it. Scrolling down hides its labels and makes it shorter (navigation.labelsHidden, a new state with its policy in app-config.json); scrolling up, coming to the top or going somewhere shows them again (Sofia, 2026-12-29). The page's own room stays that of the full bar, so its scroll never jumps.
173. The closed player is a pill, 48 tall, that floats above the bottom bar with the page's content showing around it; opening it grows it into the sheet. On a wide screen the floating card is a pill too (Sofia, 2026-12-29). Core places both (sheetLayer.peekPlace).
174. The bottom bar has a shadow in the page's own colour (shadow.page), so that it is seen only over pictures and text (Sofia, 2026-12-29; it takes back the bar's 'no shadow' of 172). The closed player above it has none; the wide screen's floating card keeps shadow.card. The bar lies under the player, so its shadow doesn't tint it.
175. The bottom bar is 72 tall, with its labels or without (it takes back 172's shorter bar), and its destinations keep within the closed player's width (Sofia, 2026-12-29).
176. While the bottom bar's labels are hidden, its icons shrink as one group towards the middle, to 0.86 (measured in the app Sofia showed); the bar's height doesn't change (Sofia, 2026-12-29).
177. The artifact's mockup can be shown full screen (Sofia, 2026-12-29): the page around it goes away and its device takes the screen's own width and height, live. Where the browser refuses a real full screen it fills the frame, with a small button to leave.
178. Full screen leaves 20 px under the bottom bar, in its colour, for the phone's gesture line (Sofia, 2026-12-29): Device.safeBottom, which layout adds to the bar's height.
179. The bottom bar's destinations keep 24 px further in than the closed player on each side, and a navigation item's press and hover show only on the pill around its icon, in the bar and the rail (Sofia, 2026-12-29). The whole item is still what can be pressed.
180. Every icon is drawn at the regular weight (400), whatever the weight of the words beside it: those in the bottom bar, badges and buttons took the words' bold (Sofia, 2026-12-29).
181. Full screen keeps 16 px under the bottom bar, not 20. Its icons no longer shrink while the labels are hidden (it takes back 176), they only move closer together; with labels they stand a little further apart than in 179 (Sofia, 2026-12-29).
182. On scroll the bottom bar's icons stand 90 px apart on a 360 px phone, not 80 (Sofia, 2026-12-29).
183. A fully collapsed front layer fades out what is under its header, the alphabetical index too, so nothing shows around the floating player (Sofia, 2026-12-29).
184. A collapsed front layer, partly or fully, only answers a tap, anywhere on it, which expands it: its content can't be pressed or scrolled (Sofia, 2026-12-29).
185. Jump back in has two columns on every phone from 320 px wide: a tile may be 140 px there, not 160, which left one column just under 360 (Sofia's phone, 2026-12-29).
186. A card with its words under its image, in a shelf or the grid, shows its press and hover only on the image, in the image's own shape (Sofia, 2026-12-29). The whole card is still what can be pressed. The focus ring still goes around the whole card.
187. Opening and closing Now playing, the cover flies between the closed player and the page, as from a card to its page, and the closed player's words and buttons fade out at once on opening (Sofia, 2026-12-29). The cover keeps the sheet's own clock, so that it stays inside it. On opening the pill's colour is the last thing to change, once the page has faded in, and its corners stay round until it has all but arrived: when they change is what matters, the sheet's own speed was right. Neither the row nor the page's top bar (playerPage headerFill) has a fill of its own: the sheet is one colour all the way. The page's own sheet (Up next) needs a fill, so its colour changes with the pill's.
188. An opened page (an album, an artist) goes on behind the closed player and the bottom bar, as the decks do; its content only ends with room for them (Sofia, 2026-12-29).
189. A component's file has one way to say each thing (Sofia, 2026-12-30: make the component def make sense). `variant: true` and `variants` were two meanings of one word: the first is gone, since a component that adds no props, parts or events plainly only restyles its parent. States and statuses are one list; what may be left out, and which prop says the state, are written in the prop's own type; what an option is drawn as is a part; events are a map, as props are. One rule for `extends`: everything written is added to the parent's. `picks` stays, as in a hire (52).
190. A component must use all of the contract it is hired for: every prop, slot and intent, itself or through a hire it fills a slot with (Sofia, 2026-12-30). The type check holds each hire to it (`AllOf`). 107 of 146 hires, 51 components, leave something out; the contracts are still to be put right.
191. app/app.json is now app/app-config.json (Sofia, 2026-12-30). Older notes were given the new name too; the changelog's older entries keep the old one.
192. app-config.json went from 8,927 lines to about 2,900 (Sofia, 2026-12-30: "this is gigantic", "yes i want you to shrink it"). A value that fits on a line stands on one (tools/format-data.mjs, width 120; run it after an edit), and what was repeated stands once: shared buttons, statePolicies, messages. core/config.js writtenOut puts all of it back as the app loads, so core, the rules and the contracts see the same config as before. Checked by comparing the two: only two things differ. A message's own button now closes the message before it acts (Undo did it after), and nine layer pages without a search lost the `find` param they never used.
193. A drawing file (<Name>.dc.html) may use only what its component declares: its props, slots, events, sizes and colours, and the drawing helpers every drawing file gets (platforms/web/drawing.d.ts) (Sofia, 2026-12-30). The type check holds script and template to it. For that each component's .d.ts now also lists its sizes and colours, by name and type; the values stay in the .json. platforms/web.json says which components a file draws besides its own (alsoDraws: Header also draws appBar and frontHeader, which only a comment said). 101 reads in 39 files are of things their component does not declare; still to be put right.
