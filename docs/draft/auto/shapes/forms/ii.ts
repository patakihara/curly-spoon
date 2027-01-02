// (ii) THE CONTRACT IS WRITTEN, THE ENTITY MUST SATISFY IT. As an interface and the class that implements it.
import type { Words, Action, StatePolicy, Spec, Opt, Region, Badge, Value, Want, Same } from './common'; import { ok } from './common';
// ── the check, once ──
type Answer<V> = [Words] extends [V] ? Exclude<V, Words> | string : V;
type Part<T, K extends string> = T extends { [P in K]: infer V } ? V : {};
type Over<A, B> = Omit<A, keyof B> & B;
type All<T> = Over<Over<Over<Over<Part<T, 'needs'>, Part<T, 'config'>>, Part<T, 'data'>>, Part<T, 'state'>>, Part<T, 'computed'>>;
type Lacks<T, C extends { props: object; children: object }> = { [K in keyof (C['props'] & C['children'])]-?: K extends keyof All<T> ? (K extends keyof C['props'] ? ([Answer<All<T>[K]>] extends [C['props'][K]] ? never : K) : never) : K }[keyof (C['props'] & C['children'])];
type Holds<T, C extends { props: object; children: object }> = [Lacks<T, C>] extends [never] ? true : false;
type PolicyFits<S, P> = { [K in keyof S]: StatePolicy<S[K]> } extends P ? (keyof S extends keyof P ? true : false) : false;
type Named = { is: 'named' }; type Detail = { is: 'detail' }; type Button = { is: 'button' }; type ControlRow = { is: 'controlRow' };
//§
interface FrontHeaderContract { props: { title: string; expanded: boolean /*+field*/ }; children: { items: 'named[]' }; intents: 'toggleExpanded' }
interface FrontHeader { config: { title: Words; items: Named[] /*+field*/ }; needs: { expanded: boolean } }
interface HeaderContract { props: { title?: string; progress: number }; children: { items: 'named[]'; detail?: 'detail' }; intents: 'scroll' }
interface Header { config: { items: Named[]; detail?: Detail }; needs: { title?: Words; progress: number } }
interface BackLayerContract { props: { expanded: boolean; headerHidden: boolean; regions: Region[] /*+state*/ };
  children: { header: 'header'; actions?: 'button[]'; controls?: 'controlRow[]'; panel?: 'controlRow[]'; panelActions?: 'button[]'; more?: 'controlMore' /*+child*/ }; intents: 'toggleExpanded' | 'scroll' /*+state*/ }
interface BackLayer { config: { header: Header; actions?: Button[]; controls?: ControlRow[]; panel?: ControlRow[]; panelActions?: Button[] /*+child*/ };
  state: { expanded: boolean; headerHidden: boolean; openMore: string[]; scroll: number /*+state*/ }; statePolicy: BackLayerPolicy;
  computed: { regions: Region[]; more?: { is: 'controlMore' } } }
interface BackLayerPolicy { expanded: StatePolicy<boolean>; headerHidden: StatePolicy<boolean>; openMore: StatePolicy<string[]>; scroll: StatePolicy<number> /*+state*/ }
interface ItemContract { props: { title: string; subtitle?: string; image?: string; shape?: string; number?: number; done?: boolean; progress?: number; dimmed?: boolean; past?: boolean; note?: boolean; current: boolean; ahead: boolean; placeholder: boolean; badge?: Badge; dot?: string };
  children: { entries?: 'item[]'; more?: 'button'; actions?: 'button[]'; move?: 'button' }; intents: 'action' }
interface Item { data: { id: string; title: Words; subtitle?: Words; image?: string; shape?: string; number?: number; done?: boolean; progress?: number; dimmed?: boolean; past?: boolean; note?: boolean; badge?: { icon: string; label: Words }; dot?: Words; entries?: Item[]; opens: unknown; at?: number; movable?: boolean };
  needs: { action: Action; more?: Button; actions?: Button[]; move?: Button }; computed: { current: boolean; ahead: boolean; placeholder: boolean; badge?: Badge } }
interface ParamControlContract { props: { label?: string; placeholder?: string; description?: string; min?: number; max?: number; step?: number; value: Value; summary: string; pending: boolean; options: Opt[] }; children: {}; intents: 'setParams' | 'toggleParam' | 'applyParams' | 'discardParams' }
interface ParamControl { config: { bind: string }; computed: Spec & { value: Value; summary: string; pending: boolean; options: Opt[] } }
//§rating
interface RatingContract { props: { label: string; max: number; value: number | null }; children: {}; intents: 'rate' }
interface Rating { config: { label: Words; max: number; of: string }; computed: { value: number | null } }
//§
ok<Holds<FrontHeader, FrontHeaderContract>>(); ok<Holds<Header, HeaderContract>>(); ok<Holds<BackLayer, BackLayerContract>>(); ok<Holds<Item, ItemContract>>(); ok<Holds<ParamControl, ParamControlContract>>(); ok<Holds<Rating, RatingContract>>();
ok<PolicyFits<BackLayer['state'], BackLayerPolicy>>();
ok<Same<FrontHeaderContract['props'], Want['frontHeader']['props']>>(); ok<Same<BackLayerContract['props'], Want['backLayer']['props']>>(); ok<Same<BackLayerContract['children'], Want['backLayer']['children']>>(); ok<Same<ItemContract['props'], Want['item']['props']>>(); ok<Same<ParamControlContract['props'], Want['paramControl']['props']>>(); ok<Same<RatingContract['props'], Want['rating']['props']>>();
