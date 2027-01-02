// Every object of the app. What something is follows from where it stands, so nobody writes a kind.
//
// An object has:
//   config       what the app writes
//   data         what the backend gives
//   state        what can change
//   statePolicy  how each of those changes: one entry for each value
//   computed     what core works out
//   contract     what an app component is given. Nobody writes it: see Contract, below.
//
// Three rules hold everywhere:
//   1. A name is looked up in the object, then in those around it. Never in a sibling.
//   2. What needs something that isn't there, isn't there itself. That holds for actions, lists and tabs.
//   3. An action that would change nothing isn't there.
import type { TextId, SourceName, TypeName, ListedName, VerbName, SendName, FieldKind } from './made';

// ── App
export interface AppSchema { config: AppConfig; state: AppState; statePolicy: AppStatePolicy }
export interface AppConfig {
  title: Words;
  statePolicy: AppStatePolicy;                     // a page without a policy of its own gets the one here (rule 1)
  choices: Named<ChoiceConfig>;                    // the settings
  navigation: NavigationConfig;
  places: Named<PageConfig>;                       // where you can be, each with a stack of pages
  over: Named<PageConfig>;                         // pages that open over a place
  gates: Named<PageConfig>;                        // pages you must get past first
  player: PlayerConfig;
  types: { [T in TypeName]: TypeConfig };
  sources: { [S in SourceName]: SourceConfig };
  shortcuts: { [keys: string]: Deed };
  notice: { ms: number; withActionMs: number };
  splash: { minMs: number };
  languages: { [id: string]: 'ltr' | 'rtl' };
}
export interface AppState { place: string; over: string | null }
export type AppStatePolicy = Policies<AppState> & Pick<PageStatePolicy, 'backOpen'>;

// ── Navigation: how you get around
export interface NavigationSchema { config: NavigationConfig; state: NavigationState; statePolicy: Policies<NavigationState> }
export interface NavigationConfig { label: Words; shows: ListedName[]; statePolicy: Policies<NavigationState> }
export interface NavigationState { expanded: boolean; labelsHidden: boolean }

// ── Page: what you set is on its back layer, what you get is on its front layer. A tab is a page inside it
export interface PageSchema { config: PageConfig; state: PageState; statePolicy: PageStatePolicy; computed: PageComputed }
export interface PageConfig {
  like?: string;                                   // the same as the one beside it, but for what is written here
  title?: Words;                                   // left out: that of the item it is the page of
  summary?: Words;
  choices?: Named<ChoiceConfig>;
  filters?: FiltersConfig;
  lists?: Named<ListConfig>;
  data?: Named<From>;                              // single items
  actions?: Named<ActionConfig>;
  tabs?: Named<PageConfig>;
  pages?: Named<PageConfig>;                       // opened from this one
  back?: LayerConfig;
  front?: LayerConfig;
  statePolicy?: PageStatePolicy;
}
export interface PageState { backOpen: boolean; tab: string | null; passed: boolean; stack: string[]; scroll: number }   // passed: a gate's
export type PageStatePolicy = Partial<Policies<PageState>>;
export interface PageComputed { current: boolean }  // the place you are in, the tab you see
export interface LayerSchema { config: LayerConfig }
export interface LayerConfig { title?: Words; shows: ListedName[] }   // its own things, then those of its tab

// ── Choice: a value you set. What it has says what sort it is: options, a range, a hint for words, or none of them: yes or no
export interface ChoiceSchema { config: ChoiceConfig; data: { options?: Option[] }; state: ChoiceState; statePolicy: Policies<ChoiceState> }
export interface ChoiceConfig {
  label?: Words;
  about?: Words;
  hint?: Words;
  options?: Named<Words> | (string | number)[];
  option?: Words;                                  // what each is called, where they are a list: '$option'
  several?: boolean;
  range?: [number, number | Path];
  step?: number;
  data?: From;                                     // its options come from the backend
  statePolicy: { value: StatePolicy<Value> };
}
export interface Option { value: string; label: string }
export interface ChoiceState { value: Value; typed: Value }   // typed: what you are entering and haven't applied

// ── Filters: choices the backend writes. Each has the contract of a choice
export interface FiltersSchema { config: FiltersConfig; data: { choices: FilterData[] }; computed: { narrowing: number } }
export interface FiltersConfig { data: From }
export interface FilterData extends Omit<ChoiceConfig, 'data' | 'statePolicy'> { name: string; default: Value; narrows: boolean }   // narrows: it leaves something out

// ── List
export interface ListSchema { config: ListConfig; data: ListData }
export interface ListConfig {
  title?: Words;
  data: From;
  empty?: Words;
  offers?: ListedName;                             // what it offers to do when it is empty
  each?: { press?: string; actions: Named<ActionConfig> };   // what can be done with one here, before what its type says
  groupActions?: Named<ActionConfig>;
  move?: Deed;
}
export interface ListData { status: 'loading' | 'ready' | 'failed' | 'offline'; items: ItemData[]; total: number; groups?: GroupData[] }
export interface GroupData { title: string; count: number; more?: string }

