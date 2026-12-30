/**
 * Backdrop Nav — CONTRACT
 * Abstract API layer: shapes, intents, queries, events, invariants. No logic.
 * Every implementation (web core, native, …) must satisfy this. Invariants live in ./invariants.js and run against any Model.
 *
 * VERSION: contract 18.0.0 (semver — see docs/CHANGELOG.md for the compatibility policy)
 *   minor: additive & optional · major: removals, renames, changed meaning, newly required fields.
 *   Implementations MUST reject config / specs / snapshots whose major differs from theirs.
 *
 * Style: every object shape is a named type; a union lists named members (type A = B | C). No anonymous { } in fields.
 * Order: top-down by dependency — shared vocabulary first, then the app (config), then runtime (state, events, queries),
 * then design (layout, specs, interaction). Every type is defined before it is used; each recursive cycle has one forward
 * reference, marked 'recursive'.
 *
 *   A  Version & primitives          G  Pages, decks, layers
 *   B  Values (conditions, props)    H  App config
 *   C  Params                        I  State
 *   D  Domains used by actions       J  Events
 *      (prefs, session, persist,     K  Data + content states
 *       player, overlay, items)      L  Queries
 *   E  Intents & actions             M  Layout (§14)
 *   F  Config objects (items,        N  Specs (§15) + platform manifests
 *      headers, rows, content)       O  Interaction (§20)
 *                                    P  Model
 *   M2 Contracts (what each drawn    Q  Composition (hires, clauses,
 *      config object offers)            placements: app/composition.json)
 * Domains map 1:1 to Rust modules (docs/RUST.md): nav · overlay · session · route · persist · player (optional) · layout ·
 * specs · data · interaction.
 */

// ═════════════════════════════════════════════════════════════
// A. VERSION & PRIMITIVES
// ═════════════════════════════════════════════════════════════
export declare const CONTRACT_VERSION: '18.0.0';
export type SemVer = `${number}.${number}.${number}`;

export type DeckId = string;
export type LayerId = string;
export type PageId = string;
export type PageTemplateId = string;
export type ItemId = string;
export type SourceRef = string;         // the name of a data handshake (AppConfig.dataHandshakes)
export type ComponentName = string;
export type GateId = string;
export type LocaleId = string;           // BCP 47, e.g. 'en', 'fi', 'he'
export type TextId = string;             // e.g. 'filters.summary'
export type ShellActionId = string;      // shell-owned commands with no core state (share, copy link…)
export type StatePath = string;
//   a dotted path into a page state: 'params.tab', 'back.expanded', 'front.scroll'
//   '$opener.<field>' the item that opened the page · '$<as>.<field>' a repeat element / '$item' / '$group'
//   ('$item' in a row's menu is the row's item; in a page's own header it is what opened the page)
//   '$marks.<name>'   the ids in that set (AppState.marks)
//   '$prefs.<name>'   a preference (AppState.prefs)
//   '$navigation.<field>'   AppState.navigation
//   '$value'          in ParamControlConfig.action: the chosen value
//   '$player.<field>' the player (§D4): current.<field> · index · status · positionMs · shuffle · repeat · queue
//   '$content.<field>' the page's content: items · total · tracks (every item's track / tracks)
export type LayoutClass = 'compact' | 'wide';
export type Direction = 'ltr' | 'rtl';
export interface Device { width: number; height?: number; touch: boolean; safeBottom?: number }   // without a height, layout takes app's frameHeight; safeBottom: px at the bottom edge kept free under the bottom bar (the phone's own gesture line)
export interface Breakpoints { compactMax: number; minContent: number }   // the rail's width: design (navigation hire)
export interface Rect { top: number; left: number; w: number; h: number }   // left: from the start side (the right in a right-to-left language)

// ═════════════════════════════════════════════════════════════
// B. VALUES — conditions, prop values, texts, sources
// Values depend on state only through paths, derived values and conditions — no expressions.
// ═════════════════════════════════════════════════════════════
export type DerivedId = string;          // the engine's list: DERIVED_IDS
export declare const DERIVED_IDS: readonly DerivedId[];
//   'deckName' · 'pageTitle' · 'contentSummary' (item count text) · 'total' (number of content items) ·
//   'count' (of: list length; other values 1 unless empty) · 'summary' (of a param: its option labels / its value) ·
//   'changed' (of a param: what its control shows differs from its default) ·
//   'filters' (how many of the page's `filter` params differ from their default) ·
//   'scrolled' (the page's content is scrolled off the top; changes only when it crosses 0)
export type QueueRelation = 'empty' | 'contains' | 'absent';   // the queue is empty · holds every track of `of` · lacks some of them
export interface PathEquals { path: StatePath; equals: unknown }     // deep equality; page paths must lie in a field the state policy declares
export interface PathIncludes { path: StatePath; includes: unknown } // the list at path contains the value
export interface EnvEquals { env: 'layout' | 'touch' | 'sheet' | 'dir'; equals: unknown }   // 'compact' | 'wide' · boolean · 'none' | 'beside' | 'over' · Direction
export interface DerivedEquals { derived: DerivedId; of?: StatePath; equals: unknown }
export interface LayerOpen { layer: LayerId; open: boolean }      // is the layer open (e.g. the rail hamburger toggles)
export interface PlayerIs { player: 'status' | 'queue' | 'shuffle' | 'repeat' | 'speed' | 'sleep' | 'sleepMs'; of?: StatePath; equals: unknown }   // queue: QueueRelation of the tracks at `of`
// recursive: refers to Not, All, Any (defined below)
export type Condition = PathEquals | PathIncludes | EnvEquals | DerivedEquals | PlayerIs | LayerOpen | Not | All | Any;
export interface All { all: Condition[] }
export interface Any { any: Condition[] }
export interface Not { not: Condition }

export interface Bind { bind: StatePath }
export interface Derived { derived: DerivedId; of?: StatePath }
// recursive: refers to TextRef, IfValue (defined below)
// PropValue<T>: a value of type T, written plain or as a rule that answers with one (a TextRef answers a string)
export type PropValue<T = string | number | boolean | null> = T | Bind | Derived | (string extends T ? TextRef : never) | IfValue<T>;
export interface TextRef { text: TextId; args?: Record<string, PropValue> }   // ICU MessageFormat subset
export interface IfValue<T = string | number | boolean | null> { if: Condition; then: PropValue<T>; else: PropValue<T> }

export interface DataSourceRef { dataSource: SourceRef; params?: Record<string, PropValue> }
/** Fixed in config or fetched (the dataSource's items). Fixed values resolve as 'ready'. */
export type Source<T> = T | DataSourceRef;
export interface TitleFromItem { from: 'item'; field?: string }   // a template's title: the opening item's field (default 'title')
export type Title = string | TitleFromItem | TextRef;

export interface SupportedLocale { id: LocaleId; dir: Direction }
export interface LocaleConfig { default: LocaleId; supported: SupportedLocale[] }

// ═════════════════════════════════════════════════════════════
// C. PARAMS — the values a page holds for its controls
// The engine knows only their type: state, URL codec, history, state policy and data params.
// ═════════════════════════════════════════════════════════════
export type ParamName = string;
export type ParamType = 'choice' | 'choices' | 'text' | 'flag' | 'number' | 'date';
export type ParamMotion = string;        // picks a page.params choreography rule by its motion: 'slide', 'swap', 'default'
export type NumberRange = [number, number];
export type DateRange = [string, string];
export type ParamValue = string | string[] | boolean | number | NumberRange | DateRange | null;
export interface ParamOption {
  value: string;
  label: TextRef | string;
  when?: Condition;                      // offered only while it holds; chosen and then gone, the default counts
}
export type ParamApply =
  | 'immediate'                          // a change applies at once
  | 'onApply';                           // a change waits in the page's pending values until applyParams (search while typing; an Apply button)
export interface ParamSpec {
  type: ParamType;
  label?: PropValue<string>;             // what the param is called ("Genre"); may switch by state · design decides whether a control draws it
  placeholder?: PropValue<string>;       // a hint while it is empty ("Search anything")
  apply?: ParamApply;                    // default 'immediate'
  options?: Source<ParamOption[]>;       // choice / choices, in order
  axis?: boolean;                        // ordered siblings → its change carries a direction
  motion?: ParamMotion;                  // default 'default'
  range?: boolean;                       // number / date: [from, to]
  min?: number;
  max?: number;
  step?: number;
  url?: boolean;                         // default false
  history?: 'replace' | 'pushFirst';     // pushFirst: leaving the default adds a history entry; back returns to the default
  data?: boolean;                        // passed to the content dataSource; default true
  filter?: boolean;                      // narrows what is shown: counted by the derived 'filters' while off its default
  description?: PropValue<string>;       // a line saying what it does, under a switch's label
  defaultPref?: PrefName;                // while its value is null (its policy's default), that preference's value
}
export type Params = Record<ParamName, ParamSpec>;

