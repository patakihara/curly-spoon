// The type tree of the app components. Contracts and BareComponents come from the code (types-made.ts, by check-types.mjs).
import type { Contracts, BareComponents, AppComponentNames, ItemName, TextId, Values } from './types-made';
type K0 = keyof Contracts; type C0 = keyof BareComponents;

/** The whole file: one default for each contract, then every app component by its name. */
export type AppComponentsFile = { defaults: { [K in K0]: AppComponentNames[K] } } & { [H in Names]: AppComponent<ContractOf<H>> };

/** What draws a thing: a tree, one that is like another, or a choice between them. */
export type AppComponent<K extends K0> = Tree<K> | Like<K> | Choice<K>;
/** One that stands in the list, by name, or one written right here. */
export type Use<K extends K0> = AppComponentNames[K] | AppComponent<K>;

export type Tree<K extends K0> = { [C in C0]: { contract: K; bareComponent: C } & Parts<K, C> }[C0];
export type Like<K extends K0> = { like: AppComponentNames[K]; bareComponent?: C0 } & { [P in keyof Parts<K, C0>]?: Parts<K, C0>[P] | null };   // null: not that part
export interface Choice<K extends K0> { contract?: K; by: Values; is: { [value: string]: Use<K> } }

/** What an app component may say: a part of the bare component, or a child of the contract. */
export type Parts<K extends K0, C extends C0> = { [P in Part<C> | Child<K>]?:
  | (P extends Props<C> ? Value<K> : never)                  // what the bare component shows
  | (P extends Slots<C> ? Places<K> : never)                 // what goes in its slot
  | (P extends Events<C> ? Ask<K> : never)                   // what it asks for when used
  | (P extends Child<K> ? ForChild<Held<K, P>> : never) };   // which app component a child gets: an exception

export type Value<K extends K0> = `$${Contracts[K]['props']}` | { words: TextId } | { first: `$${Contracts[K]['props']}`; else: TextId };
export type Places<K extends K0> = (ItemName | Child<K> | 'rest')[] | Use<K>;
export type Ask<K extends K0> = Contracts[K]['intents'] | { send: Contracts[K]['intents']; apply: true };
export type ForChild<H extends K0> = Spread<H> | { by: Values; is: { [value: string]: ForChild<H> } } | { [name in ItemName]?: Spread<H> };   // all of them, by a value, or each by its name

type Spread<H extends K0> = H extends K0 ? Use<H> : never;
type Child<K extends K0> = keyof Contracts[K]['children'] & string;
type Held<K extends K0, P> = P extends keyof Contracts[K]['children'] ? Contracts[K]['children'][P] & K0 : never;
type Props<C extends C0> = BareComponents[C]['props']; type Slots<C extends C0> = BareComponents[C]['slots']; type Events<C extends C0> = BareComponents[C]['events'];
type Part<C extends C0> = Props<C> | Slots<C> | Events<C>;
type Names = AppComponentNames[K0]; type ContractOf<H> = { [K in K0]: H extends AppComponentNames[K] ? K : never }[K0];
