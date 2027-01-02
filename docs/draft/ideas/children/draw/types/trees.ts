// What is drawn, as trees (the form library/ was drawn from). A component of design/ is a tree of basic pieces. One of the app is a
// tree of components, and says what each takes of the app. A place for other components is something a component is given, like any other.
import type { Things, Shared } from './schemas';
import type { PropsOf, ChildrenOf, Intents } from './check';
import type { DesignComponents, IconName, TextId } from './components';
import type { AppComponents, Names } from './app-components';
type D = DesignComponents;

// ═══ 1. values ═══
/** What a tree can name: $ what it is given · @ its look · % its status · # how many a place holds. */
export interface Scope { props: object; look: string; places: string; around: string }
type PropName<S extends Scope> = keyof S['props'] & string;
export type Ref<S extends Scope> = `$${PropName<S>}` | `$${PropName<S>}.${string}` | `@${S['look']}` | `$each` | `$each.${string}` | S['around'];
type Status = '%selected' | '%checked' | '%pressed' | '%current' | '%dragged' | '%first' | '%last';
type Yes<S extends Scope> = Ref<S> | Status | `#${S['places']}` | `${Ref<S>}=${string}` | `${Ref<S>}>0` | `#${S['places']}>@${S['look']}`;
export type Test<S extends Scope> = Yes<S> | `!${Yes<S>}` | { all: Test<S>[] } | { any: Test<S>[] } | { env: 'layout' | 'touch' | 'dir'; is: string | boolean };
export type Value<S extends Scope> = number | boolean | null | Ref<S> | Status
  | { if: Test<S>; then: Value<S>; else?: Value<S> } | { sum: Value<S>[] } | { minus: Value<S> } | { percent: Value<S> } | { share: Value<S> }                       // percent: of 100 · share: of 1, as how far something is begun
  | { by: Ref<S>; is: Record<string, Value<S>> } | { nth: Ref<S> }
  | { from: Value<S>; to: Value<S>; at: Ref<S> };                     // between two, by how far something is: a bar that shrinks as you scroll
export type Words<S extends Scope> = PlainWords<S> | { if: Test<S>; then: Words<S>; else: Words<S> } | { by: Ref<S>; is: Record<string, Words<S>> };
export type Icon<S extends Scope> = IconName | Ref<S> | { if: Test<S>; then: Icon<S>; else: Icon<S> } | { by: Ref<S>; is: Record<string, Icon<S>> };
type PlainWords<S extends Scope> = { [K in PropName<S>]: string extends NonNullable<S['props'][K & keyof S['props']]> ? `$${K}` : never }[PropName<S>] | `$${string}.${string}` | '$each' | { words: TextId };

// ═══ 2. the basic pieces: all a platform draws ═══
export interface Placed<S extends Scope> {        // what whoever places a piece or component may say of it
  if?: Test<S>; at?: { top?: Value<S>; bottom?: Value<S>; start?: Value<S>; end?: Value<S> };
  grow?: number; shrink?: boolean; width?: Value<S>; height?: Value<S> | 'line' | 'full'; opacity?: Value<S>; sticky?: boolean; padX?: Value<S>;
}
export interface Styled<S extends Scope> extends Placed<S> {
  name?: string;                                  // animations know it by this: '<component>.<name>'. One piece, one name: nothing wrapped around it
  reports?: 'panel';                              // core asks for its height once it is drawn: the only thing measured for core
  minWidth?: Value<S>; minHeight?: Value<S>; aspect?: Value<S>; margin?: Value<S>; pad?: Value<S>; padY?: Value<S>; padStart?: Value<S>; padEnd?: Value<S>; padTop?: Value<S>; padBottom?: Value<S>;
  gap?: Value<S>; align?: 'start' | 'center' | 'end'; justify?: 'start' | 'center' | 'end' | { if: Test<S>; then: 'start' | 'end'; else: 'start' | 'end' }; wrap?: boolean;
  fill?: Value<S>; radius?: Value<S> | Value<S>[]; edge?: Value<S>; shadow?: Value<S>; clip?: boolean; scale?: Value<S>; grey?: boolean;
  color?: Value<S>; font?: Value<S>; size?: Value<S>; weight?: Value<S>; spacing?: Value<S>; line?: Value<S>; figures?: Value<S>; alignText?: Value<S> | 'center';   // for all words in it
  press?: string; shows?: 'press';                // what it reports when pressed · the piece that answers the finger, if not all of it
  feels?: keyof D; keys?: false;                  // whose look a press has, where it isn't the component's own · false: not reached by keyboard, as something in it does the same
  inert?: Test<S>; reads?: Value<S>;              // seen, but nothing in it answers · the way it runs, where that isn't the language's
  scroll?: 'x' | 'y'; keepsInView?: 'selected' | 'current'; fits?: boolean;
  role?: 'heading' | 'dialog' | 'status' | 'hidden'; label?: Words<S>;
}
export type Piece<S extends Scope> = Styled<S> & (
  | { row: Tree<S>[] } | { column: Tree<S>[] } | { stack: Tree<S>[] } | { grid: Tree<S>[]; columnMax: Value<S>; inside?: Value<S> } | { box: [] }
  | { text: Words<S>; lines?: Value<S>; orElse?: Words<S> } | { image: Ref<S> } | { icon: Ref<S>; filled?: Value<S>; turned?: Value<S> }
  | { field: Ref<S>; hint?: Words<S>; hintColor?: Value<S> } | { slider: Ref<S>; max: Value<S> });