// ═════════════════════════════════════════════════════════════
// D. DOMAINS USED BY ACTIONS
// ═════════════════════════════════════════════════════════════
// ── D1. Prefs
export type Theme = 'light' | 'dark' | 'system';   // system: what the device asks for
export interface Prefs {
  reducedMotion: boolean;
  theme: Theme;
  textScale: number;                     // multiplies every font size and line height; what holds text grows with it
  locale: LocaleId;
  [name: string]: ParamValue;            // the app's own (AppConfig.prefs)
}
// the settings as params (AppConfig.prefs): their type, label, options, min / max / step and default. A param control binds
// one (ParamControlConfig.pref) and its choice sends setPrefs; a value the spec does not allow is left out
export interface PrefSpec extends ParamSpec { default: ParamValue }
export type PrefName = string;
export interface PrefSpecs {
  reducedMotion: PrefSpec;
  theme: PrefSpec;
  textScale: PrefSpec;
  locale: PrefSpec;
  [name: string]: PrefSpec;              // the app's own
}
// ── D2. Session (§10) — gates before the app
export interface PermissionMissing { permissionMissing: string }
export type SessionPredicate = 'signedOut' | 'onboardingPending' | PermissionMissing;
export type PermissionStatus = 'granted' | 'denied' | 'unknown';
export interface SessionState { signedIn: boolean; onboarded: boolean; permissions: Record<string, PermissionStatus> }
export interface SignedIn { type: 'signedIn' }
export interface SignedOut { type: 'signedOut' }
export interface Onboarded { type: 'onboarded' }
export interface PermissionChanged { type: 'permission'; name: string; status: 'granted' | 'denied' }
export type SessionEvent = SignedIn | SignedOut | Onboarded | PermissionChanged;
// Invariant: signing out resets every deck and layer stack, overlays, focus returns and history.
// ── D3. Persist (§12) — restart / process death
export interface PersistPolicy {
  stacks: 'all' | 'activeDeck' | 'none';
  pageFields: StatePath[];
  layers: 'none' | 'recordedOnly' | 'all';
}
export interface PageSnapshot { id: PageId; fields: Record<string, unknown> }
export interface DeckSnapshot { pages: PageSnapshot[] }
export type Marks = Record<string, ItemId[]>;   // named sets of items the person keeps; read as '$marks.<name>'
export interface Snapshot { version: number; contractVersion?: SemVer; activeDeck: DeckId; decks: Record<DeckId, DeckSnapshot>; layers?: Record<LayerId, PageId[]>; prefs?: Prefs; marks?: Marks; navigation?: NavigationState }
// Invariant: restore(snapshot(state)) equals state on every persisted field.
// ── D4. Player (§13) — OPTIONAL domain. Core owns WHAT plays; shells make sound and report facts.
// Without a player, player actions are unavailable, '$player' paths are undefined and PlayerIs conditions are false.
export interface Track {
  id: ItemId;
  title: string;
  durationMs?: number;
  source: SourceRef;
  spoken?: boolean;                      // speech, not music: it plays at the player's speed
  [field: string]: unknown;              // extra fields: content for components
}
export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';
export type RepeatMode = 'off' | 'all' | 'one';
export interface PlayerState {
  queue: Track[];
  index: number;                         // -1 = nothing
  status: PlayerStatus;
  positionMs: number;                    // where in the track
  repeat: RepeatMode;
  shuffle: boolean;
  order: number[];                       // the queue's indices in the order they play
  speed: number;                         // what a spoken track plays at
  sleep: SleepMode;
  sleepMs: number;                       // the timer's chosen length; 0 without one
  sleepMinutes: number;                  // what is left of it, rounded up; 0 without one
}
export type SleepMode = 'off' | 'timer' | 'trackEnd';   // trackEnd: it stops where the track in use ends
export interface PlayQueue extends AsksToChange<'player.queue' | 'player.index'> { type: 'playQueue'; tracks: Track[]; start?: number; positionMs?: number }   // start: which track, positionMs: where in it
export interface Enqueue extends AsksToChange<'player.queue'> { type: 'enqueue'; tracks: Track[]; next?: boolean }
export interface Transport extends AsksToChange<'player.status' | 'player.index'> { type: 'play' | 'pause' | 'toggle' | 'next' | 'previous' }
export interface PlayerToggle extends AsksToChange<'player.shuffle' | 'player.repeat'> { type: 'toggleShuffle' | 'cycleRepeat' }   // cycleRepeat: off → all → one → off
export interface PlayIndex extends AsksToChange<'player.index'> { type: 'playIndex'; index: number }          // jump to a queue entry
export interface MoveInQueue extends AsksToChange<'player.queue'> { type: 'move'; from: number; to: number }  // the entry at from takes the play place of the one at to (queue indices; the current track keeps playing)
export interface PlayNextInQueue extends AsksToChange<'player.queue'> { type: 'moveNext'; index: number }      // that entry plays right after the current one
export interface RemoveFromQueue extends AsksToChange<'player.queue' | 'player.index'> { type: 'remove'; index: number }   // the current one: the next takes over
export interface ClearUpNext extends AsksToChange<'player.queue'> { type: 'clearNext' }                        // takes out all that is to come
export interface UndoRemove extends AsksToChange<'player.queue' | 'player.index'> { type: 'undoRemove' }         // puts back what the last remove / clearNext took out
export interface Seek extends AsksToChange<'player.positionMs'> { type: 'seek'; positionMs: number }
export interface SeekBy extends AsksToChange<'player.positionMs'> {
  type: 'seekBy';
  ms: number;                            // from where it is; negative: back
  times?: number;                        // ms is taken that many times
}
export interface SetSpeed extends AsksToChange<'player.speed'> { type: 'setSpeed'; speed: number }
export interface SetSleep extends AsksToChange<'player.sleep'> { type: 'setSleep'; ms?: number; atTrackEnd?: boolean }   // neither: off
export interface SetRepeat extends AsksToChange<'player.repeat'> { type: 'setRepeat'; repeat: RepeatMode }
export interface SetShuffle extends AsksToChange<'player.shuffle'> { type: 'setShuffle'; shuffle: boolean }
export interface PositionFact { kind: 'position'; ms: number }
export interface ErrorFact { kind: 'error'; message: string }
export interface SimpleFact { kind: 'ended' | 'buffering' | 'ready' | 'time' }   // time: the clock has moved (the sleep timer)
export type PlayerFact = PositionFact | ErrorFact | SimpleFact;
export interface Reported extends AsksToChange<'player.status' | 'player.positionMs' | 'player.index' | 'player.sleep'> { type: 'reported'; fact: PlayerFact }
export type PlayerIntent = PlayQueue | Enqueue | Transport | PlayerToggle | PlayIndex | MoveInQueue | PlayNextInQueue | RemoveFromQueue | ClearUpNext | UndoRemove | Seek | SeekBy | SetSpeed | SetSleep | SetRepeat | SetShuffle | Reported;
export interface LoadCommand { type: 'load'; track: Track; autoplay: boolean; positionMs: number; speed: number }
export interface SpeedCommand { type: 'speed'; speed: number }   // what the track in use plays at now
export interface SeekCommand { type: 'seek'; positionMs: number }
export interface SimpleCommand { type: 'play' | 'pause' | 'stop' }
export type PlayerCommand = LoadCommand | SeekCommand | SpeedCommand | SimpleCommand;
export interface PlayerModel {
  getState(): PlayerState;
  dispatch(i: PlayerIntent): PlayerCommand[];
  current(): Track | null;
  supports(i: PlayerIntent): boolean;    // transport / seek / seekBy / playIndex / move / moveNext / remove / setSleep need a queue; playQueue / enqueue need tracks; clearNext something to come; undoRemove a removal
}
export declare function speedOf(state: PlayerState, track: Track | null): number;   // what a track plays at
export declare const PLAYER_INTENT_TYPES: readonly PlayerIntent['type'][];
// ── D5. Overlay (§9) — transient UI above everything; back closes the topmost blocking one first
export type OverlayKind = 'dialog' | 'menu' | 'snackbar';
export type OverlayHistory = 'transient' | 'ignore';
export interface DialogTexts { title?: PropValue<string>; body?: PropValue<string> }
export interface SnackbarTexts { text?: PropValue<string> }
// recursive: refers to ButtonConfig (§F)
// A button's action closes the overlay: closeOverlay with its id, and the result. The component: composition, by kind
export interface OverlayConfig {         // what every overlay's config has
  id: string;
  kind: OverlayKind;
  blocking: boolean;
  history?: OverlayHistory;
}
export interface DialogConfig extends OverlayConfig {
  kind: 'dialog';
  texts: DialogTexts;
  confirm: ButtonConfig;
  cancel: ButtonConfig;
}
export interface MenuConfig extends OverlayConfig {
  kind: 'menu';
  item?: Bind | ItemData;                // what the menu is about: its items read it as '$item'
  items: (ButtonConfig | SharedButtonConfig)[];
}
export interface SnackbarConfig extends OverlayConfig {
  kind: 'snackbar';
  texts: SnackbarTexts;
  action?: ButtonConfig;
  timeoutMs?: number;
}
export type AnyOverlayConfig = DialogConfig | MenuConfig | SnackbarConfig;
// ── D6. Items — content. The engine reads only id and opens; other fields are for components ('$item.<field>').
// What an item opens: a page template (AppConfig.pages) or a page of a layer's fixed set. Where: decided by origin, never by item type.
export interface PageLink { kind: 'page'; template: PageTemplateId }
export interface LayerPageSpec { kind: 'layerPage'; page: PageId }
export type ItemLink = PageLink | LayerPageSpec;
// An item's words: written out, or worded by the app (its texts). A subtitle of several parts is joined with ' · '.
export type ItemText = string | TextRef;
export type ImageRef = string | string[];      // a picture, or several the cover is made of (four cells; fewer than four: the first)
export type ItemLayout =
  | 'row'                                // a shelf's entries in a row (default)
  | 'rows'                               // as list rows, a few to a column: songs
  | 'features'                           // as large cards, with what each is about
  | 'tiles';                             // small tiles in columns
export type BadgeTone = 'busy' | 'error' | 'absent';
export interface ItemBadge {
  tone: BadgeTone;
  icon: string;                          // a symbol's name
  label: TextRef;                        // what it says
  short?: TextRef;                       // the words where there is no room for label
}
export interface BadgeView {             // an ItemBadge with its words worded
  tone: BadgeTone;
  icon: string;
  label: string;
  short: string | null;
}
export interface ItemData {
  id: ItemId;
  title: ItemText;
  subtitle: ItemText[] | ItemText | null;
  image: ImageRef | null;
  shape: ItemShape;
  current: boolean;                      // marked as the one in use; an item whose track is the player's current one is marked too
  opens: ItemLink | null;                // null: not navigable
  entries?: ItemData[];                  // a shelf's
  layout?: ItemLayout;                   // a shelf's
  number?: number;                       // its place in a numbered list, shown where its art would be
  done?: boolean;                        // finished
  progress?: number;                     // how far it is begun, 0 to 1
  badge?: ItemBadge;                     // a pill that names its state
  dot?: TextRef;                         // something new in it, with the words for that
  past?: boolean;                        // already gone by: shown fainter
  movable?: boolean;                     // can be moved among the movable items of its group, where the list takes moves
  note?: boolean;                        // a line of words in the list, not a thing: nothing to open, press or pick
  dimmed?: boolean;                      // it cannot be used yet
  featured?: boolean;                    // shown large: the one to look at first
  description?: string;                  // what it is about
  reason?: ItemText;                     // why it is suggested
  at?: number;                           // ms into the player's track where it belongs: the last reached is current
  [field: string]: unknown;              // OPEN: the other fields are the backend's ('$item.<field>', '$opener.<field>')
}
export interface DeckTarget { deck: DeckId }
export interface LayerTarget { layer: LayerId }
export type Origin = DeckTarget | LayerTarget;
export type LinkTarget = 'activeDeck' | DeckTarget;

// ═════════════════════════════════════════════════════════════
// E. INTENTS & ACTIONS — the only way to change state
// ═════════════════════════════════════════════════════════════
/** One field of the state, by the thing it is on: 'backLayer.expanded', 'deck.stack', 'app.activeDeck'. */
type FieldsOf<Name extends string, State> = `${Name}.${keyof State & string}`;
export type StateField =
  | FieldsOf<'app', AppState> | FieldsOf<'deck', DeckState> | FieldsOf<'layer', LayerState>
  | FieldsOf<'page', PageState<unknown>> | FieldsOf<'backLayer', BackLayerState> | FieldsOf<'frontLayer', FrontLayerState>
  | FieldsOf<'appBarPage', Pick<AppBarPageState, 'scroll' | 'find'>> | FieldsOf<'pageSheet', PageSheetState>
  | FieldsOf<'navigation', NavigationState> | FieldsOf<'player', PlayerState> | 'app.marks';
/** What every intent has. Changes: the state fields it asks core to change (never: none). It is part of the definition, not of
 *  the message that is sent. What else follows from it is in the state policies. */
export interface AsksToChange<Changes extends StateField> {
  sentBy?: NodeKey;                      // the drawn thing it came from; absent when no component sent it (a shortcut, a URL)
}

export interface OpenIntent extends AsksToChange<'deck.stack'> { type: 'open'; item: ItemData; origin: Origin }   // origin: which stack the page goes on (not who sent it: sentBy)
export interface ToggleMarkIntent extends AsksToChange<'app.marks'> { type: 'toggleMark'; mark: string; id: ItemId }   // puts an item in a named set the person keeps (subscribed, saved), or takes it out
export interface OpenLayerPageIntent extends AsksToChange<'layer.stack'> { type: 'openLayerPage'; layer: LayerId; page: PageId }
export interface BackIntent extends AsksToChange<StateField> { type: 'back'; dismiss?: boolean }   // dismiss (Escape): what is open closes first; a touch device with nothing open does nothing
export interface UpIntent extends AsksToChange<'deck.stack' | 'layer.stack' | 'backLayer.openMore'> { type: 'up'; target?: Origin }
export interface SwitchDeckIntent extends AsksToChange<'app.activeDeck'> { type: 'switchDeck'; deck: DeckId; focus?: ParamName }   // focus: the control of this param on the deck's own page takes the keyboard
export interface ReselectDeckIntent extends AsksToChange<'deck.stack'> { type: 'reselectDeck'; deck: DeckId; focus?: ParamName }
export interface SetParamsIntent extends AsksToChange<'page.params' | 'page.pending'> { type: 'setParams'; values: Record<ParamName, ParamValue>; page?: PageId; apply?: true }   // an 'onApply' param's value goes to pending, unless apply (picking a suggestion)
export interface ToggleParamIntent extends AsksToChange<'page.params' | 'page.pending'> { type: 'toggleParam'; name: ParamName; option: string; page?: PageId }
export interface ResetParamsIntent extends AsksToChange<'page.params' | 'page.pending'> { type: 'resetParams'; names?: ParamName[]; page?: PageId }
export interface ApplyParamsIntent extends AsksToChange<'page.params' | 'page.pending'> { type: 'applyParams'; names?: ParamName[]; page?: PageId }       // pending → params (default: every pending one); the content refetches
export interface DiscardParamsIntent extends AsksToChange<'page.pending'> { type: 'discardParams'; names?: ParamName[]; page?: PageId }   // drop pending values (default: all)
// the text cursor came into the control of a param, or left it. Changes nothing itself: pages react to it (a flag param set to { use: 'editing' })
export interface EditParamIntent extends AsksToChange<'page.params'> { type: 'editParam'; name: ParamName; editing: boolean; page?: PageId }
export interface SetExpandedIntent extends AsksToChange<'backLayer.expanded' | 'pageSheet.expanded'> { type: 'setExpanded'; expanded: boolean }   // the focused app-bar page's sheet if it has one, else the back layer under the focus
export interface ToggleExpandedIntent extends AsksToChange<'backLayer.expanded' | 'pageSheet.expanded'> { type: 'toggleExpanded' }
export interface SetFollowIntent extends AsksToChange<'pageSheet.away'> { type: 'setFollow'; follow: boolean; page?: PageId }   // a sheet's list follows its current item again, or no more; page left out: the one it is on
export type ScrollSurface =
  | 'content'                            // the deck's top page: the front layer's content, or an app-bar page
  | 'panel';                             // the back layer's panel (BackLayerState.scroll)
