# Sofia's ideas of 2 Jan, 12:05 (her words are in the chat). Change nothing in the app. Be honest where an idea fails.
Common model to test: a HIRE = a small composition tree that fulfils ONE contract (`{for, use, ...}`), one per contract by default.
Where a hire's tree places a child, it may name nothing (the child's contract's default hire draws it) or name another hire: that is an exception, and it
stands in the parent's tree, for its own direct children only. composition.json then holds only defaults. Lookup: parent's tree, then default.

## A (hires/): per-contract trees against one big tree
1. From every node in docs/draft/scenes.mjs's 58 scenes (parent hire, slot, name/kind/param type/presentation/layout/state, env, page → component+picks, icon aside):
   does (parent hire, slot, the child's own characteristics) always decide the child's hire? List where not: there the parent must itself be two hires, or the rule fails.
2. Write the real thing for the whole app, all 7 pages' exceptions included: defaults + trees. Check it picks the same component, settings, places for all ~9,794 nodes.
3. Write the same as option 2, one big nested composition (docs/draft/composition.json is close). Compare: lines, repeats, how many places one must read to answer "what draws X here?".
4. Sort all exceptions into kinds: by name, by parent, by page, by screen width, by sort (param type, presentation, state), with counts. What is the smallest set of words that covers them?
## B (contracts/): mandatory contracts, and needs
1. Per contract: which props, children, intents does EVERY hire use, some, one, none (count by hand-checked script; ../api has the schemas, app/hires the clauses, trees/*.json and .dc.html what they really draw).
2. Try for mandatory: (a) split contracts (item → ?), (b) `?` in the contract = may be left out, all else must be used, (c) contract asked for by the list (presentation) , (d) a hire must name what it leaves out. Write item's,
   button's, paramControl's out in each form; say which breaks least. Count errors left for each over all hires. A recommendation.
3. Needs: for all needs in api/contracts.js: who uses it itself, who only passes it on. Compare (a) today's, (b) gone, path to a thing around by name, (c) kept as a declaration of what the thing must find, filled by core from the nearest around, nobody passes.
   Say what each costs: does (b) tie a front header to a backdrop page? Write FrontHeader, Header, ParamControl in all three. Explain in 3 plain sentences why needs could go, and whether they should.
## C (children/): a child contract filled by the same component, with no slot
Her reading: `children` = the contracts of the schemas whose configs this schema's config holds. Test that sentence against all ~45 child fields: where is it true, where not?
For each (contract, child): does the component have a slot the child's own hire fills, or does the component draw the child itself from the child's contract (props, intents)? Known candidates: chips and tabs (options), SignInPage, Drawer,
little player (header's detail), Carousel's entries, dialog's buttons, header+detail. Find the best 3 REAL examples. When is a slot better, when not (rule of thumb)? Can "fills child X itself" be written in the hire so the type check still holds the child's contract?
Write one example as tree + hire + contract, draw it from ../redraw's pieces and compare its picture with today's.

Each writes README.md, at most 60 lines, first line the answer. Plain words. Examples short enough for a phone.
