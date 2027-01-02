// (iii) ONE LIST OF FIELDS, each written once, with the part it is in. The parts (config, state, policy …) and the contract both follow.
import type { Words, Action, StatePolicy, Spec, Opt, Region, Badge, Value, Want, Same } from './common'; import { ok } from './common';
// ── the rules, once ──
interface In<P extends string, V, Asks extends string = never, Shown = V> { in: P; v: V; asks: Asks; shown: Shown }
type Config<V> = In<'config', V>; type Data<V, Shown = V> = In<'data', V, never, Shown>; type State<V, A extends string = never> = In<'state', V, A>; type Computed<V, A extends string = never> = In<'computed', V, A>;
/** never crosses, though it is there */ type Core<F> = { core: F };
type Needs<F> = F extends In<string, infer V, infer A, infer S> ? In<'needs', V, A, S> : never;
type Thing = { is: string };
type Answer<V> = [Words] extends [V] ? Exclude<V, Words> | string : V;
type Crosses<F> = NonNullable<F> extends In<string, unknown, string, unknown> ? true : false;
type Shown<F> = F extends In<string, unknown, string, infer S> ? S : F extends undefined ? undefined : never;
type Kind<F> = NonNullable<Shown<NonNullable<F>>> extends Thing | Thing[] ? 'child' : Action extends NonNullable<Shown<NonNullable<F>>> ? 'ask' : 'prop';
type Name<V> = NonNullable<V> extends (infer I)[] ? (I extends Thing ? `${I['is']}[]` : never) : NonNullable<V> extends Thing ? NonNullable<V>['is'] : never;
type AsksOf<F> = F extends In<string, unknown, infer A, unknown> ? A : F extends Core<In<string, unknown, infer A, unknown>> ? A : never;
export type ContractOf<T> = {
  props: { [K in keyof T as K extends 'is' ? never : Crosses<T[K]> extends true ? (Kind<T[K]> extends 'prop' ? K : never) : never]: Answer<Shown<T[K]>> };
  children: { [K in keyof T as K extends 'is' ? never : Crosses<T[K]> extends true ? (Kind<T[K]> extends 'child' ? K : never) : never]: Name<Shown<NonNullable<T[K]>>> };
  intents: { [K in keyof T]-?: K extends 'is' ? never : Crosses<T[K]> extends true ? (Kind<T[K]> extends 'ask' ? K : AsksOf<NonNullable<T[K]>>) : AsksOf<T[K]> }[keyof T];
};
type Of<F> = F extends Core<infer G> ? G : NonNullable<F>;
export type PartOf<T, P extends string> = { [K in keyof T as Of<T[K]> extends In<P, unknown, string, unknown> ? K : never]: Of<T[K]> extends In<string, infer V, string, unknown> ? V : never };
export type PolicyOf<T> = { [K in keyof PartOf<T, 'state'>]: StatePolicy<PartOf<T, 'state'>[K]> };
type Named = { is: 'named' }; type Detail = { is: 'detail' }; type Button = { is: 'button' }; type ControlRow = { is: 'controlRow' }; type ControlMore = { is: 'controlMore' };
type Each<T, P extends string> = { [K in keyof T]: In<P, T[K]> };
//§
interface FrontHeader { is: 'frontHeader';
  title: Config<Words>; items: Config<Named[]>; /*+field*/
  expanded: Needs<BackLayer['expanded']> }
interface Header { is: 'header';
  items: Config<Named[]>; detail?: Config<Detail>;
  title?: In<'needs', Words>; progress: In<'needs', number, 'scroll'> }
interface BackLayer { is: 'backLayer';
  header: Config<Header>; actions?: Config<Button[]>; controls?: Config<ControlRow[]>; panel?: Config<ControlRow[]>; panelActions?: Config<Button[]>; /*+child*/
  expanded: State<boolean, 'toggleExpanded'>; headerHidden: State<boolean>; openMore: Core<State<string[]>>; scroll: Core<State<number, 'scroll'>>; /*+state*/
  regions: Computed<Region[]>; more?: Computed<ControlMore> }
interface Item { is: 'item'; id: Core<Data<string>>; opens: Core<Data<unknown>>; at: Core<Data<number | undefined>>; movable: Core<Data<boolean | undefined>>;
  title: Data<Words>; subtitle?: Data<Words>; image?: Data<string>; shape?: Data<string>; number?: Data<number>; done?: Data<boolean>; progress?: Data<number>; dimmed?: Data<boolean>; past?: Data<boolean>; note?: Data<boolean>; dot?: Data<Words>; entries?: Data<Item[]>;
  badge?: Data<{ icon: string; label: Words }, Badge>;          // one name in two parts can't be written twice: as it comes, and as it is shown
  action: In<'needs', Action>; more?: In<'needs', Button>; actions?: In<'needs', Button[]>; move?: In<'needs', Button>;
  current: Computed<boolean>; ahead: Computed<boolean>; placeholder: Computed<boolean> }
interface ParamControl extends Each<Spec, 'computed'> { is: 'paramControl'; bind: Core<Config<string>>;
  value: Computed<Value, 'setParams' | 'toggleParam' | 'applyParams' | 'discardParams'>; summary: Computed<string>; pending: Computed<boolean>; options: Computed<Opt[]> }
//§rating
interface Rating { is: 'rating';
  label: Config<Words>; max: Config<number>; value: Computed<number | null, 'rate'>; of: Core<Config<string>> }
//§
ok<Same<ContractOf<FrontHeader>['props'], Want['frontHeader']['props']>>(); ok<Same<ContractOf<FrontHeader>['children'], Want['frontHeader']['children']>>(); ok<Same<ContractOf<FrontHeader>['intents'], Want['frontHeader']['intents']>>();
ok<Same<ContractOf<Header>['props'], Want['header']['props']>>(); ok<Same<ContractOf<Header>['children'], Want['header']['children']>>(); ok<Same<ContractOf<Header>['intents'], 'scroll'>>();
ok<Same<ContractOf<BackLayer>['props'], Want['backLayer']['props']>>(); ok<Same<ContractOf<BackLayer>['children'], Want['backLayer']['children']>>(); ok<Same<ContractOf<BackLayer>['intents'], Want['backLayer']['intents']>>();
ok<Same<ContractOf<Item>['props'], Want['item']['props']>>(); ok<Same<ContractOf<Item>['children'], Want['item']['children']>>(); ok<Same<ContractOf<Item>['intents'], 'action'>>();
ok<Same<ContractOf<ParamControl>['props'], Want['paramControl']['props']>>(); ok<Same<ContractOf<ParamControl>['intents'], Want['paramControl']['intents']>>();
ok<Same<ContractOf<Rating>['props'], Want['rating']['props']>>(); ok<Same<ContractOf<Rating>['intents'], 'rate'>>();
const policy: PolicyOf<BackLayer> = { expanded: { default: false }, headerHidden: { default: false }, openMore: { default: [] }, scroll: { default: 0 } };