// ── Item: a song, an album, a person. Which types there are is the app's to say
export interface ItemSchema { config: TypeConfig; data: ItemData; state: { subscribed?: boolean }; statePolicy: Policies<{ subscribed?: boolean }>; computed: ItemComputed }
export interface TypeConfig {
  like?: TypeName;
  fields?: { [field: string]: FieldKind };
  links?: Named<{ to: TypeName; label: Words }>;
  press?: string;                                  // the action pressing it does. Left out, or not there: it opens its page
  actions?: Named<ActionConfig>;
  playing?: string[];                              // what of the player goes with it, in order
  page?: PageConfig;
  statePolicy?: { [value: string]: StatePolicy<boolean> };
}
export interface ItemData { type: TypeName; id: string; title: string; [field: string]: unknown }
export interface ItemComputed { current: boolean; queued: 'nothing' | 'some' | 'all' }   // nothing: the queue is empty. some: not all of it is in there

// ── Action
export interface ActionSchema { config: ActionConfig }
export interface ActionConfig { label: Words; short?: Words; asks?: { title: Words; text: Words; confirm: Words }; does: Deed }
export type Deed =
  | ({ do: VerbName; with?: Given } & After)       // the player's
  | ({ send: SendName; with?: Given } & After)     // the backend's
  | ({ copyLink: Path } & After)
  | { set: Given } | { toggle: string }
  | { open: string; set?: Given } | { back: true };
export interface After { done?: Message; failed?: Message }
export interface Message { say: Words; offers?: ActionConfig; undo?: Deed }

// ── Player
export interface PlayerSchema { config: PlayerConfig; data: { current: ItemData }; state: PlayerState; statePolicy: Partial<Policies<PlayerState>>; computed: { playing: boolean; minutesLeft: number } }
export interface PlayerConfig {
  nothing: { type: TypeName; title: Words };       // what `current` is while nothing plays
  choices: Named<ChoiceConfig>;
  actions: Named<ActionConfig>;
  statePolicy: Partial<Policies<PlayerState>>;
  opensIn: string;                                 // the place where what you open from it goes
  page: PageConfig;
}
export interface PlayerState { open: boolean; stack: string[]; queue: ItemData[]; index: number }

// ── Source: where the backend has something
export interface SourceConfig { path: string | string[]; gives: TypeName[] | 'filters' | 'options' }

// ── what they share
export type Named<T> = { [name: string]: T };
export type Path = `$${string}`;
export type Words = TextId | Path | { text: TextId; args?: Given };
export type Value = string | number | boolean | string[] | number[] | null;
export type Given = { [name: string]: Value | Path };
export interface From { from: SourceName; with?: string[] }   // with: what it is asked with, each by its name
export interface StatePolicy<T> { default?: T | Path; waits?: true; inHistory?: true; reactions?: Reaction<T>[] }
export interface Reaction<T> { on: Happening; set: T | 'default' | 'toggle' }
export type Happening = 'leave' | 'open' | 'scrollDown' | 'scrollUp' | 'anything' | { again: string } | { change: string } | { type: string };
export type Policies<S> = { [V in keyof S]: StatePolicy<S[V]> };

// ── the contract, one rule for every object: config, data, state and computed, whole, and a way to set each state.
//    Every value comes answered: words as a string, a path as what is there, a name as the object it names, a deed as something to call.
export interface Objects {                         // which object stands under which name
  choices: ChoiceSchema; filters: FiltersSchema; lists: ListSchema; actions: ActionSchema; groupActions: ActionSchema; tabs: PageSchema; pages: PageSchema;
  places: PageSchema; over: PageSchema; gates: PageSchema; page: PageSchema; back: LayerSchema; front: LayerSchema; navigation: NavigationSchema; player: PlayerSchema;
  items: ItemSchema; current: ItemSchema;
}
interface Schema { config?: object; data?: object; state?: object; statePolicy?: object; computed?: object }
type Part<S, K extends string> = S extends Record<K, infer P> ? P : {};
type Whole<S> = Omit<Part<S, 'config'>, 'data' | 'statePolicy' | 'like' | keyof Part<S, 'data'>> & Part<S, 'data'> & Part<S, 'state'> & Part<S, 'computed'>;
export type Contract<S extends Schema> = { [K in keyof Whole<S>]: Answered<K, Whole<S>[K]> } & { set: { [V in keyof Part<S, 'state'>]: (to: Part<S, 'state'>[V]) => void } };
type Answered<K, T> = K extends keyof Objects ? (NonNullable<T> extends unknown[] ? Contract<Objects[K]>[] : string extends keyof NonNullable<T> ? Named<Contract<Objects[K]>> : Contract<Objects[K]>) | Extract<T, undefined>
  : K extends 'shows' ? Shown[] : K extends 'offers' ? Contract<ActionSchema> | undefined : K extends 'does' | 'move' ? (() => void) | Extract<T, undefined> : Answer<T>;
type Answer<T> = { text: TextId } extends T ? string | Extract<T, undefined> : Exclude<T, Path>;
export type Shown = Contract<ChoiceSchema> | Contract<FiltersSchema> | Contract<ListSchema> | Contract<ActionSchema> | Contract<ItemSchema> | Contract<PageSchema>;