export interface ScrollIntent extends AsksToChange<'frontLayer.scroll' | 'appBarPage.scroll' | 'backLayer.scroll'> { type: 'scroll'; top: number; surface?: ScrollSurface }   // top: the collapse-first offset; surface default 'content'
export interface ToggleNavigationIntent extends AsksToChange<'navigation.expanded'> { type: 'toggleNavigation' }   // the rail's labels, shown or not
export interface OpenLayerIntent extends AsksToChange<'layer.open'> { type: 'openLayer'; layer: LayerId }   // closing it returns focus to sentBy
export interface CloseLayerIntent extends AsksToChange<'layer.open'> { type: 'closeLayer'; layer: LayerId }
export interface FocusIntent extends AsksToChange<'app.focus'> { type: 'focus'; target: DeckId | LayerId }
export interface SetDeviceIntent extends AsksToChange<'app.device'> { type: 'setDevice'; device: Device }
export interface SetPrefsIntent extends AsksToChange<'app.prefs'> { type: 'setPrefs'; prefs: Partial<Prefs> }
export interface OpenOverlayIntent extends AsksToChange<'app.overlays'> { type: 'openOverlay'; overlay: AnyOverlayConfig }   // sentBy: what it opens from, and where focus returns
export interface CloseOverlayIntent extends AsksToChange<'app.overlays'> { type: 'closeOverlay'; id?: string; result?: unknown }
export interface RetryIntent extends AsksToChange<never> { type: 'retry'; dataSource?: SourceRef; page?: PageId }   // loads again the content with that source on the page (default: the current page's own content)
export interface SessionIntent extends AsksToChange<'app.session'> { type: 'session'; event: SessionEvent }
export interface NavigateUrlIntent extends AsksToChange<StateField> { type: 'navigateUrl'; url: string }
export interface RestoreIntent extends AsksToChange<StateField> { type: 'restore'; snapshot: Snapshot }
export interface LaunchedIntent extends AsksToChange<'app.launch'> { type: 'launched' }
export interface OpenFindIntent extends AsksToChange<'frontLayer.find' | 'appBarPage.find'> { type: 'openFind' }                     // the current page's find: opened = true, closed = false
export interface CloseFindIntent extends AsksToChange<'frontLayer.find' | 'appBarPage.find' | 'page.params'> { type: 'closeFind' }                   // its text = '', opened = false, closed = true
export interface OpenMoreIntent extends AsksToChange<'backLayer.openMore'> { type: 'openMore'; name: ParamName; page?: PageId }   // opens the More of the control bound to name (BackLayerState.openMore); also expands the back layer
export interface CloseMoreIntent extends AsksToChange<'backLayer.openMore'> { type: 'closeMore'; page?: PageId }   // closes the newest open More
export type Intent =
  | OpenIntent | OpenLayerPageIntent | BackIntent | UpIntent | SwitchDeckIntent | ReselectDeckIntent
  | SetParamsIntent | ToggleParamIntent | ResetParamsIntent | ApplyParamsIntent | DiscardParamsIntent | EditParamIntent | SetExpandedIntent | ToggleExpandedIntent | ScrollIntent
  | ToggleNavigationIntent | OpenLayerIntent | CloseLayerIntent | FocusIntent | SetDeviceIntent | SetPrefsIntent
  | OpenOverlayIntent | RetryIntent | CloseOverlayIntent | SessionIntent | NavigateUrlIntent | RestoreIntent | LaunchedIntent
  | OpenFindIntent | CloseFindIntent | OpenMoreIntent | CloseMoreIntent | ToggleMarkIntent | SetFollowIntent;
export type IntentType = Intent['type'];
export declare const INTENT_TYPES: readonly IntentType[];

// an intent as the config writes it: any of its values may be a bind, read when it is sent ({ type: 'playIndex', index: { bind: '$item.index' } }),
// and so may each entry of a list or of `values`. What an overlay holds has types of its own
export type Written<I> = I extends { origin: Origin } ? WrittenFields<Omit<I, 'origin'>> & { origin?: Origin } : I extends unknown ? WrittenFields<I> : never;   // origin left out: where the button is
export type WrittenFields<I> = { [K in keyof I]: K extends 'type' | 'overlay' | 'sentBy' ? I[K] : WrittenValue<I[K]> };
export type WrittenValue<T> = T | Bind | (T extends readonly (infer U)[] ? (U | Bind)[] : T extends Record<string, ParamValue> ? Record<string, ParamValue | Bind> : never);
export interface NavAction { nav: Written<Intent> }
export interface PlayerAction { player: Written<PlayerIntent> }
export interface ShellAction {
  shell: ShellActionId;
  done?: Actions;                        // run when the shell has done it
  failed?: Actions;                      // run when it could not (copyLink: the browser refuses the clipboard)
}
export interface DataAction {
  data: string;                          // what the data source is asked to do (DataSource.send)
  params?: Record<string, PropValue>;
  done?: Actions;                        // run when it has been done; shown lists are read again
  failed?: Actions;                      // run when it could not be
}
// a short message at the bottom, in place of the one there. button: what it offers; pressing it closes the message too. Left out:
// app-config.json buttons.dismiss. It stays for messages.ms, with a button of its own for messages.withButtonMs
export interface MessageAction { message: PropValue<string>; button?: ButtonConfig }
export type Action = NavAction | PlayerAction | ShellAction | DataAction | MessageAction | null;   // null = not implemented
export type Actions = Action | Action[];  // a list runs in order (e.g. play, then open Now playing); available iff every member is

// ═════════════════════════════════════════════════════════════
// F. CONFIG OBJECTS — what exists, as plain data. Never which component draws it, where it sits, or how big it is
// (composition, §Q, and design, §N, say that). No slots, no sides, no look values.
// ═════════════════════════════════════════════════════════════
// an action that depends on what is so now: a button that opens the menu, or closes the page's back layer while that is revealed
export interface IfActions { if: Condition; then: Actions; else: Actions }
export type ItemName = string;           // names an item within its list; composition may single it out
export type ItemKind = 'button' | 'logo' | 'text' | 'switch' | 'find' | 'detail' | 'seek';

// ── Items: what a header, body or row holds. Which side or row an item sits in is composition's choice.
export interface ButtonConfig {
  kind: 'button'; name: ItemName; label: PropValue<string>; action: Actions | IfActions; when?: Condition;
  checked?: PropValue<boolean>;                   // a toggle's on / off (shuffle, repeat)
  id?: string;                                   // tells apart buttons of one name in one list (presets)
  text?: PropValue<string>;                      // words it shows that are not its label (the speed, the time left)
  state?: PropValue<string>;                     // a name for what the button shows now ('pause' | 'playNow', 'repeat' | 'repeatOne'); composition picks tokens by it
  announce?: PropValue<string>;                  // what a screen reader is told once it has done its work; buttons.move: where the row is now ('$place' { position, count })
}
// The shared buttons, each written once. A config object that has one may say its own in the field of that slot's name;
// left out, core puts the one from here there when it takes the config (createModel), so the slot always has a button.
// In their binds, '$here' is where the button sits (page · dataSource · param · params · placeholder).
export interface AppButtons {
  retry: ButtonConfig;                   // a content's empty, failed or offline state, where loading again is offered
  more: ButtonConfig;                    // the menu of one thing: a list's row ('$item' its item), a page's header ('$item' what opened it)
  move: ButtonConfig;                    // the handle of a list's movable row ('$item' its item); its action is the list's onMove
  disclosure: ButtonConfig;              // every front header's
  find: FindConfig;                      // a header's local search over the page's content
  openFind: ButtonConfig;                // a local search, closed
  closeFind: ButtonConfig;               // and its field
  openMore: ButtonConfig;                // a param control with a More (the param: $here.param)
  closeMore: ButtonConfig;               // the open More
  applyParams: ButtonConfig;             // a param-control row holding a pending value (the params: $here.params)
  discardParams: ButtonConfig;           // and its cancel
  dismiss: ButtonConfig;                 // a message that offers nothing else
  back: ButtonConfig;                    // a page's, back to the one before
  close: ButtonConfig;                   // the same as an ✕
  menu: ButtonConfig;                    // opens the menu, on a compact screen
  account: ButtonConfig;                 // opens the account; closes the back layer while that is revealed
  playPause: ButtonConfig;
  next: ButtonConfig;
  forward: ButtonConfig;                 // some seconds on, in something spoken
  playNow: ButtonConfig;                 // an opened page's: what opened it. Where it shows, the page says (when)
  playNext: ButtonConfig;
  playLast: ButtonConfig;
  request: ButtonConfig;                 // asks for something that isn't there yet
  sleepTimes: ButtonConfig[];            // the sleep timer's choices
}
export interface LogoConfig { kind: 'logo'; name: ItemName; label: PropValue<string>; action?: Actions; when?: Condition }   // the brand; reacts to the player; an action makes it pressable (where composition maps its press)
export interface TextConfig { kind: 'text'; name: ItemName; text: PropValue<string>; when?: Condition }
export interface SwitchConfig { kind: 'switch'; name: ItemName; param: ParamName; label: PropValue<string>; when?: Condition }   // steps a choice param to its next option
export interface FindConfig { kind: 'find'; name: ItemName; param: ParamName; placeholder: PropValue<string>; when?: Condition;   // a local search over the content; open / closed is engine state (FindState)
  openFind?: ButtonConfig;                        // left out = app-config.json buttons.openFind
  closeFind?: ButtonConfig;                       // left out = app-config.json buttons.closeFind
}
export interface DetailConfig {          // one item shown large: the opened item, the current track, the account, its facts
  title: PropValue<string>;              // empty: no title line
  subtitle?: PropValue<string>;
  image?: PropValue<ImageRef>;
  meta?: PropValue<string>;              // a line of facts
  progress?: PropValue<number>;          // how far it is begun, 0 to 1
  badge?: PropValue<string>;             // a bind to an ItemBadge: the pill that names its state
  heading?: PropValue<string>;           // a line over the title: what kind of card this is
  link?: ButtonConfig;                   // a link under its title (its author, its show)
}
export interface DetailItemConfig { kind: 'detail'; name: ItemName; detail: DetailConfig; when?: Condition }
export interface SeekConfig { kind: 'seek'; name: ItemName; label: PropValue<string>; when?: Condition }   // the player's position
// app-config.json's buttons one of that name, here (a list there: all of it). What is said here too replaces its own
export interface SharedButtonConfig { kind: 'shared'; name: keyof AppButtons; placeholder?: PropValue<string>; label?: PropValue<string>; text?: PropValue<string>; checked?: PropValue<boolean>; when?: Condition }
export interface ParamItemConfig { kind: 'paramControl'; name: ItemName; bind: ParamName; when?: Condition }   // a control for a page param in the header itself (Search's field)
export type HeaderItemConfig = ButtonConfig | LogoConfig | TextConfig | SwitchConfig | FindConfig | ParamItemConfig | SharedButtonConfig;
export type BodyItemConfig = ButtonConfig | TextConfig | DetailItemConfig | SeekConfig | SharedButtonConfig;
// Items whose `when` does not hold are still drawn, hidden (contract nodes carry shown: false), so they can fade in and out.

// ── Headers: the back layer's, an app-bar page's and the peek's. Their title is the page's title (none on the peek).
export interface HeaderConfig { items: HeaderItemConfig[]; detail?: DetailConfig }