export type PieceName = 'row' | 'column' | 'stack' | 'grid' | 'box' | 'text' | 'image' | 'icon' | 'field' | 'slider';

// ═══ 3. a component of design/: its tree ═══
export type Tree<S extends Scope> = Piece<S> | SlotNode<S> | EachNode<S> | InnerNode<S>;
/** Where what it was given goes. wear: a look it gives them · give: something more they are told. */
export type SlotNode<S extends Scope> = { slot: S['places'] } & Placed<S> & { first?: Value<S>; wear?: Record<string, Value<S>>; give?: Record<string, Value<S>> };
export type EachNode<S extends Scope> = { each: Ref<S> } & Piece<S>;
/** Another component of design/, drawn inside this one. look: which of its own parts gives the look. */
export type Inner<S extends Scope, C extends keyof D> = { use: C; look?: string } & Placed<S> & { [K in keyof D[C]['props']]?: Value<S> };
export type InnerNode<S extends Scope> = { [C in keyof D]: Inner<S, C> }[keyof D];
export interface DesignScope<C extends keyof D> extends Scope { props: D[C]['props']; look: D[C]['look']; places: D[C]['slots']; around: never }
export type ComponentTree<C extends keyof D> = Tree<DesignScope<C>> | Tree<DesignScope<C>>[];   // several: the first whose `if` holds

// ═══ 4. one of the app's components: the composition ═══
type NameOf<T> = T extends { config: { name: string; kind: string } } ? { name: string; icon: IconName } : {};   // icon: what the composition's icon list gives its name
type AroundThings = Things & Shared;
export interface ThingScope<T> extends Scope { props: PropsOf<T> & NameOf<T>; look: never; places: never; around: { [K in keyof AroundThings]: `$${K}.${keyof PropsOf<AroundThings[K]> & string}` }[keyof AroundThings] }
type Needed<P> = { [K in keyof P]-?: {} extends Pick<P, K> ? never : K }[keyof P];
// what a component is given, by what it says it is: an icon, words, or a value
type Takes<T, K, V> = K extends 'icon' | 'trailing' ? Icon<ThingScope<T>> : string extends NonNullable<V> ? Words<ThingScope<T>> : Value<ThingScope<T>>;
/** One component in the app's tree. What has the same name on both sides connects by itself; the rest is written. T: the thing it takes from. */
export type Use<T, C extends keyof D, Given extends string = never> = { use: C; if?: Test<ThingScope<T>>; label?: Words<ThingScope<T>> } & D[C]['settings']
  & { [K in Exclude<Needed<D[C]['props']>, keyof ThingScope<T>['props'] | Given>]: Takes<T, K, D[C]['props'][K]> }
  & { [K in keyof D[C]['props']]?: Takes<T, K, D[C]['props'][K]> }
  & { [K in D[C]['slots']]?: Fill | Fill[] } & { [K in D[C]['events']]?: Intents<T> | AroundIntents };
/** An intent of something around it: 'sheetLayer.openLayer'. */
type AroundIntents = { [K in keyof AroundThings]: `${K}.${Intents<AroundThings[K]>}` }[keyof AroundThings];
/** with: a child this component draws itself, no slot. Each value is read from the CHILD's contract, so $ is the child here. */
export type With<Kid, C extends keyof D> = { [K in keyof D[C]['props']]?: Takes<Kid, K, D[C]['props'][K]> } & { [K in D[C]['events']]?: Intents<Kid> };
/** What the child's contract has and nobody said where to put: every one is an error if contracts are mandatory. */
export type LeftOut<Kid, Said extends string> = Exclude<(keyof PropsOf<Kid> | keyof ChildrenOf<Kid> | Intents<Kid>) & string, Said>;
/** What goes in a place: a component, or one of the app's own by name. from: the child, or the thing of that name on the page, it takes
 *  from (left out: the same thing) · each: every one of a list, or with `only` these · left: those with no place elsewhere. */
export type Fill = keyof AppComponents | ({ from?: string; each?: string; only?: string[]; left?: true; but?: Record<string, Fill> } & { use: keyof D | keyof AppComponents });
/** What `from` and `each` reach: a child of the thing, else what the page's config calls so. */
export type Reach<T, K extends string> = K extends keyof ChildrenOf<T> ? ChildrenOf<T>[K] : K extends keyof Names ? Names[K] : { no: K };
/** The composition. A component of the app: the thing it is for, and its tree. */
export interface Composition { icons: Record<string, IconName | Record<string, IconName>>; components: Record<string, { for: keyof Things } & { use: keyof D }> }

// ═══ 5. what core and the animations ask of the trees ═══
/** Core places bars, rows and the rail before anything is drawn, so it asks the component that fulfils a thing for its size. Each must say it at its top. */
export interface Sizes { sizeOf(thing: keyof Things, page: string, side: 'width' | 'height'): number }
/** The things core places, so whose components must say their height (around.mjs and check-trees.mjs hold them to it). */
export type PlacedByCore = 'header' | 'frontHeader' | 'peek' | 'navigation';
/** Whether a component for A can draw what is at H: H is an A, or (a page, a layer) A is one of what H may be. */
export type Suits<A, H> = [H] extends [A] ? true : [A] extends [H] ? true : [H] extends [{ contract: infer X }] ? (A extends { contract: infer Y } ? ([X] extends [Y] ? ([Y] extends [X] ? true : false) : false) : false) : false;
