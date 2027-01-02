// (iv) THE CONTRACT FOLLOWS FROM THE COMPONENTS. What the hires of a thing take, together, is its contract; the entity must have it. (Relay's way)
import type { Words, Action, StatePolicy, Spec, Opt, Region, Badge, Value, Want, Same } from './common'; import { ok } from './common';
// ── the rules, once ──
type Answer<V> = [Words] extends [V] ? Exclude<V, Words> | string : V;
type Part<T, K extends string> = T extends { [P in K]: infer V } ? V : {};
type Over<A, B> = Omit<A, keyof B> & B;
type All<T> = Over<Over<Over<Over<Part<T, 'needs'>, Part<T, 'config'>>, Part<T, 'data'>>, Part<T, 'state'>>, Part<T, 'computed'>>;
type Comp = { takes: string; asks: string };
/** the contract: whatever any component hired for it takes, with the entity's types */
type ContractOf<T, H extends Comp> = { [K in keyof All<T> as K extends H['takes'] ? K : never]: Answer<All<T>[K]> };
type Asked<H extends Comp> = H['asks'];
type Lacks<T, H extends Comp> = Exclude<H['takes'], keyof All<T>>;
type Named = { is: 'named' }; type Detail = { is: 'detail' }; type Button = { is: 'button' }; type ControlRow = { is: 'controlRow' };
//§
interface FrontHeader { config: { title: Words; items: Named[] /*+field*/ }; needs: { expanded: boolean } }
interface Header { config: { items: Named[]; detail?: Detail }; needs: { title?: Words; progress: number } }
interface BackLayer { config: { header: Header; actions?: Button[]; controls?: ControlRow[]; panel?: ControlRow[]; panelActions?: Button[] /*+child*/ };
  state: { expanded: boolean; headerHidden: boolean; openMore: string[]; scroll: number /*+state*/ }; statePolicy: BackLayerPolicy; computed: { regions: Region[]; more?: { is: 'controlMore' } } }
interface BackLayerPolicy { expanded: StatePolicy<boolean>; headerHidden: StatePolicy<boolean>; openMore: StatePolicy<string[]>; scroll: StatePolicy<number> /*+state*/ }
interface Item { data: { id: string; title: Words; subtitle?: Words; image?: string; shape?: string; number?: number; done?: boolean; progress?: number; dimmed?: boolean; past?: boolean; note?: boolean; dot?: Words; entries?: Item[]; opens: unknown };
  needs: { action: Action; more?: Button; actions?: Button[]; move?: Button }; computed: { current: boolean; ahead: boolean; placeholder: boolean; badge?: Badge } }
interface ParamControl { config: { bind: string }; computed: Spec & { value: Value; summary: string; pending: boolean; options: Opt[] } }
// what each component takes, by way of its hire
interface frontHeader { takes: 'title' | 'items' | 'expanded' /*+field*/; asks: 'toggleExpanded' }
interface backHeader { takes: 'items' | 'progress'; asks: 'scroll' } interface appBar { takes: 'title' | 'items' | 'detail' | 'progress'; asks: 'scroll' }
interface backLayer { takes: 'expanded' | 'headerHidden' | 'regions' | 'header' | 'actions' | 'controls' | 'panel' | 'panelActions' | 'more' /*+state*/ /*+child*/; asks: 'toggleExpanded' | 'scroll' /*+state*/ }
interface gridCard { takes: 'title' | 'subtitle' | 'image' | 'shape' | 'progress' | 'badge' | 'dot' | 'dimmed' | 'placeholder'; asks: 'action' }
interface listRow { takes: 'title' | 'subtitle' | 'image' | 'shape' | 'progress' | 'badge' | 'dot' | 'dimmed' | 'placeholder' | 'number' | 'done' | 'past' | 'note' | 'current' | 'more' | 'actions' | 'move'; asks: 'action' }
interface lyricLine { takes: 'title' | 'current' | 'ahead'; asks: 'action' } interface carousel { takes: 'title' | 'entries'; asks: 'action' }
interface chips { takes: 'value' | 'options'; asks: 'setParams' | 'toggleParam' } interface dropdown { takes: 'label' | 'summary' | 'options' | 'value'; asks: 'setParams' } interface searchField { takes: 'value' | 'placeholder' | 'pending'; asks: 'setParams' | 'applyParams' | 'discardParams' } interface range { takes: 'min' | 'max' | 'step' | 'value'; asks: 'setParams' } interface switchRow { takes: 'description' | 'value'; asks: 'setParams' }
//§rating
interface Rating { config: { label: Words; max: number; of: string }; computed: { value: number | null } }
interface stars { takes: 'label' | 'max' | 'value'; asks: 'rate' }
//§
ok<Same<ContractOf<FrontHeader, frontHeader>, { title: string; expanded: boolean; items: Named[] }>>();
ok<Same<keyof ContractOf<Item, gridCard | listRow | lyricLine | carousel>, keyof (Want['item']['props'] & Want['item']['children'])>>();
ok<Same<keyof ContractOf<ParamControl, chips | dropdown | searchField | range | switchRow>, keyof Want['paramControl']['props']>>();
ok<Same<keyof ContractOf<BackLayer, backLayer>, keyof (Want['backLayer']['props'] & Want['backLayer']['children'])>>();
ok<Same<Lacks<Rating, stars>, never>>(); ok<Same<Asked<stars>, 'rate'>>();
// what this way can't see: nobody takes `dot` any more, and no check complains
ok<Same<'dot' extends keyof ContractOf<Item, Omit<gridCard, 'takes'> & { takes: 'title' }> ? true : false, false>>();
