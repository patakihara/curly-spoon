// The check: every path exists, and what is there can be what the contract says it is.
import type * as A from './today';
import type { Things, Shared } from './schemas';

/** A prop, and where it comes from: a path into the thing itself, or into one around it ('content.config.more'). */
export interface From<P extends string> { from: P }
/** Another thing that belongs to this one, and where it comes from. In a list: Child<…>[] · may be missing: '?'. */
export interface Child<T, P extends string> { child: T; from: P }

/** What its component may ask for: each intent, with what it holds. */
export type Sends<N extends string> = { [K in N]: Extract<A.Intent | A.PlayerIntent, { type: K }> };
type KeyOf<T> = T extends unknown ? keyof T : never;
type FieldOf<T, K> = T extends unknown ? (K extends keyof T ? T[K] : undefined) : never;
type Missing<P> = { missing: P };
type At<T, P extends string> = P extends `${infer X}.${infer R}` ? (X extends KeyOf<NonNullable<T>> ? At<FieldOf<NonNullable<T>, X>, R> : Missing<P>)
  : P extends KeyOf<NonNullable<T>> ? FieldOf<NonNullable<T>, P> : Missing<P>;
type Part = 'config' | 'data' | 'state' | 'statePolicy' | 'computed';
type All = Things & Shared;
export type Read<T, P extends string> = P extends `${infer X}.${infer R}` ? (X extends Part ? At<T, P> : X extends keyof All ? At<All[X], R> : Missing<P>) : Missing<P>;
export type Answer<V> = V extends A.IfValue<infer T> ? T : V extends A.TextRef | A.TitleFromItem | A.DataSourceRef ? string : V extends A.Bind | A.Derived ? never : V extends undefined ? null : V;

type IsMissing<V> = [V] extends [never] ? false : [Extract<V, { missing: unknown }>] extends [never] ? false : true;
type Has<T, K extends string> = T extends { [k in K]: infer V } ? V : never;
type Parts<T> = Has<T, 'config'> | Has<T, 'data'> | Has<T, 'state'> | Has<T, 'computed'>;
// core puts the app's own button where the config only names it
type Loaded<V> = Exclude<V, A.SharedButtonConfig>;
type Within<V, T> = [V] extends [never] ? true : [Loaded<V>] extends [Parts<T>] ? true : false;
type Item<V> = NonNullable<V> extends (infer I)[] ? I : never;
type Optional<O, K extends keyof O> = {} extends Pick<O, K> ? true : false;

type BadProp<T, X> = X extends From<infer P> ? (IsMissing<Read<T, P>> extends true ? ['no such path', P] : never) : ['not a From', X];
type BadChild<T, X, Opt> =
  X extends Child<infer C, infer P>[] ? (IsMissing<Read<T, P>> extends true ? ['no such path', P] : Within<Item<Read<T, P>>, C> extends true ? never : ['not a list of these', P])
  : X extends Child<infer C, infer P> ? (IsMissing<Read<T, P>> extends true ? ['no such path', P]
    : Within<NonNullable<Read<T, P>>, C> extends false ? ['cannot be this', P]
    : Opt extends true ? never : [Extract<Read<T, P>, null | undefined>] extends [never] ? never : ['may be missing, so it needs a ?', P])
  : ['not a Child', X];
type PropsPart<T> = T extends { contract: { props: infer X } } ? X : {};
type ChildrenPart<T> = T extends { contract: { children: infer X } } ? X : {};
export type Intents<T> = T extends { contract: { intents: infer X } } ? keyof X & string : never;
type Problems<T> = { [K in keyof PropsPart<T>]-?: BadProp<T, PropsPart<T>[K]> extends never ? never : [K, BadProp<T, PropsPart<T>[K]>] }[keyof PropsPart<T>]
  | { [K in keyof ChildrenPart<T>]-?: BadChild<T, NonNullable<ChildrenPart<T>[K]>, Optional<ChildrenPart<T>, K>> extends never ? never : [K, BadChild<T, NonNullable<ChildrenPart<T>[K]>, Optional<ChildrenPart<T>, K>>] }[keyof ChildrenPart<T>]
  | (Intents<T> extends IntentName ? never : ['no such intent', Exclude<Intents<T>, IntentName>]);
export type IntentName = A.Intent['type'] | A.PlayerIntent['type'] | 'action' | 'confirm' | 'move';
type AllProblems = { [K in keyof All]: Problems<All[K]> extends never ? never : [K, Problems<All[K]>] }[keyof All];
type None<T extends never> = T;
export type SchemasHold = None<AllProblems>;      // a wrong path is an error on this line, which names it
/** What a component is given: PropsOf<FrontHeader> = { title: string; expanded: boolean }. */
export type PropsOf<T> = { [K in keyof PropsPart<T>]: PropsPart<T>[K] extends From<infer P> ? Answer<Read<T, P>> : never };
export type ChildrenOf<T> = { [K in keyof ChildrenPart<T>]-?: NonNullable<ChildrenPart<T>[K]> extends Child<infer C, string>[] ? C : NonNullable<ChildrenPart<T>[K]> extends Child<infer C, string> ? C : never };
// what has what a page must have is one, and so on: no list of them anywhere
export type Pages = { [K in keyof Things]: Things[K] extends Page_ ? K : never }[keyof Things];
type Page_ = Shared['page'];
/** What may be put in a list of things: whatever has a kind and a name. Read off the things. */
export type NamedThings = { [K in keyof Things]: Things[K] extends { config: infer C } ? (C extends { kind: string; name: string } ? (C extends { pages: unknown } ? never : K) : never) : never }[keyof Things];