// ── Param controls: one control for one page param (a tab bar, a chip row, a dropdown, a search field, a range, a suggestion
//   list). What draws it is composition's choice, by the param's spec. Its words (label, placeholder) are the param's.
//   A control with `more` offers "More": opening it turns the back layer's panel into the More's controls (BackLayerState.openMore).
//   How many options a control shows before "More" is design's choice; their order is config's.
// recursive: refers to ParamControlMoreConfig (defined below)
export interface ParamControlShared {
  options?: Source<ParamOption[]>;       // the choices this control shows; default: the param's own (search suggestions, a popular subset)
  when?: Condition;                      // shown only while this holds
  more?: ParamControlMoreConfig;         // offers "More"; at most one control per page param has one
  openMore?: ButtonConfig;               // the button that offers it; left out = app-config.json buttons.openMore
  action?: Action;                       // what else choosing a value does ('$value': the chosen one)
}
export interface ParamBindConfig extends ParamControlShared {
  bind: ParamName;                       // the page param it shows and changes
  pref?: never;
}
export interface ParamPrefConfig extends ParamControlShared {
  pref: PrefName;                        // the preference it shows and changes (AppConfig.prefs)
  bind?: never;
}
export type ParamControlConfig = ParamBindConfig | ParamPrefConfig;
export interface ParamControlRowConfig {
  controls: ParamControlConfig[];        // one or more on this line, in order
  when?: Condition;                      // the whole line shows only while this holds
  apply?: ButtonConfig;                  // while a value waits; left out = app-config.json buttons.applyParams
  cancel?: ButtonConfig;                 // while a value waits; left out = app-config.json buttons.discardParams
}
export interface ParamControlMoreConfig {
  rows?: ParamControlRowConfig[];       // what the More shows; default: one row, a control for the same param with all its options
  close?: ButtonConfig;                 // left out = app-config.json buttons.closeMore
}

// ── Content. A shelf is an item holding entries (Browse's "Artists to know"). Data decides which shelves and entries exist;
//   activating a shelf or an entry opens it (ItemData.opens; a shelf opens the template shelfPage).
export type PresentationKey = string;
export interface ContentParam { name: string; value: PropValue }
export type GroupKey = 'initial' | 'value' | 'decade';
export interface GroupConfig {           // first matching wins
  by: StatePath;
  key: GroupKey;
  when?: Condition;
  index?: boolean;                       // a fast-scroll index over the keys
  action?: ButtonConfig;                 // a button in each group's header, where its when holds for '$item', the group's first item
}
export interface PresentationConfig {    // how a content's items are given · the layout: composition
  key: PresentationKey;
  when?: Condition;                      // it is used whatever the view param says, while this holds
  groups?: GroupConfig[];
  itemAction?: Actions;                  // what activating an item that does not open does (a track plays)
  onMove?: Actions;                      // its movable rows can be moved, and this is what a move does: '$item' the row, '$move' { id, from, to, over } its places in the list and the item whose place it takes
  follow?: ButtonConfig;                 // in a page's sheet: the list keeps its current item in view; scrolled by hand, this button takes it back
}
export interface ContentConfig {
  dataSource: SourceRef;
  params?: ContentParam[];               // extra dataSource params ({ name: 'id', value: { bind: '$opener.id' } })
  view?: ParamName;                      // the param that picks the presentation
  presentations: PresentationConfig[];
  empty?: TextRef;                       // what it says when it has nothing to show; default: design's words
  emptyAction?: ButtonConfig;            // what it offers to do then
  retry?: ButtonConfig;                  // where loading again is offered; left out = app-config.json buttons.retry
  more?: ButtonConfig;                   // each row's menu; left out = app-config.json buttons.more
  move?: ButtonConfig;                   // a movable row's handle; its action is the presentation's onMove; left out = app-config.json buttons.move
  rowActions?: (ButtonConfig | SharedButtonConfig)[];           // buttons a row may carry beside its menu, each where its when holds for '$item'
}

