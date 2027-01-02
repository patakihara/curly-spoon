// (v) NO CONTRACT. A component's hire reads the thing itself, all but what is core's.
import type { Words, Action, StatePolicy, Spec, Opt, Region, Badge, Value } from './common'; import { ok } from './common';
type Public<T> = Omit<T, 'core' | 'statePolicy'>;
type Paths<T> = { [P in keyof Public<T> & string]: `${P}.${keyof NonNullable<Public<T>[P]> & string}` }[keyof Public<T> & string];
type Named = { is: 'named' }; type Detail = { is: 'detail' }; type Button = { is: 'button' }; type ControlRow = { is: 'controlRow' };
//§
interface FrontHeader { config: { title: Words; items: Named[] /*+field*/ }; needs: { expanded: boolean } }
interface Header { config: { items: Named[]; detail?: Detail }; needs: { title?: Words; progress: number } }
interface BackLayer { config: { header: Header; actions?: Button[]; controls?: ControlRow[]; panel?: ControlRow[]; panelActions?: Button[] /*+child*/ };
  state: { expanded: boolean; headerHidden: boolean /*+state*/ }; computed: { regions: Region[]; more?: { is: 'controlMore' } }; statePolicy: BackLayerPolicy; core: { openMore: string[]; scroll: number } }
interface BackLayerPolicy { expanded: StatePolicy<boolean>; headerHidden: StatePolicy<boolean>; openMore: StatePolicy<string[]>; scroll: StatePolicy<number> /*+state*/ }
interface Item { data: { title: Words; subtitle?: Words; image?: string; shape?: string; number?: number; done?: boolean; progress?: number; dimmed?: boolean; past?: boolean; note?: boolean; dot?: Words; entries?: Item[] };
  needs: { action: Action; more?: Button; actions?: Button[]; move?: Button }; computed: { current: boolean; ahead: boolean; placeholder: boolean; badge?: Badge }; core: { id: string; opens: unknown } }
interface ParamControl { computed: Spec & { value: Value; summary: string; pending: boolean; options: Opt[] }; core: { bind: string } }
//§rating
interface Rating { config: { label: Words; max: number }; computed: { value: number | null }; core: { of: string } }
//§
// a hire then writes where each value is kept, and turns rules into words itself
const gridCard: Record<string, Paths<Item>> = { title: 'data.title', badge: 'computed.badge', press: 'needs.action' };
const frontHeader: Record<string, Paths<FrontHeader>> = { title: 'config.title', open: 'needs.expanded' };
// @ts-expect-error moved from data to computed: every hire that reads it breaks
const moved: Paths<Item> = 'data.badge';
ok<true>(); void gridCard; void frontHeader; void moved;
