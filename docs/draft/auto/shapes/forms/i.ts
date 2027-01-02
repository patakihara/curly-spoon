// (i) THE ENTITY IS WRITTEN, THE CONTRACT FOLLOWS. Nobody writes a contract, a state policy type or the JSON's type.
import type { Words, Action, StatePolicy, Spec, Opt, Region, Badge, Value, Want, Same } from './common'; import { ok } from './common';
// ── the rules, once ──
/** A value that changes, and what may ask for it. Who needs it gets the asking too. */
export interface State<T, Asks extends string = never> { state: T; asks: Asks }
type Thing = { is: string };
type IsThing<V> = NonNullable<V> extends Thing | Thing[] ? true : false;
type IsAsk<V> = NonNullable<V> extends Action ? (Action extends NonNullable<V> ? true : false) : false;
type Answer<V> = [V] extends [State<infer T, string>] ? T : [Words] extends [V] ? Exclude<V, Words> | string : V;
type Over<A, B> = Omit<A, keyof B> & B;                                   // the same name again: the later part answers
type Part<T, K extends string> = T extends { [P in K]: infer V } ? V : {};
type All<T> = Over<Over<Over<Over<Part<T, 'needs'>, Part<T, 'config'>>, Part<T, 'data'>>, Part<T, 'state'>>, Part<T, 'computed'>>;
type Name<V> = NonNullable<V> extends (infer I)[] ? (I extends Thing ? `${I['is']}[]` : never) : NonNullable<V> extends Thing ? NonNullable<V>['is'] : never;
type Asks<V> = V extends State<unknown, infer A> ? A : never;
export type ContractOf<T, F = All<T>> = {
  props: { [K in keyof F as IsThing<F[K]> extends true ? never : IsAsk<F[K]> extends true ? never : K]: Answer<F[K]> };
  children: { [K in keyof F as IsThing<F[K]> extends true ? K : never]: Name<F[K]> };
  intents: { [K in keyof F]-?: IsAsk<F[K]> extends true ? K : Asks<NonNullable<F[K]>> }[keyof F] | Asks<Part<T, 'core'>[keyof Part<T, 'core'>]>;
};
type States<T> = Part<T, 'state'> & { [K in keyof Part<T, 'core'> as Part<T, 'core'>[K] extends State<unknown, string> ? K : never]: Part<T, 'core'>[K] };
export type PolicyOf<T> = { [K in keyof States<T>]: States<T>[K] extends State<infer V, string> ? StatePolicy<V> : never };
type Written<V> = V extends (infer I)[] ? Written<I>[] : V extends Thing ? JsonOf<V> : V;
export type JsonOf<T> = { [K in keyof Part<T, 'config'>]: Written<Part<T, 'config'>[K]> };
// ── the things ──
interface Named extends Thing { is: 'named' } interface Detail extends Thing { is: 'detail' } interface Button extends Thing { is: 'button' } interface ControlRow extends Thing { is: 'controlRow' } interface ControlMore extends Thing { is: 'controlMore' }
//§
interface FrontHeader { is: 'frontHeader';
  config: { title: Words; items: Named[]                    /*+field*/ };
  needs: { expanded: BackLayer['state']['expanded'] } }                                          //+around
interface Header { is: 'header';
  config: { items: Named[]; detail?: Detail };
  needs: { title?: Words; progress: State<number, 'scroll'> } }
interface BackLayer { is: 'backLayer';
  config: { header: Header; actions?: Button[]; controls?: ControlRow[]; panel?: ControlRow[]; panelActions?: Button[]   /*+child*/ };
  state: { expanded: State<boolean, 'toggleExpanded'>; headerHidden: State<boolean>            /*+state*/ };
  computed: { regions: Region[]; more?: ControlMore };
  core: { openMore: State<string[]>; scroll: State<number, 'scroll'> } }   // never crosses
interface Item { is: 'item';
  data: { title: Words; subtitle?: Words; image?: string; shape?: string; number?: number; done?: boolean; progress?: number; dimmed?: boolean; past?: boolean; note?: boolean; badge?: { icon: string; label: Words }; dot?: Words; entries?: Item[] };
  needs: { action: Action; more?: Button; actions?: Button[]; move?: Button };
  computed: { current: boolean; ahead: boolean; placeholder: boolean; badge?: Badge };
  core: { id: string; opens: unknown; at?: number; movable?: boolean } }
interface ParamControl { is: 'paramControl';
  computed: Spec & { value: State<Value, 'setParams' | 'toggleParam' | 'applyParams' | 'discardParams'>; summary: string; pending: boolean; options: Opt[] };
  core: { bind: string } }
//§rating
interface Rating { is: 'rating';
  config: { label: Words; max: number };
  computed: { value: State<number | null, 'rate'> };
  core: { of: string } }
//§
ok<Same<ContractOf<FrontHeader>['props'], Want['frontHeader']['props']>>(); ok<Same<ContractOf<FrontHeader>['children'], Want['frontHeader']['children']>>(); ok<Same<ContractOf<FrontHeader>['intents'], Want['frontHeader']['intents']>>();
ok<Same<ContractOf<Header>['props'], Want['header']['props']>>(); ok<Same<ContractOf<Header>['children'], Want['header']['children']>>(); ok<Same<ContractOf<Header>['intents'], 'scroll'>>();
ok<Same<ContractOf<BackLayer>['props'], Want['backLayer']['props']>>(); ok<Same<ContractOf<BackLayer>['children'], Want['backLayer']['children']>>(); ok<Same<ContractOf<BackLayer>['intents'], Want['backLayer']['intents']>>();
ok<Same<ContractOf<Item>['props'], Want['item']['props']>>(); ok<Same<ContractOf<Item>['children'], Want['item']['children']>>(); ok<Same<ContractOf<Item>['intents'], 'action'>>();
ok<Same<ContractOf<ParamControl>['props'], Want['paramControl']['props']>>(); ok<Same<ContractOf<ParamControl>['intents'], Want['paramControl']['intents']>>();
ok<Same<ContractOf<Rating>['props'], Want['rating']['props']>>(); ok<Same<ContractOf<Rating>['intents'], 'rate'>>();
// what else follows
const policy: PolicyOf<BackLayer> = { expanded: { default: false }, headerHidden: { default: false }, openMore: { default: [] }, scroll: { default: 0 } };
const json: JsonOf<Rating> = { label: 'Your rating', max: 5 };
// @ts-expect-error a state without its policy
const p2: PolicyOf<BackLayer> = { expanded: { default: false }, headerHidden: { default: false }, openMore: { default: [] } };
// @ts-expect-error what only core works out can't be written
const j2: JsonOf<Rating> = { label: 'Your rating', max: 5, value: 3 };
