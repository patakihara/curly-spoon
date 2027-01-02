**Yes: write the entity, let the contract follow. Its rules shape the entity too: a state then brings its policy and its intents along.** One thing can't be derived: that a card shows less than a row.

Run: `node entity.mjs` (rules on all schemas) · `tsc` on forms/*.ts · `node forms/count.mjs` (adds fields for real) · `node attack.mjs` (numbers). Nothing in the app changed.
## What it looks like (forms/i.ts, type-checked)
```ts
interface FrontHeader {
  config: { title: Words; items: Named[] }
  needs:  { expanded: BackLayer['state']['expanded'] }
}
interface BackLayer {
  state: { expanded: State<boolean, 'toggleExpanded'> … }
}
```
That is all anyone writes. FrontHeader's contract comes out as: title, expanded, the children `items`, and the intent `toggleExpanded`, as in the draft. What the JSON may hold and the back layer's
policies come out too. Tried for FrontHeader, Header, BackLayer, Item, ParamControl and a made-up Rating: all six match what I wrote down first as the right answer (today's contracts with the earlier draft's changes).
## Rules for the entity, tried on all 29 today
| Rule | Today |
|---|---|
| **One name is one thing.** Where two parts share a name, the later says more of it: config or data, then state, then computed | 22 times a name is in two parts or more. By reading, 2 mean different things: content's `params` (its own, and the page's) and app's `launch` |
| **A state says what may ask to change it, and has a policy** | 33 of 78 checks fail. 13 are the app's own state, which core fixes. 11 are no state at all: a page's `config`, `opener`, `template`, an overlay's `spec`, `sentBy` are given once and never change. 5 policies may be missing, 3 are `pending`, and **`pageSheet.away` has none** |
| **Who needs a state may ask to change it** | gives 23 of today's 27 intents. Not: frontHeader's `toggleExpanded` (it never says it needs `expanded`), `reselectDeck`, `closeOverlay`, `openOverlay` |
| **A child stands in the same place in every part** (config.back, state.back) | 5 of 8. `find` doesn't: its config is an item in the header, its state is in the layer |
| **A field holding a thing is a child of that name** | 42 of 53. 19 children are in no such field: 6 are needs, 4 computed, 7 come from the state (the page on top), 2 have another name. Written as needs or computed, the same rule takes them |
| **An offer has the name of the need** | 42 of 55 (`rowActions` offered, `itemActions` needed …) |
| **A base says what a thing must have** | a page must have a title, but the contract of `page` is empty |
| **A data type has all that is required of an item** | 18 of 56 fail: shelf, line, usage. All have only `id`, `title`, `opens`, so only those should be required |

So an entity gets one more part, or a mark, for what only core reads: `kind`, `name`, `when`, `id`, `statePolicy`, `bind` … Of 216 such fields 113 cross today and 103 don't, but those 103 are only about 38 names.
## Five ways round
Places to change, apart from the component, its hire and the app-config. Tried by really adding them, for the six things above.
| | a field | a state | a child | |
|---|---|---|---|---|
| **(i) entity → contract** | 1 | 1 | 1 | 26 lines of rules, once |
| (ii) contract written, entity must satisfy it (today) | 2 | 4 | 2 | **a state missing from the contract goes unnoticed** |
| (iii) one list of fields, each saying its part | 1 | 1 | 1 | the shortest, but config, state and computed are no longer separate to read, and a name in two parts needs a trick |
| (iv) from what the components take | 1 | 2 | 1 | unused things vanish silently; a contract no longer demands anything |
| (v) no contract | 1 | 2 | 1 | hires write `data.title`, so moving a badge from data to computed breaks them; no intents |

(i) and (iii) hold the same facts. Sofia likes the split into config, state, statePolicy, computed, so (i). Rating, whole, in (i):
```ts
interface Rating {
  config:   { label: Words; max: number }
  computed: { value: State<number | null, 'rate'> }
  core:     { of: string }
}
```
## What others learned
- [Relay](https://relay.dev/docs/principles-and-architecture/thinking-in-relay/) is (iv): a component sees only the fields it asked for. Otherwise components come to depend on each other's data, unseen. It guards the reader; a contract is also meant to demand.
- [Compose](https://developer.android.com/develop/ui/compose/architecture): give a header its title, not the whole news article. [Android](https://developer.android.com/topic/architecture/ui-layer): data is "usually in a different format" than what is shown. So both write a view of it by hand. Here `computed` does that.
- [Redux](https://redux.js.org/usage/deriving-data-selectors): keep little state, derive the rest; but a hand-written selector for every single field makes the code worse. That is our 93 lines of `title: 'config.title'`.
- [Naked Objects](https://www.infoq.com/articles/Nacked-MVC) derived the whole screen from the objects. Its author says the screen nobody could adjust was one of the biggest limits. Deriving the contract is safe only as long as the hires stay hand-written.
- [Google's APIs](https://google.aip.dev/157): one full thing, and a few named, smaller views of it. That is the answer for card and row.
## Attacking it, worst first
1. **With "fulfilled whole", a derived contract demands everything of everyone.** One new public field on an item, and 14 hires fail; on a button, 58. And whoever adds a field to the data decides what cards must show.
   → Named views, written by hand: `card` is an item without number, done, more … . Only for item, as far as I see. (Shelf and line have other data, so they can be things of their own.)
2. **The writing moves to `computed`.** 38 of its 57 entries exist only to be a prop (`peekPlace`, `regions`). They stay hand-written. What goes is the copying: 93 props, 62 slots, 27 intents, in part.
3. **Intents can't be "whole".** By the rule a thing may ask for far more than it does: 138 more than today. So intents are what it *may* ask; props and children are what it *must* take. Naming the askers at the state keeps that list short.
4. **Forgetting the `core` mark shows a field to components.** But it is loud: every hire fails at once. Today's mistake, forgetting to write it in the contract, is silent. I count this for the idea.
5. **Names become shared.** Renaming a state renames the prop, for every hire. Today three props have a name of their own (`open`, `opens`, `deck`).
6. Rules in types are hard to read, and their errors are too. The page should show the contract that comes out, generated.

None of these sinks it. The first needs a decision from Sofia: views for item, or components that may leave things out.
## Not tested
Core filling contracts this way (part C) · the other 24 schemas in form (i) (part A) · `core` and `State<…, asks>` are my words and my choice · rule 1's "by reading" · the forms are short copies with simplified types, not the repo's.
