// Stand-ins, short. Words<T>: a value the config may write as a rule.
export type Words = string | { text: string } | { bind: string };
export type Action = { nav?: unknown; player?: unknown };
export interface StatePolicy<T> { default: T; reactions?: unknown[] }
export interface Spec { label?: Words; placeholder?: Words; description?: Words; min?: number; max?: number; step?: number }
export interface Opt { value: string; label: string; selected: boolean }
export interface Region { id: string; top: number }
export interface Badge { icon: string; label: string }
export type Value = string | string[] | number | boolean | null;
export type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;
export type Same<A, B> = Equal<Flat<A>, Flat<B>>;
export type Flat<T> = T extends object ? { [K in keyof T]: T[K] } : T;
export const ok = <T extends true>() => {};
// What a component of each thing should be given: all forms are held against this.
export interface Want {
  frontHeader: { props: { title: string; expanded: boolean }; children: { items: 'named[]' }; intents: 'toggleExpanded' };
  header: { props: { title?: string; progress: number }; children: { items: 'named[]'; detail?: 'detail' }; intents: 'scroll' };
  backLayer: { props: { expanded: boolean; headerHidden: boolean; regions: Region[] };
    children: { header: 'header'; actions?: 'button[]'; controls?: 'controlRow[]'; panel?: 'controlRow[]'; panelActions?: 'button[]'; more?: 'controlMore' }; intents: 'toggleExpanded' | 'scroll' };
  item: { props: { title: string; subtitle?: string; image?: string; shape?: string; number?: number; done?: boolean; progress?: number; dimmed?: boolean; past?: boolean; note?: boolean; current: boolean; ahead: boolean; placeholder: boolean; badge?: Badge; dot?: string };
    children: { entries?: 'item[]'; more?: 'button'; actions?: 'button[]'; move?: 'button' }; intents: 'action' };
  paramControl: { props: { label?: string; placeholder?: string; description?: string; min?: number; max?: number; step?: number; value: Value; summary: string; pending: boolean; options: Opt[] };
    children: {}; intents: 'setParams' | 'toggleParam' | 'applyParams' | 'discardParams' };
  rating: { props: { label: string; max: number; value: number | null }; children: {}; intents: 'rate' };
}
