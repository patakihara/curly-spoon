# Contracts that follow from the schema (Sofia, 2 Jan, 13:14)
Her words: "the way a contract connects to a schema should actually be 'automatic' rather than defined per-schema. it must follow certain rules, which then gives us the correct shapes for
what fields must be in a given entity and in its contracts. please explore this, thoroughly and broadly". Change nothing in the app. Work on copies. Be honest where it fails.
Base: the agreed-to-explore draft (curly-spoon docs/api-page/api.md, section "Draft"; docs/draft/ideas/*/README.md; docs/draft/tree/api/schemas.ts): children not slots, needs found around
(offers), contracts fulfilled whole (`?` = the thing may lack it), item in five contracts, one hire tree per contract. Today: api/contracts.js, api/api.d.ts.
Already counted (main session): of today's 93 props, 90 have their source field's own name; renamed: paramControl/find `open` <- needs.findOpen, item `opens` <- data.opens.kind, destination `deck` <- config.id.
Nested: overlay texts.*, paramControl needs.param.*. Of the 56 slots most are a config field of the same name; odd: layer.page and app.deck/under (state), app.gate/splash, backLayer.more, navigation.destinations, content.*.

## Starting rules (R0), to be improved
1. A field that holds a value → a prop, same name. 2. A field that holds another thing's config or data → a child, same name; a list stays a list; `?` stays `?`. 3. A field that holds an action → an intent of that name.
4. A state field → a prop, and needs a policy of the same name; the intents that change it (AsksToChange in api.d.ts) → the contract's intents. 5. statePolicy, conditions (`when`), and what only core reads (kind, id, name, bind, dataSource, linkTarget,
history…) → never. 6. computed → a prop or a child, by 1 and 2. 7. What a thing needs → a prop.

## A (rules/): entity → contract, for every schema
Write the rules as code over today's schemas, and as real TypeScript (`ContractOf<Entity>`, mapped types, no list per schema). For all 29: what comes out the same, what is extra, what is missing, each with its cause. Then improve the rules (and say which fields would need
a new name, a new place or a word of their own) until as little as possible is left. Give the smallest set of rules, how many exceptions remain, each listed. How does a rule know that a field is core's only: by its type, by which part it stands in
(a part of its own, such as `settings`?), or by a mark? Compare these. How would Sofia read it: show FrontHeader, Header, BackLayer, Item, ParamControl before and after, whole.
## B (shapes/): what the rules say about the entity, and other ways round
1. The other direction: which fields MUST an entity have? (state ↔ statePolicy ↔ intents ↔ reactions; config ↔ children's configs; data ↔ dataTypes; computed = only what is written nowhere; needs ↔ offers; page/layer/base schemas.) Test each rule on all schemas: where broken today?
2. Alternatives, each written out for the same 5 schemas + one new made-up thing ("a rating: 1-5 stars you can press"): (i) entity → contract; (ii) contract written, entity must satisfy it; (iii) one list of fields, each written once with where it comes from, both derived;
   (iv) the contract derived from the COMPONENT's side (what hires use); (v) no contract at all, components see the entity's public part. Which gives fewest places to change when adding a field, a state, a child? Count.
3. Precedents (web search, read sources): Flutter's widget/State split, Compose state hoisting, GraphQL/Relay fragments & data masking, Elm/Redux selectors, Vue/Svelte props, Protobuf views. What did they learn about deriving against writing a view model? Short, with links.
4. What breaks Sofia's idea most seriously? Attack it.
## C (running/): the app on derived contracts
In a copy of the repo, make core fill contracts from the rules (start from R0, refine as needed; look in ../rules/ for A's newer set when it is there) instead of contracts.js's lists. Run the 58 scenes (docs/draft/scenes.mjs): per node, are all values the hires use still there with the
same value? Do the app's own checks still run? Then: what crosses that didn't before, and what does that do to "fulfilled whole" (docs/draft/ideas/contracts/forms.mjs): more props in a contract = more a component must take. Count errors left with derived contracts + split item.
How do several contracts for one thing (card, row, shelf, line) fit with an automatic rule: by what? Do needs/offers derive too? Draw a few screens from the copy and compare pictures. Measure lines: contracts.js before and after.

Each writes README.md, at most 70 lines, first line the answer. Plain words, examples short enough for a phone. Talk through files only; finish alone.
