// Every object of the app: one schema each, with the same parts.
//   config       what the app writes
//   data         what the backend gives
//   state        what can change
//   statePolicy  how it changes: one entry for each value
//   computed     what core works out
//   contract     what an app component is given: config, data, state and computed, whole. Nobody writes it.

// ── what any value in a config may be ───────────────────────────────────────
type Path = `$${string}`                                  // a value or an object of this one or of one around it: '$sort', '$entry.title'
interface Test { path: Path; equals: unknown }
type Condition = Test | { not: Condition } | { all: Condition[] } | { any: Condition[] }
type Rule<T> = T | Path | { if: Condition; then: Rule<T>; else?: Rule<T> }   // without an else: nothing is there
type Words = Rule<string | { text: TextId; args?: Record<string, Rule<string | number>> }>
type Named<T> = Record<string, Rule<T>>                   // several of one sort, each by its name
type TextId = string; type SourceId = string; type Name = string
type Value = string | number | boolean | null | string[] | Record<string, unknown>
type Source = SourceId | { from: SourceId; with: Record<string, Rule<Value>> }   // it gets what it asks for by name; with: what has another name here

// ── what an object can be told to do ────────────────────────────────────────
type Does = Deed | Deed[] | { if: Condition; then: Does; else: Does }
type Deed =
  | { open: Name | Path; at?: Path; set?: Record<Name, Value> }   // a deck, a layer, a page or an entry
  | { close: Name } | { leave: true }
  | { set: Record<Name, Rule<Value>> } | { toggle: Path } | { reset: Path[] }
  | { do: Path; with?: Record<string, unknown> }                  // what the player can do
  | { send: string; with?: Record<string, Rule<Value>>; done?: Does; failed?: Does }
  | { copyLink: Path; done?: Does; failed?: Does }
  | { say: Words; offer?: ActionConfig }
  | { ask: QuestionConfig } | { offer: Named<ActionConfig | Path> }

// ── state policies ──────────────────────────────────────────────────────────
type Change = { on: Happening | Partial<Record<Happening, unknown>>; set: Value | 'default' | 'toggle' | { use: string }; side?: 'beside' | 'modal' | 'auto' }
type Happening = 'changed' | 'pressedAgain' | 'typed' | 'typing' | 'pressed' | 'opened' | 'focused' | 'scroll' | 'scrollTop' | 'scrollUp' | 'scrollDown' | 'conceal' | 'return'
  | 'reselect' | 'deckSwitch' | 'layerOpen' | 'reselectDeck' | 'open' | 'back' | 'setParams' | 'toggleParam' | 'applyParams' | 'toggleNavigation' | 'editing' | 'apply'
interface StatePolicy { default: Value; per?: Path; url?: true; kept?: true; waits?: true; back?: 'undoesIt'; changes?: Change[] }
type Policies<S> = { [K in keyof S]?: StatePolicy }
interface StackPolicy { changes?: Change[]; opensOn?: Path }

// ── the contract, for every object alike ────────────────────────────────────
interface Schema { config?: object; data?: object; state?: object; statePolicy?: object; computed?: object }
type Answered<T> = { [K in keyof T]: Answer<T[K]> }
// a rule is given as its answer: words as a string, a path as what is there, and a named child only while it is there
type Answer<T> = { text: TextId } extends T ? string | (undefined extends T ? undefined : never) : T extends Path | { if: Condition; then: unknown } ? never : T extends object ? T extends unknown[] | Policies<any> ? T : string extends keyof T ? { [K in keyof T]: Answer<T[K]> } : T : T
type Part<S, K extends string> = S extends Record<K, infer P> ? P : {}
export type Contract<S extends Schema> = Answered<Part<S, 'config'>> & Part<S, 'data'> & Part<S, 'state'> & Part<S, 'computed'>

// ── app ─────────────────────────────────────────────────────────────────────
export interface AppSchema { config: AppConfig; state: AppState; statePolicy: Record<Name, StatePolicy> }
export interface AppConfig {
  name: Words
  start: Path
  decks: Record<Name, DeckConfig>
  layers: Record<Name, LayerConfig>
  pages: Record<Name, PageConfig>       // what is opened from something
  gates: Record<Name, GateConfig>
  bar: BarConfig
  player: PlayerConfig
  entry: EntryConfig
  actions: Named<ActionConfig>          // what can be done anywhere: menu, search, account
  keys: Record<string, Does>
  statePolicy: Record<Name, StatePolicy>      // the settings are here
  pageStatePolicy: Policies<PageState>        // what every page does unless it says otherwise
  notice: { ms: number; withActionMs: number }
  splash: { minMs: number }
  languages: { default: string; supported: { id: string; dir: 'ltr' | 'rtl' }[] }
  types: Record<Name, unknown>
  sources: Record<SourceId, unknown>
}
export interface AppState { deck: Name; open: Name[]; wide: boolean; signedIn: boolean; [setting: string]: unknown }

