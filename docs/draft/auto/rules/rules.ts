// The rules. They are all here; no schema says anything about its contract.
//   1 a value → a prop · 2 a thing (or a list) → a child · 3 an action → an intent it must offer
//   4 a value written By<…> → the intents that change it may be asked for · 5 what stands in `inner` or `offers` → not in the contract
import type * as A from './today';
import type { Things } from './things';

/** A drawn thing. Its parts are written, its contract never. */
export interface Thing<N extends string = string> { readonly thing: N }
/** A value, and the intents that change it. Whoever has the value may ask for them. */
export interface By<T, I extends IntentName> { is: T; by: I }
export type IntentName = A.Intent['type'] | A.PlayerIntent['type'];

// ── what a field is
type Is<X> = X extends By<infer T, IntentName> ? T : X;
type OneOf<V> = NonNullable<V> extends readonly (infer I)[] ? I : NonNullable<V>;
type IsThing<V> = [V] extends [never] ? false : [OneOf<V>] extends [Thing] ? true : false;
type IsAction<V> = [A.NavAction] extends [NonNullable<V>] ? true : false;
type Kind<V> = [NonNullable<V>] extends [never] ? 'value' : IsThing<V> extends true ? 'child' : NonNullable<V> extends By<unknown, IntentName> ? 'value' : IsAction<V> extends true ? 'action' : 'value';
/** What a written value answers with: a rule or a text gives its words. */
export type Answer<V> = V extends A.IfValue<infer T> ? T : V extends A.TextRef | A.TitleFromItem ? string : V extends A.Bind | A.Derived ? never : V extends readonly (infer I)[] ? ([A.TextRef] extends [I] ? string : V) : V;

// ── the contract
type Parts = 'config' | 'data' | 'state' | 'computed' | 'needs';
type Part<T, P> = P extends keyof T ? T[P] : {};
type All<T> = Part<T, 'config'> & Part<T, 'data'> & Part<T, 'state'> & Part<T, 'computed'> & Part<T, 'needs'>;
type Asked<X> = { [K in keyof X]-?: NonNullable<X[K]> extends By<unknown, infer I> ? I : never }[keyof X];
export interface ContractOf<T extends Thing> {
  props: { [K in keyof All<T> as Kind<All<T>[K]> extends 'value' ? K : never]: Answer<Is<All<T>[K]>> };
  children: { [K in keyof All<T> as Kind<All<T>[K]> extends 'child' ? K : never]: All<T>[K] };
  must: { [K in keyof All<T> as Kind<All<T>[K]> extends 'action' ? K : never]: A.Actions };           // the app wrote it, so it must be reachable
  may: Asked<All<T>> | (T extends { asks: infer I } ? I : never);
}

// ── the other shapes, by rule too
/** Every thing that has all that V has: a place for a Page takes whatever is a page. No list of kinds. */
export type Those<V> = { [K in keyof Things]: Things[K] extends V ? Things[K] : never }[keyof Things];
type InnerOf<T, P> = T extends { inner: infer X } ? Part<X, P> : {};
type Written<V> = V extends Thing ? ConfigOf<Those<V>> | (Things['button'] extends V ? A.SharedButtonConfig : never) :   // where a button goes, the app's own of that name may stand
   V extends readonly (infer I)[] ? Written<I>[] : V;
/** What is written of it in app-config.json: its config and core's own, flat, as today. */
export type ConfigOf<T> = T extends Thing ? { [K in keyof (Part<T, 'config'> & InnerOf<T, 'config'>)]: Written<(Part<T, 'config'> & InnerOf<T, 'config'>)[K]> } : never;
export type StateOf<T> = { [K in keyof (Part<T, 'state'> & InnerOf<T, 'state'>)]: Is<(Part<T, 'state'> & InnerOf<T, 'state'>)[K]> };
/** Each state field has a policy of its name. */
export type PolicyOf<T> = { [K in keyof StateOf<T>]: A.StatePolicy<NonNullable<StateOf<T>[K]>> };

// ── what the rules ask of a thing
type Twice<T, P extends Parts = Parts> = { [X in P]: { [Y in Exclude<P, X>]: keyof Part<T, X> & keyof Part<T, Y> }[Exclude<P, X>] }[P];
type NeedsOf<T> = T extends { needs: infer N } ? N : {};
type Offered = { [K in keyof Things]: Things[K] extends { offers: infer O } ? O : never }[keyof Things];
type KeyOf<U> = U extends unknown ? keyof U : never;
type Unoffered<T> = Exclude<keyof NeedsOf<T>, KeyOf<Offered>>;
type Problem<T> = ([Twice<T>] extends [never] ? never : ['two parts have this name', Twice<T>]) | ([Unoffered<T>] extends [never] ? never : ['nothing offers', Unoffered<T>]);
type None<T extends never> = T;
export type Hold = None<{ [K in keyof Things]: Problem<Things[K]> extends never ? never : [K, Problem<Things[K]>] }[keyof Things]>;
