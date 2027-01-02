// The API, in the shape “an object names what it has”. app.json is checked against this (check.mjs); made.ts has the names this app gives.
//
// Every object has the same division: config (you write it), data (the backend's), state (what can change), statePolicy (how each of those
// changes), computed (core works it out) and contract (what an app component is given, whole, and what it may ask for).
// In app.json `data` says where the data comes from, and `statePolicy` has one entry for each value of the state.
import type { TextId, ChoiceName, FieldName, ListName, ActionName, PageName, TypeName, SourceName, ShownName, VerbName, FieldType } from './made';

// ── App: holds everything else
export interface AppSchema { config: AppConfig; state: {}; contract: AppContract }
export interface AppConfig {
  title: Words;
  choices: { [C in ChoiceName]?: ChoiceConfig };        // what is set for the whole app: where you are, the theme
  navigation: NavigationConfig;
  first: { [P in PageName]?: ChoiceName };              // a page that comes before all else, until that is true
  over: PageName[];                                     // pages that open over the others
  everyPage: { statePolicy: PageStatePolicy };
  pages: { [P in PageName]: PageConfig };
  player: PlayerConfig;
  types: { [T in TypeName]: TypeConfig };
  sources: { [S in SourceName]: { path: string | string[] } };
  addresses: { [P in PageName]?: { path: string; keeps?: (ChoiceName | FieldName | 'filters')[] } };
  shortcuts: { [keys: string]: Step };
  languages: { [id: string]: 'ltr' | 'rtl' };
}
export interface AppContract { title: string; choices: Named<ChoiceContract>; navigation: NavigationContract; page: PageContract; over: PageContract[]; player: PlayerContract; notice: NoticeContract | null }

// ── Navigation: how you get around
export interface NavigationSchema { config: NavigationConfig; state: NavigationState; statePolicy: NavigationStatePolicy; contract: NavigationContract }
export interface NavigationConfig { shows: ShownName[]; statePolicy: NavigationStatePolicy }
export interface NavigationState { expanded: boolean; labelsHidden: boolean }
export type NavigationStatePolicy = Policies<NavigationState>;
export interface NavigationContract extends NavigationState { shows: Shown[]; toggle(): void }

// ── Page: what you have open
export interface PageSchema { config: PageConfig; data: PageData; state: PageState; statePolicy: PageStatePolicy; contract: PageContract }
export interface PageConfig extends Has {
  title?: Words;                                        // left out: that of what it is about
  summary?: Words;
  about?: TypeName[];                                   // it is the page of one of these
  back?: LayerConfig;                                   // the back layer: where you say what you want to see
  front?: LayerConfig;                                  // the front layer: what you see
  shows?: ShownName[];                                  // a page without layers
  statePolicy?: PageStatePolicy;                        // comes on top of everyPage's
}
export interface Has {                                  // what an object can have, each by its name
  choices?: { [C in ChoiceName]?: ChoiceConfig };
  filters?: FiltersConfig;
  fields?: { [F in FieldName]?: FieldConfig };
  lists?: { [L in ListName]?: ListConfig };
  actions?: { [A in ActionName]?: ActionConfig };
}
export interface LayerConfig { title?: Words; shows: ShownName[] }
export interface PageData { about?: ItemData }
export interface PageState { open: boolean; scroll: number }      // open: the back layer is revealed
export type PageStatePolicy = Partial<Policies<PageState>>;
export interface PageContract extends PageState {
  title: string; summary?: string; about?: ItemContract;
  back?: LayerContract; front?: LayerContract; shows?: Shown[];
  toggleOpen(): void; scrollTo(top: number): void; goBack(): void;
}
export interface LayerContract { title?: string; shows: Shown[] }

// ── Choice: something you set. With options: one of them. With a range: a number. With neither: yes or no
export interface ChoiceSchema { config: ChoiceConfig; data: ChoiceData; state: ChoiceState; statePolicy: ChoiceStatePolicy; contract: ChoiceContract }
export interface ChoiceConfig {
  label?: Words;
  about?: Words;
  options?: { [value: string]: Words };
  range?: [number, number | Path];
  step?: number;
  data?: From;                                          // the options come from the backend
  statePolicy: ChoiceStatePolicy;
}
export interface ChoiceData { options: OptionData[] }
export interface OptionData { value: string; label: string }
export interface ChoiceState { value: string | number | boolean }
export type ChoiceStatePolicy = Policies<ChoiceState>;
export interface ChoiceContract extends ChoiceState {
  name: string; label?: string; about?: string; options?: (OptionData & { selected: boolean })[]; range?: [number, number]; step?: number;
  pick(value: ChoiceState['value']): void;
}

// ── Filters: which there are is the backend's, what is picked is state
export interface FiltersSchema { config: FiltersConfig; data: FiltersData; state: FiltersState; statePolicy: FiltersStatePolicy; computed: FiltersComputed; contract: FiltersContract }
export interface FiltersConfig { data: From; statePolicy: FiltersStatePolicy }
export interface FiltersData { filters: FilterData[] }
export interface FilterData {
  name: string;
  label: string;
  options?: OptionData[];
  several?: boolean;                                    // any number of them
  range?: [number, number] | [string, string];          // from one to another: numbers or days
  default: FilterValue;
  narrows: boolean;                                     // it leaves something out (a sort order doesn't)
}
export type FilterValue = string | string[] | boolean | [number, number] | [string, string];
export interface FiltersState { picked: { [filter: string]: FilterValue } }   // only what differs from its default
export type FiltersStatePolicy = Policies<FiltersState>;
export interface FiltersComputed { narrowing: number }  // how many leave something out now
export interface FiltersContract extends FiltersComputed { filters: FilterContract[]; clear(): void }
export interface FilterContract extends FilterData { value: FilterValue; pick(value: FilterValue): void }