// ═════════════════════════════════════════════════════════════
// G. PAGES, DECKS, LAYERS
// ═════════════════════════════════════════════════════════════
/** Something that happens to a page, a deck or a layer. Written like an intent: a type, and details that narrow it. */
export interface LifecycleEvent {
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
/** An intent a reaction can wait for: its type, and any of its fields to narrow it ({ type: 'scroll', surface: 'panel' }). */
export type IntentMatch = { [T in Intent['type']]: { type: T } & Partial<Omit<Extract<Intent, { type: T }>, 'type' | 'sentBy'>> }[Intent['type']];
export interface FromIntent { use: string }              // the value of that field of the intent
/** When `on` happens, the field becomes `set`: a value, its default, the opposite (booleans), or a field of the intent.
 *  side (in a layer's `open` policy): only while the layer has that side mode. */
export interface Reaction<T> { on: LifecycleEvent | IntentMatch; set: T | 'default' | 'toggle' | FromIntent; side?: SideMode }
/** How one state field behaves. Written in app/app-config.json. scope: one value per value of that path ('params.tab'). */
export interface StatePolicy<T> {
  default: T;
  reactions?: Reaction<T>[];             // left out: nothing changes it but its own intents
  scope?: StatePath | null;
}
export type ParamStatePolicies = Record<ParamName, StatePolicy<ParamValue>>;   // OPEN: still a Record
// ── Find (local search): the engine owns whether it is open, on the page part that scrolls (front layer, app-bar page).
//   open = (content scrolled and not closed) or opened or its text is not empty
export interface FindState { opened: boolean; closed: boolean }          // opened: the find button was pressed · closed: ✕ was pressed
export interface FindStatePolicy { opened: StatePolicy<boolean>; closed: StatePolicy<boolean> }   // mirrors FindState (e.g. both go back to their default on scrollTop)
export interface BackLayerStatePolicy {   // mirrors BackLayerState
  expanded: StatePolicy<boolean>;        // tapping it toggles it only when a reaction to toggleExpanded says so
  headerHidden: StatePolicy<boolean>;    // hides on scroll only when reactions to scrollDown / scrollUp say so
  openMore: StatePolicy<ParamName[]>;
  scroll: StatePolicy<number>;
}
export interface FrontLayerStatePolicy { scroll: StatePolicy<number>; find?: FindStatePolicy }   // find: required when the front header holds a find item
export interface PageStatePolicy { params?: ParamStatePolicies }   // what every page's state policy may hold
export interface BackdropPageStatePolicy extends PageStatePolicy { params: ParamStatePolicies; back: BackLayerStatePolicy; front: FrontLayerStatePolicy }
// The policies most pages share, each written once (app-config.json statePolicies). A page writes only what is its own; core puts
// the rest there when the app is loaded (core/config.js), so the state's contracts always have all of it.
export interface SharedStatePolicies {
  back: BackLayerStatePolicy;            // a back layer's
  front: FrontLayerStatePolicy;          // a front layer's
  appBar: AppBarPageStatePolicy;         // an app-bar page's
  find: FindStatePolicy;                 // a page's whose header has a find
}
export interface BackdropPageOwnPolicy extends PageStatePolicy { back?: Partial<BackLayerStatePolicy>; front?: Partial<FrontLayerStatePolicy> }
export type AppBarPageOwnPolicy = Partial<AppBarPageStatePolicy>;
export interface PlayerPageOwnPolicy extends PageStatePolicy, Partial<AppBarPageStatePolicy> { sheet: PageSheetStatePolicy }
export interface PageSheetStatePolicy { expanded: StatePolicy<boolean> }
export interface AppBarPageStatePolicy extends PageStatePolicy { scroll: StatePolicy<number>; find?: FindStatePolicy }
export interface PlayerPageStatePolicy extends AppBarPageStatePolicy { sheet: PageSheetStatePolicy }   // sheet mirrors PageSheetState

// ── Backdrop page. The back layer has named regions with fixed meanings:
//   header, actions and controls show concealed and revealed; panel shows only revealed, and scrolls when it doesn't fit.
export interface BackLayerConfig {
  header: HeaderConfig;
  actions?: (ButtonConfig | SharedButtonConfig)[];
  controls?: ParamControlRowConfig[];    // param-control rows shown concealed and revealed, top to bottom
  panel?: ParamControlRowConfig[];       // param-control rows shown only revealed, top to bottom; they scroll when taller than the room
  panelActions?: ButtonConfig[];         // buttons under the panel's rows
}
export interface FrontHeaderConfig {
  title: PropValue<string>;
  items: HeaderItemConfig[];
  disclosure?: ButtonConfig;             // left out = app-config.json buttons.disclosure
}
export type FrontCollapse = 'partial' | 'full';
export interface FrontLayerConfig { header: FrontHeaderConfig; collapse: PropValue<FrontCollapse>; content: ContentConfig }
export interface PageConfig {         // what every page's config has
  id: PageId;
  kind: 'backdrop' | 'appBar';
  title: Title;
  params?: Params;
  statePolicy?: PageStatePolicy;         // only what is its own: the rest is app-config.json's statePolicies
}
export interface BackdropPageConfig extends PageConfig {
  kind: 'backdrop';
  params: Params;
  back: BackLayerConfig;
  front: FrontLayerConfig;
  statePolicy?: BackdropPageOwnPolicy;   // engine only: no contract reads it
}
// ── App-bar page: a header over content or a body. A player page is one with an inner sheet too (Now playing: Up next / Lyrics / Related)
export interface PageSheetConfig { paramControl?: ParamControlConfig; content: ContentConfig }   // paramControl: the tabs in its header
export interface AppBarPageConfig extends PageConfig {
  kind: 'appBar';
  header: HeaderConfig;
  content?: ContentConfig;               // scrolling content (neither this nor a body: the page is its header)
  body?: BodyItemConfig[];               // items: alone a fixed body, on a deck page with content they scroll above it
  controls?: ParamControlRowConfig[];    // param-control rows under the header, scrolling (a settings page)
  statePolicy?: AppBarPageOwnPolicy;
}
export interface PlayerPageConfig extends AppBarPageConfig {   // kind 'appBar' too: the engine treats it as an app-bar page; its sheet tells it apart
  sheet: PageSheetConfig;
  statePolicy: PlayerPageOwnPolicy;
}
export type AnyPageConfig = BackdropPageConfig | AppBarPageConfig | PlayerPageConfig;

/** A stack goes back to its default, its base page, when a reaction hears its event or intent. */
export interface StackReaction { on: LifecycleEvent | IntentMatch; set: 'default' }
export interface StackPolicy { reactions: StackReaction[] }
export interface DeckStatePolicy { stack: StackPolicy }   // left out: its stack stays as it is
export interface DeckConfig { id: DeckId; label: PropValue<string>; page: BackdropPageConfig; linkTarget?: LinkTarget; statePolicy?: DeckStatePolicy }   // its icon: composition (a token per deck)
export type HistoryMode = 'record' | 'ignore';
export interface HistoryByLayout { compact: HistoryMode; wide: HistoryMode }
export interface PeekConfig { header: HeaderConfig }
export interface BottomSheetForm { hidesNavWhenOpen: boolean }
export interface LayerPages {
  base: PageId;                          // the id of the page a stack starts at
  set: AnyPageConfig[];                  // a page is found by its id
}
export interface LayerStatePolicy { stack?: StackPolicy; open: StatePolicy<boolean> }   // open: starts at its default
export interface LayerConfig {           // what every kind of layer has
  id: LayerId;
  name: string;
  pages: LayerPages;
  linkTarget?: LinkTarget;
  history: HistoryMode | HistoryByLayout;
  statePolicy: LayerStatePolicy;
}
export interface SheetLayerConfig extends LayerConfig {
  kind: 'sheet';
  peek: PeekConfig;                      // what it shows while closed; on a wide screen it floats as a card
  compact: BottomSheetForm;
}
export interface FullscreenLayerConfig extends LayerConfig { kind: 'fullscreen' }
export interface DrawerLayerConfig extends LayerConfig { kind: 'drawer' }   // modal: covers the navigation, keeps the focus; back closes it. Its edge and width: design
export type AnyLayerConfig = SheetLayerConfig | DrawerLayerConfig | FullscreenLayerConfig;

// ═════════════════════════════════════════════════════════════
// H. APP CONFIG (fixed per app version; plain JSON, no functions)
// ═════════════════════════════════════════════════════════════
export interface NavigationConfig {
  items: ButtonConfig[];                 // buttons beside the decks (the rail's own toggle, Settings, Account)
  statePolicy: NavigationStatePolicy;
}
export interface NavigationState {
  expanded: boolean;                     // the rail shows its labels
  labelsHidden: boolean;                 // the bar shows its icons only
}
export interface NavigationStatePolicy {   // each stays through every change of deck or page no reaction names
  expanded: StatePolicy<boolean>;
  labelsHidden: StatePolicy<boolean>;    // hides on scroll only when reactions to scrollDown / scrollUp say so
}
export interface Shortcut { keys: string; intent: Intent; when?: 'pointer' | 'always' }
export interface SplashConfig { minMs?: number }                        // the splash: composition
export interface Gate { id: GateId; when: SessionPredicate; page: AnyPageConfig }
export type SessionInitial = Partial<SessionState>;
export interface SessionConfig { initial?: SessionInitial; gates: Gate[] }
// ── Route (§11): a URL names one destination — a gate, else an open recorded layer, else the active deck's stack
export interface RouteTable {
  base: string;
  deck: Record<DeckId, string>;
  layer?: Partial<Record<LayerId, string>>;   // a layer without one has no address
  gate?: Record<GateId, string>;
  params?: 'none' | 'top';
}
//   /<deck>/<page>…?<name>=<value>&… · /<layer>/<page>… · /<gate>. Segments: slugs of item ids (lowercase; runs of anything
//   but letters, digits and '.' → '-'). Values: choice(s) → option slugs · text lowercased, '+' for spaces · flag 1|0 ·
//   range 'from..to'. Only values off the state policy default. Invariant: navigateUrl(url(state)) reproduces the destination.
// ── Data (§16): what the app gets from its backend, both sides written in app/app-config.json
//   A data type names a kind of thing and its fields; the API knows none of them by name. A data handshake connects one source
//   of the backend to one data type. A dataSource anywhere in the config is the name of a handshake.
export type DataTypeName = string;       // 'song', 'person', 'option'
export type DataFieldName = string;      // 'title', 'image'
export type DataFieldKind = 'text' | 'number' | 'flag' | 'image' | 'link' | 'track' | 'tracks' | 'items';   // link: what it opens (ItemLink) · items: a shelf's entries
export interface DataFieldConfig { kind: DataFieldKind; optional?: true }
export type DataTypeConfig = Record<DataFieldName, DataFieldKind | DataFieldConfig>;
export interface DataHandshakeConfig {
  path: string | string[];                         // where the backend has it: '/api/items/{ref}'; more than one: the answer is put together from them
  asks?: Record<string, 'string' | 'number'>;      // what it takes
  gives: DataTypeName | DataTypeName[];            // a list of these comes back
  fields?: Record<DataFieldName, string>;          // our name → the backend's, where they differ
}
export interface MessageTimes { ms: number; withButtonMs: number }   // how long a message stays (MessageAction)
export interface AppConfig {
  contractVersion: SemVer;
  decks: DeckConfig[];
  layers: AnyLayerConfig[];
  startDeck: DeckId;
  breakpoints: Breakpoints;
  routes?: RouteTable;
  persist?: PersistPolicy;
  session?: SessionConfig;
  shortcuts?: Shortcut[];
  launch?: SplashConfig;
  locales: LocaleConfig;
  prefs: PrefSpecs;
  texts: Record<LocaleId, Record<TextId, string>>;   // OPEN: still Records
  dataTypes: Record<DataTypeName, DataTypeConfig>;
  dataHandshakes: Record<SourceRef, DataHandshakeConfig>;
  navigation: NavigationConfig;
  buttons: AppButtons;
  statePolicies: SharedStatePolicies;
  messages: MessageTimes;
  pages?: Record<PageTemplateId, AnyPageConfig>;   // OPEN: still a Record · the opened page's id = parent id + '/' + item id
}

// ═════════════════════════════════════════════════════════════
// I. STATE (runtime, user-driven)
// ═════════════════════════════════════════════════════════════
export type Scoped<T> = T | Record<string, T>;   // a field with a state policy scope is stored per scope key
export interface BackLayerState {
  expanded: boolean;
  headerHidden: boolean;
  openMore: ParamName[];                 // whose More is open, newest last (the panel shows the newest)
  scroll: number;                       // the panel's collapse-first scroll (0 … the header's distance collapses it, then the panel scrolls)
}
export interface FrontLayerState { scroll: Scoped<number>; find?: FindState }   // collapse-first scroll offset (15.0): see PageScroll below
export interface PageSheetState { expanded: boolean; away?: boolean }   // away: scrolled by hand off the item its list follows
export interface PageState<C> {     // what every page's state holds
  config: C;
  opener?: ItemData;                     // an opened page: the item that opened it ($opener)
  template?: PageTemplateId;             // an opened page: its template (composition's page exceptions name it)
  params: Record<ParamName, Scoped<ParamValue>>;   // applied values: what the content fetches with
  pending?: Record<ParamName, ParamValue>;         // set but not applied ('onApply' params); the path 'pending.<name>' reads it, else the applied value
}
export interface BackdropPageState extends PageState<BackdropPageConfig> { back: BackLayerState; front: FrontLayerState }
export interface AppBarPageState extends PageState<AppBarPageConfig> {
  scroll: Scoped<number>;                // collapse-first scroll offset (15.0): see PageScroll below
  find?: FindState;
}
export interface PlayerPageState extends AppBarPageState { config: PlayerPageConfig; sheet: PageSheetState }
export type AnyPageState = BackdropPageState | AppBarPageState | PlayerPageState;
export interface StackEntry { page: AnyPageState; openedFrom: ItemId | null }   // openedFrom: the item the page was opened from (not who sent the intent)
export interface DeckState { stack: StackEntry[] }
export interface LayerState { open: boolean; stack: StackEntry[] }
export interface OverlayEntry { spec: AnyOverlayConfig; sentBy: NodeKey | null }   // the opening intent's sentBy; null: no component sent it
export interface NavSurface { kind: 'nav' }
export interface DeckSurface { kind: 'backLayer' | 'frontLayer' | 'appBarPage'; deck: DeckId }
export interface LayerSurface { kind: 'layer'; layer: LayerId }
export interface OverlaySurface { kind: 'overlay'; id: string }
export type Surface = NavSurface | DeckSurface | LayerSurface | OverlaySurface;
export interface Covered { page: boolean; sheet: boolean; layers: boolean }   // what takes no input: the decks' page and navigation · the sheet layer · the other layers
export interface FocusReturn { opened: Surface; surface: Surface; element: NodeKey | null }   // element: the drawn thing that sent the open
export interface NavRecord {
  kind: 'push' | 'deckSwitch' | 'layerOpen' | 'layerPush' | 'expand' | 'overlay' | 'param';
  deck?: DeckId;
  prevDeck?: DeckId;
  from?: DeckId;
  to?: DeckId;
  layer?: LayerId;
  id?: string;
  param?: ParamName;
  page?: PageId;
}
export interface AppState {
  launch: 'starting' | 'ready';
  device: Device;
  prefs: Prefs;
  session: SessionState;
  overlays: OverlayEntry[];
  focusReturns: FocusReturn[];
  activeDeck: DeckId;
  focus: DeckId | LayerId;
  decks: Record<DeckId, DeckState>;
  layers: Record<LayerId, LayerState>;
  history: NavRecord[];                  // pointer only; touch derives it
  marks: Marks;
  navigation: NavigationState;
}
// Single window on every platform (§19). No WindowId in the contract.

// ═════════════════════════════════════════════════════════════
// J. EVENTS (emitted by the model; motion / data react)
// ═════════════════════════════════════════════════════════════
/** The state changed: which field, from what to what, and the intent that did it. Nobody writes these one by one. */
export interface StateChange {
  changed: StateField;
  id: string | null;                     // whose: the deck's, layer's, page's or overlay's id; null: the app's or the player's
  from: unknown;                         // before and after · a stack's or a queue's: how many it holds
  to: unknown;
  by: Intent | PlayerIntent;             // by.sentBy: the drawn thing it started from
  details?: ChangeDetails;               // what a motion wants to know and from / to don't say
}
export type QueuePosition = 'now' | 'next' | 'last';
export interface ChangeDetails {
  name?: ParamName;                      // page.params, backLayer.openMore: which param
  motion?: ParamMotion;                  // page.params: the param's motion
  direction?: -1 | 0 | 1;                // page.params: along an axis param's options
  reveals?: true;                        // page.params: the same change reveals the back layer
  page?: AnyPageConfig['kind'];             // a stack: the kind of page that came or went · app.activeDeck: 'appBar' when such a page is left
  openedFrom?: ItemId | null;            // with page: the item it was opened from
  position?: QueuePosition;              // player.queue: where the tracks went
}
/** What core asks the platform to do. Not a change of state, so no motion follows from it. */
export interface UrlCommand { command: 'url'; url: string; replace: boolean }
export interface LoadAgainCommand { command: 'loadAgain'; dataSource: SourceRef; params: Record<string, unknown> }
export interface FocusCommand { command: 'focus'; surface: Surface; element: NodeKey | null }
export interface ExitCommand { command: 'exit' }
/** Close that overlay after ms (closeOverlay { id }). A newer command for the same id takes the place of the earlier one. */
export interface CloseAfterCommand { command: 'closeAfter'; id: string; ms: number }
export type PlatformCommand = UrlCommand | LoadAgainCommand | FocusCommand | ExitCommand | CloseAfterCommand;
export type ModelEvent = StateChange | PlatformCommand;

// ═════════════════════════════════════════════════════════════
// K. DATA (fetched; keyed by dataSource + params) + CONTENT STATES (§17)
// ═════════════════════════════════════════════════════════════
export type Status = 'loading' | 'ready' | 'error';
export interface DataError { message: string; retryable: boolean }
export interface ContentData { status: Status; items: ItemData[]; total?: number; stale?: boolean; error?: DataError }
export interface DataSource {
  get(dataSource: SourceRef, params?: Record<string, unknown>): ContentData;
  offline?: boolean;                     // no network: what is saved is all there is
  item?(id: ItemId): ItemData | undefined;   // an item as it is now; what a page was opened from is read again through it
  send?(name: string, params?: Record<string, unknown>): Promise<void>;   // carry out a DataAction
}
export type ContentViewState = 'loading' | 'ready' | 'empty' | 'error' | 'offline' | 'offlineStale';
export interface ContentView { state: ContentViewState; showItems: boolean; placeholders: number; banner: boolean; retry: boolean }   // which components: composition
// Rules: loading never shows items; empty never shows placeholders; retryable errors offer retry;
// offline with cached items shows them with a stale banner; offline with nothing saved = 'offline' (no retry).
// A loading content node holds `placeholders` item nodes with `placeholder` set; they open nothing.

// ═════════════════════════════════════════════════════════════
// L. QUERIES (derived — never stored)
// ═════════════════════════════════════════════════════════════
export type BackAction = 'closeOverlay' | 'closeDrawer' | 'closeMore' | 'closeFind' | 'collapse' | 'collapseSheet' | 'resetParam' | 'pop' | 'popLayer' | 'closeLayer' | 'startDeck' | 'undoRecord' | 'exit';
export type SideMode = 'beside' | 'modal' | 'auto';
export type FrontPosition = 'expanded' | 'partial' | 'full';
export interface ItemGroup { key: string; items: ItemData[] }
export interface GroupCount { key: string; count: number; action?: boolean }                        // a group as its content node gives it: its items are the node's
export interface ContentNotice { state: ContentViewState; retry: boolean; action?: ButtonConfig }   // a content's state or banner · retry: loading again is offered · action: what an empty list offers
export type Scope = Record<string, unknown>;   // OPEN: '$item', '$group' … for values resolved in a list
export interface Queries {
  layoutClass(state: AppState, config: AppConfig): LayoutClass;
  sideMode(state: AppState, config: AppConfig, layer: LayerId): SideMode | null;
  currentPage(state: AppState): AnyPageState;
  underPage(state: AppState): BackdropPageState;
  contentParams(page: AnyPageState, content?: ContentConfig): Record<string, unknown>;   // content: a page sheet's; default the page's own
  paramOptions(state: AppState, config: AppConfig, page: AnyPageState, name: ParamName): ParamOption[];
  paramTarget(state: AppState, intent: Intent): AnyPageState | null;
  visibleItems(page: AnyPageState, data: ContentData): ItemData[];
  presentation(page: AnyPageState, content?: ContentConfig): PresentationConfig;
  groups(state: AppState, config: AppConfig, page: AnyPageState, items: ItemData[], content?: ContentConfig): ItemGroup[];   // the first matching GroupConfig; one group '' without one. A partition: order kept
  navVisible(state: AppState, config: AppConfig): boolean;
  historyMode(state: AppState, config: AppConfig, layer: LayerConfig): HistoryMode;
  backAction(state: AppState, config: AppConfig): BackAction;
  historyEntries(state: AppState, config: AppConfig): NavRecord[];
  url(state: AppState, config: AppConfig): string;
  gate(state: AppState, config: AppConfig): GateId | null;
  snapshot(state: AppState, config: AppConfig): Snapshot;
  intentForShortcut(state: AppState, config: AppConfig, keys: string): Intent | null;
  contentView(page: AnyPageState, data: ContentData, config: AppConfig, offline: boolean): ContentView;
  focusOrder(state: AppState, config: AppConfig): Surface[];
  covered(state: AppState, config: AppConfig): Covered;
  supports(state: AppState, config: AppConfig, intent: Intent): boolean;
  derived(state: AppState, config: AppConfig, id: DerivedId, page: AnyPageState | null, of?: StatePath): unknown;
  condition(state: AppState, config: AppConfig, cond: Condition, page: AnyPageState | null, scope?: Scope): boolean;
  value(state: AppState, config: AppConfig, v: PropValue, page: AnyPageState | null, scope?: Scope): unknown;   // 18.0: a config value → plain (contracts)
  resolved(x: unknown, page: AnyPageState | null, scope?: Scope): unknown;   // 18.0: binds inside an action resolved
  playerView(): PlayerState | undefined;                                  // 18.0: with current
  text(state: AppState, config: AppConfig, ref: TextRef | TextId): string;
  dir(state: AppState, config: AppConfig): Direction;
}

// ═════════════════════════════════════════════════════════════
// M. LAYOUT (§14) — pure "what to draw and how it moves" (no pixels, no timers)
// ═════════════════════════════════════════════════════════════
export interface LayoutEnv { layout: LayoutClass; touch: boolean; sheet: 'none' | 'beside' | 'over'; dir: Direction }
export interface Geometry { width: number; height: number; railWidth: number; navHeight: number; peekHeight: number; contentWidth: number; contentHeight: number; coveredBottom: number }   // coveredBottom: the height covered at the bottom of what is on top
export interface LayoutGeometry extends Geometry { side: SideMode | null; wide: boolean; navigation: HireName | null }
export interface FrontLayerView { top: number; state: FrontPosition; visual: Record<string, unknown> }
// PageScroll (15.0): a page's scroll (FrontLayerState.scroll / AppBarPageState.scroll) is collapse-first — 0 … distance
//   (expandedHeight − height) collapses the bar while the content stays put (the page grows); beyond it the content scrolls by
//   (scroll − distance). Scrolling back: the content returns to its top first, then the bar expands. No expanded slot: distance 0.
export interface BarView { height: number; progress: number; distance: number }   // a bar with an expanded slot: current height + collapse progress (0 … 1) + collapse distance
export interface FrontLayerContext { measured?: Record<string, number> }
// Directions in motion params are logical (+1 = toward the end side). Shells mirror them in RTL.

// ═════════════════════════════════════════════════════════════
// M2. SCHEMAS (18.0) — every drawn object, whole. The single source is api/contracts.js; this block is written from it.
//   needs      what whoever holds it must give it
//   entity     the thing itself: config (written in app/app-config.json) · data (from the backend) · state (core keeps it) ·
//              statePolicy (how its state behaves; written in app/app-config.json) · computed (core works it out)
//   contract   the only part that crosses between core and a component: props and slots it is given, intents it may send
//   Each schema is written the same way: its parts (XNeeds, XComputed), XEntity, its parts (XProps, XSlots, XIntents),
//   XContract, XSchema, and XGiven, what its component is given. A schema that extends another writes only what it adds or
//   narrows. A base schema is never drawn itself; a slot holding it takes any schema that extends it.
//   A prop or a slot says where it comes from: a path into the schema's own needs or entity. A written value may be a rule
//   (text, bind, derived, if): a path to one is typed as, and hands over, its answer, and null where none is written.
//   A gives path may end in $key: the entry the held thing's config.key names (a slot may offer several such paths).
// ═════════════════════════════════════════════════════════════
/** A prop, and the path it comes from: From<'state.expanded'>. */
export interface From<Path extends string> { from: Path }
/** A hole another drawn object goes in: what goes there, the path it comes from, and what it is given:
 *  its own need on the left, my path on the right. '| null': may be empty. While: holds nothing unless the thing at this
 *  path is there (not false, null or missing). */
export interface Slot<Held, Path extends string, Gives = {}, While extends string = never> { holds: Held; from: Path; gives: Gives; while?: While }
/** A config as core holds it: the shared buttons left out in it are filled in (contracts.js SHARED_BUTTONS). */
export type Filled<C, K extends string> = C extends unknown ? C & Required<Pick<C, K & keyof C>> : never;
/** What a component of a schema is given, remembering what the thing needs, so that the slot holding it can be checked. */
export interface GivenOf<S> { schema?: S }

// ── the check: every path exists, every prop has a type, and every slot gives what the thing in it needs
type Fields<T> = NonNullable<T>;
// of a union (AnyOverlayConfig), a field some member has: its type there, undefined from a member without it
type KeyOf<T> = T extends unknown ? keyof T : never;
type FieldOf<T, K> = T extends unknown ? (K extends keyof T ? T[K] : undefined) : never;
// '$key' ending a path: the entry named by the held thing's config.key (H: the held thing's schema)
type HeldKey<H, K> = H extends { entity: { config: infer C } } ? (C extends unknown ? (K extends keyof C ? Exclude<C[K], undefined> : never) : never) : never;
type Keyed<T, V, P> = [V] extends [never] ? { missing: P } : [V] extends [keyof T] ? T[V] : { missing: P };
type At<T, P extends string, H = never> =
  P extends `${infer A}.${infer Rest}` ? (A extends KeyOf<Fields<T>> ? At<FieldOf<Fields<T>, A>, Rest, H> : { missing: P })
  : P extends `$${infer K}` ? Keyed<Fields<T>, HeldKey<H, K>, P>
  : P extends KeyOf<Fields<T>> ? FieldOf<Fields<T>, P> : { missing: P };
// what a written value answers: a rule's type, null where an optional one is not written
type AnswerOf<V> =
  V extends IfValue<infer T> ? T : V extends TextRef | TitleFromItem | DataSourceRef ? string
  : V extends Bind | Derived ? never : V extends undefined ? null : V;
/** What a path of a schema gives: the answer of what is there ('needs.param.label', 'state.expanded', 'config.label').
 *  H: the held thing's schema, for a gives path ending in $key. */
export type PathValue<S, P extends string, H = never> =
  P extends `needs.${infer R}` ? (S extends { needs: infer N } ? AnswerOf<At<N, R, H>> : { missing: P })
  : S extends { entity: infer E } ? AnswerOf<At<E, P, H>> : { missing: P };
type IsMissing<T> = [T] extends [never] ? false : [T] extends [{ missing: string }] ? true : false;
type BadPath<S, P extends string, H = never> = P extends string ? (IsMissing<PathValue<S, P, H>> extends true ? P : never) : never;
type SchemaOf<C> = C extends { schema?: infer H } ? NonNullable<H> : never;
type HeldSchema<H> = H extends (infer I)[] ? SchemaOf<I> : SchemaOf<NonNullable<H>>;
type NeedsOf<H> = H extends { needs: infer N } ? N : {};
type Gifts<S, G, H> = { [K in keyof G]: G[K] extends string ? PathValue<S, G[K], H> : never };
type BadGift<S, H, G> = H extends unknown ? (Gifts<S, G, H> extends NeedsOf<H> ? never : 'gives the wrong things') : never;
type BadIn<S, X> =
  X extends Slot<infer H, infer P, infer G, infer W> ? BadPath<S, P> | BadPath<S, W> | BadPath<S, G[keyof G] & string, HeldSchema<H>> | BadGift<S, HeldSchema<H>, G>
    | (null extends H ? never : H extends unknown[] ? never : null extends PathValue<S, P> ? P : never)   // one object that may not be missing comes from a path that is always there
  : X extends From<infer P> ? BadPath<S, P>
  : never;
type BadEach<S, O> = { [K in keyof O]: BadIn<S, O[K]> extends never ? never : [K, BadIn<S, O[K]>] }[keyof O];
type PropsPart<S> = S extends { contract: { props: infer X } } ? X : {};
type SlotsPart<S> = S extends { contract: { slots: infer X } } ? X : {};
type Problems<S> = BadEach<S, PropsPart<S>> | BadEach<S, SlotsPart<S>>;
type Every = Schemas & BaseSchemas;
type AllProblems = { [K in keyof Every]: Problems<Every[K]> extends never ? never : [K, Problems<Every[K]>] }[keyof Every];
type NoProblems<T extends never> = T;
export type SchemasHold = NoProblems<AllProblems>;   // a wrong path is an error on this line, which names it
/** What a component is given, as plain types: PropsOf<BackLayerSchema> = { expanded: boolean; … }. */
export type PropsOf<S> = { [K in keyof PropsPart<S>]: PropsPart<S>[K] extends From<infer P> ? PathValue<S, P> : never };

/** A page's params, as the things on it are given them. */
export interface PageParams {
  specs: Params;                         // what each param is (its type, label, options)
  prefs: PrefSpecs;                      // the settings' specs (AppConfig.prefs): the app's params
  values: Record<ParamName, ParamValue>; // applied, or pending where one waits
  pending: ParamName[];                  // set but not applied
}
export type SheetForm = 'bottomSheet' | 'sideSheet';
export type ItemShape = 'circle' | 'square';   // people draw circular, collections square (ItemData.shape)
export type HireName = string;

export type BackLayerRegionName = 'header' | 'actions' | 'controls' | 'panel';   // controls: BackLayerConfig.controls · panel: BackLayerConfig.panel, or the open More (then alone, at the top)
export interface ParamControlOption {   // one choice, as a param control's values give it
  value: string;                         // 'jazz'
  label: string;                         // "Jazz", resolved in the current locale
  selected: boolean;                     // part of the control's current value (the pending one if any)
}
export interface BackLayerRegionView {   // Layout
  region: BackLayerRegionName;
  top: number;
  height: number;                        // visible height: the panel's is at most the room above the front layer's header
  opacity: number;
  interactive: boolean;
  scrolls: boolean;                      // its content is taller than its height (the panel only)
}
// <schemas:generated> — from api/contracts.js by api/gen-contracts.js; do not edit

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

// what a bodyItem slot takes
export type BodyItemGiven = ButtonGiven | TextGiven | DetailGiven | SeekGiven;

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

// what a headerItem slot takes
export type HeaderItemGiven = ButtonGiven | LogoGiven | TextGiven | SwitchGiven | FindGiven | ParamControlGiven;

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

// every child of page
export type PageGiven = BackdropPageGiven | AppBarPageGiven | PlayerPageGiven;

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

// every child of layer
export type LayerGiven = SheetLayerGiven | DrawerLayerGiven | FullscreenLayerGiven;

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

// every drawn schema, by name
export interface Schemas {
  button: ButtonSchema;
  logo: LogoSchema;
  text: TextSchema;
  switch: SwitchSchema;
  find: FindSchema;
  detail: DetailSchema;
  seek: SeekSchema;
  header: HeaderSchema;
  paramControl: ParamControlSchema;
  paramControlRow: ParamControlRowSchema;
  paramControlMore: ParamControlMoreSchema;
  item: ItemSchema;
  contentState: ContentStateSchema;
  content: ContentSchema;
  backLayer: BackLayerSchema;
  frontHeader: FrontHeaderSchema;
  frontLayer: FrontLayerSchema;
  pageSheet: PageSheetSchema;
  backdropPage: BackdropPageSchema;
  appBarPage: AppBarPageSchema;
  playerPage: PlayerPageSchema;
  sheetLayer: SheetLayerSchema;
  drawerLayer: DrawerLayerSchema;
  fullscreenLayer: FullscreenLayerSchema;
  destination: DestinationSchema;
  navigation: NavigationSchema;
  splash: SplashSchema;
  overlay: OverlaySchema;
  app: AppSchema;
}

// the bases: checked like the others, and no node has one
export interface BaseSchemas {
  page: PageSchema;
  layer: LayerSchema;
}

export type ContractName = keyof Schemas;
// </schemas:generated>

// ── The contract tree (core/contracts.js): this moment's drawn config objects, each with what composition hired to draw it
export type NodeKey = string;            // a node's place in the tree: 'deck:browse.back.header.items:menu' (instance identity)
export type NodeEvent = (payload?: unknown) => Intent | ActionResult | null;
export interface ActionResult { action: Actions }   // the config's own action (an item's open / itemAction, a button's action)
export interface ContractNode {
  key: NodeKey;
  contract: ContractName;
  at: Place;                             // §Q: what placement matched on
  page: AnyPageState | null;
  needs: Record<string, unknown>;        // the schema's needs, as given by what holds it
  entity: NodeEntity;                    // the thing itself, now
  given: NodeGiven;                      // the contract's props and slots, read through their paths
  hire: HireName | null | undefined;     // null: not drawn here · undefined: no placement (a rule fails)
  component: ComponentName | null;         // the hire's free component
  variants: VariantPicks;
  props: NodeProps;                      // the free component's props, clauses resolved
  slots: NodeSlots;                      // the free component's slots, filled with nodes
  events: NodeEvents;                    // the free component's events → what they send
  shown?: boolean;                       // false: an item whose when does not hold (drawn hidden)
}
export interface NodeEntity { config?: unknown; data?: unknown; state?: unknown; statePolicy?: unknown; computed: Record<string, unknown> }
export interface NodeGiven { props: Record<string, unknown>; slots: Record<string, ContractNode | ContractNode[] | null> }
export interface VariantPicks { [axis: string]: string }   // OPEN: keyed by axis
export interface NodeProps { [prop: string]: unknown }     // OPEN: keyed by prop
export interface NodeSlots { [slot: string]: ContractNode[] }   // OPEN: keyed by slot
export interface NodeEvents { [event: string]: NodeEvent }      // OPEN: keyed by event
export interface ContractTree extends ContractNode {   // the app's node (contract 'app', key 'app'); its slots also under their own names
  navigation: ContractNode;
  deck: ContractNode;                    // the current deck's page
  under: ContractNode | null;            // the backdrop page under it, while it is an app-bar page
  layers: ContractNode[];
  overlays: ContractNode[];
  splash: ContractNode | null;           // while starting
  gate: ContractNode | null;             // the page of the gate that applies
}

// ═════════════════════════════════════════════════════════════
// N. SPECS (§15) — design-system data
// ═════════════════════════════════════════════════════════════
export type PropType = 'string' | 'state' | 'number' | 'boolean' | 'token' | 'slot' | 'string[]' | 'value' | 'options' | 'list';   // 'slot': a hole filled from outside · 'state': the value is the state it is drawn in (the front layer's position)
export type TokenSet = Record<string, string | number>;
export interface TokenRef { token: string }
export type MotionParamType = 'duration' | 'easing' | 'number' | 'string' | 'boolean';
export interface SurfaceRole { role: string }
// recursive: refers to VariantCases, IfVisual (defined below)
export type BoxSides = (TokenRef | 0)[];   // 1 to 4 sides of a padding, margin or corner, joined as CSS; a string may name a token as {name}
export type VisualValue = TokenRef | string | number | boolean | null | SurfaceRole | VariantCases | IfVisual | BoxSides | number[];   // number[]: one after the other (the widths of loading lines)
export interface IfVisual { if: Condition; then: VisualValue; else: VisualValue }
export interface VariantCases { variant: string; cases: Record<string, VisualValue> }
export type Visuals = Record<string, Record<string, VisualValue>>;
export interface VariantAxis { options: string[]; default: string }
export type StatusState = 'selected' | 'checked' | 'indeterminate' | 'busy' | 'error' | 'dragged';
export declare const STATUS_STATES: readonly StatusState[];
export interface ComponentDef {
  extends?: ComponentName;                       // it starts as a copy of this one; everything below is added to the copy, or replaces what has the same name
  picks?: VariantPicks;                          // settings of that one, fixed: no longer offered
  props?: Record<string, PropType | `${PropType}?`>;   // what it is given; '?' may be left out, 'slot' is a hole for other components, 'state' is the state it is in
  events?: Record<string, EventDef>;             // what it reports, such as a press or a scroll; a hire turns each into an intent
  variants?: Record<string, VariantAxis>;        // its settings, each with its options (gridCard's size: grid or carousel); a hire picks one
  states?: string[];                             // what its look can differ by: hover, pressed, selected, busy, …
  visuals?: Visuals;                             // its look: each value by state, else its default
  placeholder?: Record<string, VisualValue>;     // its look while the content loads
  provides?: Record<string, VisualValue>;        // the colours for what lies on it, by role
  parts?: PartMap;                               // the pieces it draws, and the component that draws each (null: it does so itself); 'option': each of its options
  motion?: Record<string, Step[]>;               // its own small animations, each a list of steps, by the visual that changes or a trigger
}
export type PartName = string;
export type PartDrawer = ComponentName | null;            // the component that draws a part; null: a plain piece the component draws itself (text, image, glyph)
export interface PartMap { [part: string]: PartDrawer }   // OPEN: keyed by part name
export type EventFrom = PartName | PartName[];            // one part, or several (a dialog's confirm and cancel)
export interface EventDef { payload?: PropType; from?: EventFrom }   // payload: what it carries, if anything · from: the part it comes from; required unless the component is interactive (scroll events excepted)
export type ComponentRegistry = Record<ComponentName, ComponentDef>;
/** The state change a rule is for: the field, and any of these to narrow it. The first rule that fits is played. */
export interface ChoreoPattern {
  changed: StateField;
  id?: string;                           // one layer's, one deck's
  to?: unknown;                          // the value it changed to (true: opened, expanded); an object matches by the fields it names
  grew?: boolean;                        // a stack or a list: something was added (true) or taken away (false)
  page?: AnyPageConfig['kind'];
  motion?: ParamMotion;
  direction?: -1 | 0 | 1;                // page.params: to an option before or after the last one; 0: neither
  reveals?: true;
  position?: QueuePosition;
}

// ── 17.0 MOTION AS STEPS: choreography says which piece does what, when. Platforms implement the five blocks (tween, travel, swap,
// reveal, keep) once and play any rule. Measures resolve on the platform, after the commit, at rest. Directions are logical (RTL mirrors).
export type PieceRef = string;
//   '<contract>.<slot>' (api/contracts.js) · '<component>.<slot|part>' (ComponentDef props of type slot / parts) · '<component>' (its visible instance) ·
//   'app' (the app under its covers: splash, sign-in page) ·
//   'source' / 'target' / 'origin' (the event's pieces: the tapped item / its counterpart on the new page / the control the user
//   activated; '.image' etc. = their parts) · '<step id>' (a step's copy) · suffix '[]' = each child (lists), '[last]' / '[first]'
//   = one of them · '@before' / '@after' = the piece as it was before / is after the change (a swap of one piece's content)
export type StepId = string;
export type SequenceId = string;
export interface ByEvent<T = MotionValue> { by: string; cases: Record<string, T> }        // an event field picks ('position', 'direction')
export interface RectOf { rect: PieceRef; dx?: MotionValue; dy?: MotionValue }
export interface EdgeOf { edge: PieceRef; side: 'top' | 'bottom' | 'start' | 'end' }
export interface DistanceOf { distance: PieceRef[]; axis: 'x' | 'y' }            // [from, to], start edge to start edge (y: top to top)
export interface CentreOn { centreOn: PieceRef }
export interface PressPoint { point: 'press' }
export interface ScrollInto { into: PieceRef; margin?: MotionValue }             // the scroll value that shows the piece whole
// recursive: Measure and ByEvent refer to MotionValue
export type Measure = RectOf | EdgeOf | DistanceOf | CentreOn | PressPoint | ScrollInto;
export interface Wander { between: MotionValue[]; seed?: number }             // a value roaming between bounds (level meter)
export type MotionValue = number | string | boolean | TokenRef | SurfaceRole | Measure | ByEvent | Wander;
export type MotionProp = 'opacity' | 'translateX' | 'translateY' | 'scale' | 'rotate' | 'width' | 'height' | 'radius' | 'color' | 'shadow' | 'clip' | 'scroll' | 'visibility' | 'top' | 'left' | 'background' | 'outlineColor' | 'fontSize' | 'maxWidth' | 'borderColor' | 'size';
// { passes }: the share at which this step's translateX takes the piece's start edge past the far end of those pieces' text,
// plus a further share; if it never gets there, the track stays at the value of its plain { passes } key
export interface PassingAt { passes: PieceRef[]; plus?: MotionValue }
export interface Keyframe { at: number | PassingAt; value: MotionValue }          // at: 0 … 1
export type FromValue = MotionValue | 'current' | 'previous';                    // current: where it is now · previous: where it was before the change
export interface PropTrack { from?: FromValue; to?: MotionValue; keys?: Keyframe[]; easing?: MotionValue }
export type PropTracks = Record<string, PropTrack>;                             // a MotionProp, or a visual of the piece's component (fill, indicator …)
export interface Anchor { step: StepId; point: 'start' | 'end' | 'falls' | 'landed' | number; of?: 'first' | 'last' }   // falls: where a FallPath starts to fall · number = share of that step · of: the run of a staggered step's first / last piece
export interface TimeClock { clock: 'time'; ms: MotionValue; easing: MotionValue; delay?: MotionValue; at?: Anchor }   // ms 'path': as long as a FallPath takes; a length of its own runs the same path faster or slower
export type ProgressSource = 'bar' | 'scroll' | 'contentOffset';
export interface ProgressClock { clock: 'progress'; of: ProgressSource; from: number; to: number; easing?: MotionValue }   // input-driven: applied directly
export type Clock = TimeClock | ProgressClock;
export interface Stagger { each: MotionValue; order: 'startFirst' | 'endFirst' }
export interface Loop { count: number | 'forever'; phase?: MotionValue; period?: MotionValue | MotionValue[] }   // per item (lists): phase = share of the period; period = its own length (a list: in turn)
export interface EventIs { event: string; equals: unknown }                       // a field of the event
export interface PieceShown { shown: PieceRef }
export type MotionCondition = Condition | EventIs | PieceShown | { not: MotionCondition } | { all: MotionCondition[] };
export type StepTrigger = 'change' | 'press' | 'release' | 'loop';               // component motion: when it runs (default change)
export interface TweenStep { do: 'tween'; id?: StepId; piece: PieceRef; props: PropTracks; clock: Clock; stagger?: Stagger; loop?: Loop; hold?: Anchor; when?: MotionCondition; trigger?: StepTrigger; reduced?: boolean }   // reduced (component motion): plays under reduced motion too
// over: ms of the move to right above the place, at the piece's own height or minFall (px) above the place, if higher. Then it falls
// straight down, reaching speed (px per ms) in speedUpMs and keeping it, however far it falls
export interface FallPath { over: MotionValue; minFall: MotionValue; speed: number; speedUpMs: MotionValue }
/** Along one axis, then the other, with a rounded corner between: an L. Only for a travel with props size. */
export interface CornerPath { first: 'x' | 'y'; radius: MotionValue }
export type TravelPath = 'straight' | FallPath | CornerPath;
export interface JoinEnd { join: PieceRef; under?: PieceRef }                     // becomes part of that piece (rides its motion)
export type TravelEnd = 'vanish' | JoinEnd | ByEvent<'vanish' | JoinEnd>;
export interface TravelStep {
  do: 'travel'; id?: StepId; piece: PieceRef | PieceRef[]; to: PieceRef | PieceRef[] | Measure | ByEvent;   // a list: the first that is there (piece: before the change · to: after it)
  path: TravelPath; end: TravelEnd; clock: Clock;
  from?: 'whole' | 'visible';           // default whole; visible: only the part not covered by cutBy (start and landing)
  cutBy?: PieceRef[];
  shrinkBy?: Anchor; props?: PropTracks; when?: MotionCondition;   // props size (straight): the piece's own drawing moves to the other's place and size, laid out, never scaled
}
export interface Enter { pieces: PieceRef[]; stagger: Stagger; clock: Clock; distance: MotionValue }
export interface SwapAxis { axis: 'x' | 'y'; distance: MotionValue; direction: MotionValue }
export interface SwapStep {
  do: 'swap'; id?: StepId; out: PieceRef[]; in: PieceRef[]; commit: boolean;   // commit: the engine's state change happens between out and in
  ms: MotionValue; split: MotionValue; easingOut: MotionValue; easingIn: MotionValue; scaleIn?: MotionValue;
  match?: 'slot+content'; enter?: Enter; axis?: SwapAxis; when?: MotionCondition;
  slide?: TimeClock;                   // match: how a piece found on both sides moves to its new place
}
export interface CircleShape { circle: PressPoint | CentreOn; else?: PressPoint | CentreOn }   // else: when the first has no piece to sit on (no control sent the event)
export interface RectShape { fromRect: PieceRef; toRect: PieceRef; open?: 'bottom'; band?: MotionValue }   // open: the rect's top edge and corners, reaching to the piece's other edges · band: that much of the piece's top shows as well, still
export interface EdgeShade { color: MotionValue; width: MotionValue }          // a gradient the edge casts onto what is still shown
export interface EdgeShape { followEdge: EdgeOf; keep: 'before' | 'after'; overshoot?: MotionValue; shade?: EdgeShade }   // shown on one side of a moving edge · overshoot: how far past the edge the cut has run when the edge stops
export type RevealShape = CircleShape | RectShape | EdgeShape;
export interface RevealStep { do: 'reveal'; id?: StepId; piece: PieceRef; shape: RevealShape; reverse?: boolean; clock: Clock; when?: MotionCondition; trigger?: StepTrigger }
export interface KeepStep { do: 'keep'; piece: PieceRef; until: Anchor }   // the component, or a part of it, keeps the look it had before the change until then; it already works, and is read, as what it is now
export interface UseStep { do: 'use'; sequence: SequenceId; with?: Record<string, MotionValue> }   // '$<param>' in the sequence's values
export type Step = TweenStep | TravelStep | SwapStep | RevealStep | KeepStep | UseStep;
export interface Sequence { params?: Record<string, MotionParamType>; steps: Step[] }
export interface ChoreoRule { on: ChoreoPattern; steps: Step[]; reduced?: Step[] }
export interface Choreography { rules: ChoreoRule[]; reduced: Step[]; sequences?: Record<SequenceId, Sequence> }   // reduced: the default replacement
export interface Specs {
  tokens: TokenSet;
  themes: Partial<Record<Theme, TokenSet>>;   // tokens a theme writes over the base ones (design/tokens.json $themes; none: light)
  textSizes: string[];                   // the visuals Prefs.textScale multiplies: a visual's name, or '<component>.<visual>'
  textScale?: number;                    // the scale in force (design/load.js forPrefs)
  components: ComponentRegistry;
  choreography: Choreography;
}
export interface VisualContext { surface?: ComponentName; variant?: Record<string, string>; env?: LayoutEnv; page?: AnyPageState | null; status?: StatusState[] }
export interface PlatformManifest { platform: string; implements: ComponentName[]; parentDraws?: ComponentName[] }   // parentDraws: components with slots or parts of their own that their parent's code draws
// Rules: every component composition hires is registered and implemented by every platform (one that adds no slots or parts counts where its parent is);
// tools/typecheck.mjs checks every data file against these types, with the names there are (components, tokens, pieces, texts, params);
// composition rules (api/composition-rules.js) check that every slot, prop and object is taken care of; texts parse; data components
// declare placeholders; anchors name steps;
// every state change a shell animates has a choreography rule; every param motion has a page.params rule.

export interface Layout {
  env(state: AppState, config: AppConfig, q: Queries): LayoutEnv;
  sizes(look: Look): ModelSizes;         // 18.0: createModel's sizes (the wide look)
  geometry(state: AppState, config: AppConfig, q: Queries, look: Look): LayoutGeometry;
  regions(page: BackdropPageState, look: Look, measured?: Record<string, number>, geometry?: Geometry): BackLayerRegionView[];   // fixed regions: header · actions · controls · panel (revealed only; with geometry, held to the room above the front layer's header)
  barView(page: AnyPageState, look: Look, within?: ContractName[]): BarView;   // the header hire's height / expandedHeight (with a detail); progress = min(1, scroll / distance)
  contentOffset(page: AnyPageState, look: Look, within?: ContractName[]): number;   // 15.0: the content's own offset = max(0, scroll − barView.distance)
  panelOffset(page: BackdropPageState, look: Look): number;   // 18.0: the back layer panel's own offset = max(0, back.scroll − barView.distance)
  resolveVisuals(specs: Specs, component: ComponentName, state: string, ctx?: VisualContext): Record<string, unknown>;
  frontLayer(page: BackdropPageState, g: LayoutGeometry, look: Look, ctx?: FrontLayerContext, peek?: number): FrontLayerView;
  stepsFor(event: ModelEvent, specs: Specs, prefs: Prefs): Step[];                         // 17.0: the rule's steps, tokens / ByEvent / sequences resolved
  componentSteps(specs: Specs, component: ComponentName, key: string, prefs: Prefs): Step[];   // 17.0
  sequenceSteps(specs: Specs, sequence: string, prefs: Prefs): Step[];     // a choreography sequence on its own (rowDrag: a dragged row)
  peekPlacement(state: AppState, config: AppConfig, g: LayoutGeometry, frontTop: number, page: BackdropPageState | null, look: Look): Rect | null;
}

// ═════════════════════════════════════════════════════════════
// O. INTERACTION (§20) — buttons, nav items, list rows, chips…
// The component never decides "enabled": it's derived from its action(s) against the current state.
// ═════════════════════════════════════════════════════════════
export type InteractionState = 'enabled' | 'disabled' | 'hover' | 'pressed' | 'focus' | 'keyboardFocus';
export declare const INTERACTION_STATES: readonly InteractionState[];
export interface InteractionFacts { checked?: boolean | 'mixed' }
export interface InteractionInput { hovered: boolean; pressed: boolean; focused: boolean; focusVisible: boolean; dragging?: boolean }
export interface InteractionFlags { hover: boolean; pressed: boolean; focus: boolean; keyboardFocus: boolean }
export interface InteractionView {
  state: InteractionState;               // disabled > pressed > keyboardFocus > focus > hover > enabled
  enabled: boolean;
  flags: InteractionFlags;
  status: StatusState[];
  activatable: boolean;
}
// Rules: available iff nav → supports; player → player.supports; shell → listed; a list → every member; null → false.
// Unavailable → disabled. Idempotent actions stay enabled. Busy blocks activation but is not disabled. Statuses come from the
// first action of a list. Every interactive registry entry declares all six states.

// ═════════════════════════════════════════════════════════════
// P. MODEL (what an implementation exposes)
// ═════════════════════════════════════════════════════════════
export interface Model {
  readonly config: AppConfig;
  readonly data: DataSource;
  readonly player?: PlayerModel;         // read by '$player' paths and PlayerIs conditions
  getState(): AppState;
  dispatch(intent: Intent): ModelEvent[];
  preview(intent: Intent): ModelEvent[];  // what dispatch would return now; changes nothing
  query: Queries;
}
export interface ModelSizes { railWidth: number; sideSheetWidth: number; placeholders: number }   // from design through composition (Layout.sizes)
export type CreateModel = (config: AppConfig, device: Device, data: DataSource, player?: PlayerModel, sizes?: ModelSizes) => Model;
export interface InteractionEnv { model: Model; player?: PlayerModel; shellActions?: readonly ShellActionId[] }
export declare function actionAvailable(action: Actions, env: InteractionEnv): boolean;
export declare function resolveInteraction(action: Actions, input: InteractionInput, env: InteractionEnv, facts?: InteractionFacts): InteractionView;
export declare function statusOf(action: Actions, env: InteractionEnv, facts?: InteractionFacts): StatusState[];
// 14.3: run a player action; a playQueue / enqueue that took effect also yields its state change (player.queue)
export interface PlayerActionResult { commands: PlayerCommand[]; events: StateChange[] }
export declare function playerAction(player: PlayerModel, intent: PlayerIntent): PlayerActionResult;

// ═════════════════════════════════════════════════════════════
// Q. COMPOSITION (app/composition.json + app/hires/<name>/<name>.json) — hires components for contracts and places them by config kind.
//   A hire has no look of its own: it picks among its component's settings (`picks`, as a child's). What is drawn differently is a
//   component of its own (often a child), so every look value lives in design/components.
// ═════════════════════════════════════════════════════════════
export type TokenName = string;          // a design token: 'size.iconButton', 'icon.menu'

export type PropName = string;
export type EventName = string;
export type SlotName = string;
export type ContractSlotName = string;   // a slot of a contract: 'header', 'items', 'panel' …
export type ContractPropName = string;   // a prop of a contract: 'expanded', 'top' …

// ── Clauses: one component name ↔ one contract name. Implied where the names match; written only where they differ.
export interface PropFrom { prop: PropName; from: ContractPropName; orText?: DesignTextId }   // prop ← a prop of the contract · orText: the design text used while it is null
export interface PropFixed { prop: PropName; token: TokenName }     // prop ← a design token
export type DesignTextId = string;       // a design text: words a free component needs whatever it draws ('content.empty', 'range.from')
export interface PropText { prop: PropName; text: DesignTextId }    // prop ← a design text (design/texts/<locale>.json)
export interface TokenCase { equals: string; token: TokenName }
export interface PropByValue { prop: PropName; from: ContractPropName; cases: TokenCase[] }   // prop ← a design token picked by a prop of the contract (view switch icon)
export type PlayerIntentType = PlayerIntent['type'];
export interface EventTo { event: EventName; send: IntentType | PlayerIntentType | 'action'; apply?: true }   // an intent the contract accepts · action: the item's config action · apply: setParams applies at once (picking a suggestion)
export interface ItemSelector { kind?: ItemKind; name?: ItemName; rest?: true }   // rest: every item not picked by another slot
export interface FromSlot { from: ContractSlotName; pick?: ItemSelector[] }   // a slot of the contract, or the picked items of a list, in order
export interface FromHire { hire: HireName }                             // a hire on this same contract (a header's title, the built-in disclosure)
export type SlotSource = FromSlot | FromHire;
export interface SlotFrom { slot: SlotName; fill: SlotSource[] }
export type Clause = PropFrom | PropFixed | PropText | PropByValue | EventTo | SlotFrom;

export interface HireDef {               // a hire's file: app/hires/<name>/<name>.json (its name is its folder's)
  hires: ComponentName;                  // exactly one component: a free component or a child
  contract: ContractName;                // exactly one contract
  picks?: VariantPicks;                  // fixes options of its component's settings (as a child's picks)
  clauses: Clause[];
}
export interface Hire extends HireDef { name: HireName }   // as loaded (app/load-app.js loadComposition)

// ── Placements: which hire draws each config object, by contract (and, for items, kind / name / presentation)
export interface ParamMatch { name?: ParamName; type?: ParamType; axis?: boolean; options?: boolean }   // param controls: picked by the bound param (its name, or its spec) · options: the control brings its own choices
export interface Placement {
  contract: ContractName;
  within?: ContractName | ContractName[];   // the nearest ancestor contract, or the nearest few in order (['appBarPage', 'sheetLayer']: a layer page's header)
  overlay?: OverlayKind;         // overlays: by kind
  match?: ItemSelector;                  // items: a kind or a name (destinations: the deck id; overlays: the kind)
  param?: ParamMatch;                    // param controls
  presentation?: PresentationKey;        // content items
  layout?: ItemLayout;                   // shelves, and the entries in them
  state?: ContentViewState | 'expanded'; // content states: empty · error · offline · offlineStale · destinations: the rail is expanded
  env?: EnvEquals;                       // e.g. layout compact only
  hire: HireName | null;                 // null: not drawn here (e.g. the menu button on wide, where the rail has it)
}
export interface PageExceptions { page: PageId; placements: Placement[] }   // checked first, then the defaults
export interface CompositionManifest { hires: HireName[]; placements: Placement[]; pages: PageExceptions[] }   // app/composition.json: hire names, like design.json's components
export interface Composition { hires: Hire[]; placements: Placement[]; pages: PageExceptions[] }   // as loaded

// ── A place: what placement matches on (core/contracts.js builds one per node)
export interface Place { contract: ContractName; page: PageId | null; within: ContractName[]; kind?: ItemKind; name?: ItemName; param?: ParamMatch; presentation?: PresentationKey; layout?: ItemLayout; state?: ContentViewState; overlay?: OverlayKind; env?: LayoutEnv }
// ── Look: sizes and visuals at the current env, read through placements (core/compose.js lookAt)
export interface Look {
  size(at: Place, name: string, state?: string): number;       // the hire's visual of that name (its own over its component's); 0 where nothing is drawn
  visuals(at: Place, state?: string, ctx?: VisualContext): Record<string, unknown> | null;
  hire(at: Place): HireName | null;
}
// Rules: api/composition-rules.js (hires, clauses, children reach slots, tokens, variants, duplicates, shadowing, unfed props, design texts, placements).