// ── deck: a place in the bar, and its page ──────────────────────────────────
export interface DeckSchema { config: DeckConfig; state: { stack: Page[] }; computed: { selected: boolean } }
export interface DeckConfig { label: Words; page: PageConfig; statePolicy?: { stack: StackPolicy } }

// ── layer: what opens over the whole app ────────────────────────────────────
export interface LayerSchema { config: LayerConfig; state: { open: boolean; stack: Page[] } }
export interface LayerConfig { label: Words; page: PageConfig; statePolicy: { open: StatePolicy; stack?: StackPolicy } }

// ── page: what you set is on its back layer, what you get is on its front layer ──
export interface PageSchema { config: PageConfig; data: Record<Name, unknown>; state: PageState; statePolicy: Policies<PageState> }
export interface PageConfig { title: Words; data?: Record<Name, Source>; statePolicy?: Record<Name, StatePolicy>; back?: BackLayerConfig; front?: FrontLayerConfig }
export interface PageState { backOpen: boolean; headerHidden: boolean; openMore: Name[]; backScroll: number; scroll: number; findOpened: boolean; findClosed: boolean; [own: string]: unknown }
type Page = Contract<PageSchema>
interface Holds { controls?: Named<ControlConfig>; actions?: Named<ActionConfig>; texts?: Named<Words>; entries?: Named<Entry> }
export interface BackLayerSchema { config: BackLayerConfig }
export interface BackLayerConfig extends Holds { filters?: Path }
export interface FrontLayerSchema { config: FrontLayerConfig }
export interface FrontLayerConfig extends Holds { title?: Words; list?: ListConfig }

// ── control: sets one value ─────────────────────────────────────────────────
export interface ControlSchema { config: ControlConfig; computed: { now: Value; words: string; typed: Value; waiting: boolean; picks: 'one' | 'several' | 'yesNo' | 'number' | 'day' | 'text' } }
export interface ControlConfig { value: Path; label?: Words; placeholder?: Words; description?: Words; figure?: Words; options?: (Option | Name)[] | Path | Source; min?: number; max?: number; step?: number }
export interface Option { value: string | number; label: Words; if?: Condition }
// ── filter: a control the backend gives
export interface FilterSchema { data: FilterData; state: { picked: Value } }
export interface FilterData { name: Name; type: 'choice' | 'choices' | 'flag' | 'number' | 'date'; label: string; options?: { value: string; label: string }[]; min?: number; max?: number; step?: number; range?: boolean }

// ── action: does something ──────────────────────────────────────────────────
export interface ActionSchema { config: ActionConfig }
export interface ActionConfig { label: Words; short?: Words; detail?: Words; figure?: Words; on?: Condition | Path; does?: Does }
export interface QuestionSchema { config: QuestionConfig }
export interface QuestionConfig { title: Words; text: Words; confirm: { label: Words; does: Does } }

// ── list, and what is in it ─────────────────────────────────────────────────
export interface ListSchema { config: ListConfig; data: { status: 'loading' | 'ready' | 'failed' | 'offline'; stale: boolean } }
export type ListConfig = ListParts & { of: Path } | { of: Path; empty?: Words; by: Path; is: Record<Name, ListParts> }
interface ListParts { actions?: Named<Path>; press?: Does; move?: Does; follow?: ActionConfig; groupAction?: Named<ActionConfig>; empty?: Words; emptyAction?: Named<ActionConfig> }
export interface EntrySchema { config: EntryConfig; data: EntryData; computed: { current: boolean; queued: 'all' | 'some' | 'nothingIs' } }
export interface EntryConfig { press: Does; actions: Named<ActionConfig> }          // what can be done with a song, an album, a person
export interface EntryData { title: string; subtitle?: string; image?: string; group?: string; [field: string]: unknown }
type Entry = { title: Words; subtitle?: Words; image?: string }

// ── the rest ────────────────────────────────────────────────────────────────
export interface PlayerSchema { config: PlayerConfig; state: PlayerState; statePolicy: Policies<PlayerState> }
export interface PlayerConfig { statePolicy: Policies<PlayerState>; actions: Named<ActionConfig> }
export interface PlayerState { current: EntryData | null; status: string; position: number; shuffle: boolean; repeat: 'off' | 'all' | 'one'; speed: number; sleep: number | 'off' | 'trackEnd' }
export interface BarSchema { config: BarConfig; state: { expanded: boolean; labelsHidden: boolean } }
export interface BarConfig { actions: Named<ActionConfig>; statePolicy: { expanded: StatePolicy; labelsHidden: StatePolicy } }
export interface GateSchema { config: GateConfig }
export interface GateConfig { if: Condition; page: PageConfig }
