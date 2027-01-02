// what the one rule gives (node check.mjs checks this too)
import type { Contract, ChoiceSchema, PageSchema, ActionSchema, ListSchema, LayerSchema, ItemSchema, FiltersSchema, Shown } from './schemas';
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const is = <T extends true>() => {};
type Choice = Contract<ChoiceSchema>; type Page = Contract<PageSchema>; type Action = Contract<ActionSchema>; type List = Contract<ListSchema>; type Item = Contract<ItemSchema>;
is<Same<Choice['label'], string | undefined>>();
is<Same<Parameters<Choice['set']['value']>, [to: Choice['value']]>>();
is<Same<Action['label'], string>>();
is<Same<Action['does'], () => void>>();
is<Same<List['items'], Item[]>>();
is<Same<List['total'], number>>();
is<Same<List['offers'], Action | undefined>>();
is<Same<Contract<LayerSchema>['shows'], Shown[]>>();
is<Same<NonNullable<Page['tabs']>[string], Page>>();
is<Same<Page['backOpen'], boolean>>();
is<Same<'statePolicy' extends keyof Page ? 1 : 0, 0>>();
is<Same<Contract<FiltersSchema>['choices'][number], Choice>>();   // a filter is a choice
