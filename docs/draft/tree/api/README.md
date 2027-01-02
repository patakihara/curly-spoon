# The API for the tree approach (on the form library/ was drawn from)

Nothing in the app changed. Run: `tsc -p .` (schemas) · `node around.mjs` (outside paths; difference from today) · `node gen-components.mjs && node check-trees.mjs` (trees).

| file | what |
|---|---|
| schemas.ts | 36 things, ~300 lines (today's generated block: 954). Each keeps config, data, state, statePolicy, computed, contract |
| check.ts | `From`, `Child`, `Sends`, and the check of every path |
| trees.ts | values, basic pieces, a design component's tree, an app component |
| composition.json | 33 app components: Library whole, little player, bar, dialog, menu, sign-in |
| component-trees.json | 36 design trees: library/'s, brought over to these contracts |
| design-changes.json | what today's component JSON would gain or lose for it |
| first/ | an earlier form of the trees, for comparison. probe.ts, trees2.ts: leftovers |

## A thing
```ts
interface FrontHeader {
  config: FrontHeaderConfig
  contract: {
    props: { title: From<'config.title'>; expanded: From<'backdropPage.state.back.expanded'> }
    children: { items: Child<Named, 'config.items'>[] }
    intents: Sends<'toggleExpanded'>
  }
}
```
- needs (30) and gives are gone. A path starts in the thing, or at a thing around it: only 6 do, right in all 616 places walked.
- slots are `children`: `Child<what, where from>`, `[]` a list, `?` may be missing.
- Always-there buttons are no children (disclosure, retry, find's, More's, apply, cancel, move, a dialog's two): the component draws them and sends the intent.
- No lists of allowed kinds: `Named` has a kind and a name; `Page`, `Layer`, `Overlay` say what one must have (a page: a title).

## The costs B and C found, and the answer here
| cost | answer |
|---|---|
| groups sliced from a flat list | `Group` is a thing: name, items, action. Content's children are its groups |
| the little player takes a header apart | `Peek` is a thing: title, subtitle, image from its config's detail; its buttons as children |
| options are strings | `Option` is a thing: value, label, selected. Chips and tabs are its components |
| values drawing files worked out | about the thing → contract (content `status`, `letters`; row `pending`). The rest the tree says: `any`, `percent`, `by`, `sum` |
| what a holder says of its children | `wear` (a look) and `give` (something more they are told), on the place |
| core asks for sizes by place | `sizeOf(thing, page, side)`: the height at the top of the component that fulfils it. All four that core places say it (checked) |
| measured for core | `reports: 'panel'`, the only one |
| values that follow the scroll | `{ from, to, at: '$progress' }` |
| how animations name pieces | `name` on a piece: '<component>.<name>'. 11 of the 18 names used for these components are there; 7 aren't written yet |
| other measuring | said by the piece: `keepsInView`, `columnMax`, `fits`/`orElse`, popup placing (not written) |

**New config fields: none.** One rename: Library's text `tab` → `tabName`, as the param is `tab` too. Names are unique per page, not in the app (a button and a layer are both `menu`).
A dialog's `confirm` shrinks to a label and an action; its `cancel` goes. That changes the config, and she agreed to the rule on 30 Dec.

## A hire
is an app component of one node: `"tonalButton": { "for": "button", "use": "button", "text": "$label", "emphasis": "tonal", "press": "action" }`.
Same names connect by themselves. Props, places, events and settings of a component share one set of names now: `sheetLayer.open` and `bottomSheet.follow` were used twice.

## Checked
Schemas: 0 problems, 6 of 6 planted mistakes caught (before Group, Option and Peek were added). Trees: 300 nodes, 0 problems, 15 of 15 planted mistakes caught, 3.4 s, each error naming its node.

## Hurdles left
1. One contract, `item`, for all rows and cards: a card leaves out about 16 of its parts. Split it, or let leaving out be normal? Sofia's to decide.
2. Connecting by the same name can be silently wrong: a button's `text` isn't its label. Rename it.
3. Icons are one list in the composition here; where they belong is undecided.
4. A look's values have no types (a size and a colour are both `@name`), so a colour given as a size passes.

## My choices, not hers
overlay split in dialog, menu, snackbar · `expanded`, `type`, `axis`, `more`, `movable`, `presentation`, page `title` added as props · the words `use`, `from`, `each`, `only`, `left`, `for`.

## Not tested
component-trees.json was NOT drawn again after the change of contracts; core doesn't fill these contracts (types only); pages other than Library; `left` and `only` against the config;
whether `$content.index` is really around; the places rangeField and dateField have no tree.