// ── Field: words you type
export interface FieldSchema { config: FieldConfig; data: FieldData; state: FieldState; statePolicy: FieldStatePolicy; contract: FieldContract }
export interface FieldConfig { hint: Words; label?: Words; data?: From; statePolicy: FieldStatePolicy }   // data: what it suggests, and label: what those are called
export interface FieldData { options: OptionData[] }
export interface FieldState { typed: string; value: string }   // value: what was last entered
export type FieldStatePolicy = Pick<Policies<FieldState>, 'value'>;
export interface FieldContract extends FieldState { name: string; hint: string; label?: string; options?: OptionData[]; type(words: string): void; enter(words?: string): void }

// ── List: songs, albums, shelves, lyrics
export interface ListSchema { config: ListConfig; data: ListData; state: {}; contract: ListContract }
export interface ListConfig {
  title?: Words;
  empty?: Words;                                        // what it says when it has nothing
  offers?: Offer;                                       // and what it offers then
  move?: Step;                                          // what moving one of them does
  data: From;
}
export interface ListData { status: 'loading' | 'ready' | 'error' | 'offline'; items: ItemData[]; total: number; groups?: GroupData[] }
export interface GroupData { title: string; count: number; more?: { [choice: string]: string } }   // more: what to set to see the rest
export interface ListContract { name: string; title?: string; empty?: string; offers?: ActionContract; status: ListData['status']; items: ItemContract[]; total: number; groups?: GroupData[]; reload(): void; move?(from: number, to: number): void }

// ── Item: a song, an album, a person. Which types there are is this app's: types in app.json
export interface ItemSchema { config: TypeConfig; data: ItemData; state: ItemState; statePolicy: ItemStatePolicy; contract: ItemContract }
export interface TypeConfig {
  like?: TypeName;
  fields?: { [name: string]: FieldType };               // '?': not always there, '[song]': several
  links?: { [name: string]: { to: TypeName; label: Words } };
  opens?: PageName;
  press?: ActionName;                                   // what pressing it does; left out: it opens its page
  actions?: { [A in ActionName]?: ActionConfig };
  statePolicy?: ItemStatePolicy;
}
export interface ItemData { type: TypeName; id: string; title: string; can: ActionName[]; [field: string]: unknown }   // can: what the backend lets you do with it now
export interface ItemState { [name: string]: boolean }  // what you keep of it: subscribed
export type ItemStatePolicy = Policies<ItemState>;
export interface ItemContract { type: TypeName; title: string; [field: string]: unknown; current: boolean; links: Named<ActionContract>; actions: Named<ActionContract>; press(): void }

// ── Action: something you can do. One that can't be done now, or would change nothing, isn't there
export interface ActionSchema { config: ActionConfig; contract: ActionContract }
export interface ActionConfig { label: Words; does: Step; asks?: { title: Words; body?: Words; yes: Words } }
export interface ActionContract { name: string; label: string; do(): void }
export type Step =
  | ({ do: `player.${VerbName}` | `device.${VerbName}`; with?: Given } & After)
  | ({ send: string; with?: Given } & After)
  | { set: Given } | { toggle: string } | { open: PageName } | { back: true }
  | { say: Words; offers?: Offer };
export interface After { done?: Step; failed?: Step }
export type Offer = `${string}.${string}` | ActionConfig; // an action or an option by its name, or one written here

// ── Player: this app's own object. What it does is code of the app, not of core
export interface PlayerSchema { config: PlayerConfig; data: PlayerData; state: PlayerState; statePolicy: {}; computed: PlayerComputed; contract: PlayerContract }
export interface PlayerConfig extends Pick<Has, 'choices' | 'actions'> { title: Words; shows: ShownName[] }
export interface PlayerData { current: ItemData | null }
export interface PlayerState { playing: boolean; queue: ItemData[]; index: number }
export interface PlayerComputed { minutesLeft: number }
export interface PlayerContract extends PlayerComputed { title: string; playing: boolean; current: ItemContract | null; shows: Shown[] }

// ── Notice: the app says or asks something. It is written in the action it comes from
export interface NoticeContract { title: string; body?: string; yes?: string; offers?: ActionContract; close(): void }

// ── what they share
export type Policies<State> = { [V in keyof State]: StatePolicy<State[V]> };
export interface StatePolicy<T> { default?: T | Path; reactions?: Reaction<T>[]; scope?: ChoiceName }   // scope: a value of its own for each value of that choice
export interface Reaction<T> { on: Happening; set: T | 'toggle' }
export type Happening = 'leave' | 'open' | 'back' | 'change' | 'scrollUp' | 'scrollDown' | 'scrollTop' | { change: ChoiceName | FieldName | `${FieldName}.typed` } | { again: ChoiceName } | { enter: FieldName };
export interface From { from: SourceName; with?: Given }
export type Given = { [name: string]: Value };
export type Value = string | number | boolean | Path;
export type Path = `$${string}`;                        // a name: looked up in this object, then in those around it
export type Words = TextId | Path | { text: TextId; args?: Given };
export type Named<T> = { [name: string]: T };
export type Shown = ChoiceContract | FiltersContract | FieldContract | ListContract | ActionContract | ItemContract | PageContract | PlayerContract;
