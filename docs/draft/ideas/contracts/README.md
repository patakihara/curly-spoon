**Contracts can be mandatory, and needs should stay, but nobody should pass them on.** Two changes do the first: one thing may have several contracts, and a component must take whatever its things really have. Nothing in the app changed.

Run: `node count.mjs item` (who takes what) · `node forms.mjs '(f) + item split'` (errors left) · `node needs.mjs` · `tsc --noEmit --strict forms.ts` (the types, 4 planted mistakes caught).
## Mandatory contracts
Today 107 of 146 hires leave out 581 parts. Most of that is no loss: the thing never had it (a menu button has no `text`). In the 58 screens, 35 hires drop something that was there, 56 parts in all. By contract: button 5 hires, paramControl 8, **item 9 of 14**, others 13.

| Way | Hires that fail | Parts | |
|---|---|---|---|
| today | 107 | 581 | |
| (a) split by kind, take all | 73 | 99 | button alone would need 4 contracts |
| (b) `?` = a component may leave it out | 0 | 0 | catches nothing: demands 320 of 1249 parts |
| (c) the list in the config names the contract | as (a) | | the config then knows cards from rows: another look would change it |
| (d) a hire names what it leaves out | 0 | 581 to write down | 107 hires get a list of excuses |
| **(f) take all that is there** | 35 | 56 | no contract changes at all |
| **(f) + split item** | **28** | **34** | recommended |
| (f) + split item and control | 25 | 27 | its words count as its value |

**`?` should speak about the thing, never about the component.** `subtitle?` = a song may have none. If it has one, the component must take it.

**Item has five contracts.** The hire says which one it fulfils, all of it. So choosing a card instead of a row is a choice you can see, in the composition; today cards and tiles drop the menu button 1,113 times and nothing says so.
```ts
card:    title subtitle? image? shape progress? badge? … action
row:     card + number? done? current note? more actions? move?
feature: card + description? reason? more actions?
shelf:   title subtitle? entries action?
line:    title current ahead note? action
```
```json
"gridCard": { "for": "item.card", "use": "gridCard", "press": "action" }
```
Button stays one contract: only its words for screen readers fail (5 hires). Control: split by type, or let its value carry its own words.

**What the 34 left are** (by hand, so roughly):
- *Real gaps in components, good to know:* a tile draws artists square (no `shape`); the large card too, and has no `label`; the grid drops a group's button; 5 buttons and the big card don't say they take their `label`; suggestions drop `placeholder`.
- *Said twice, so it should leave the contract:* a control's `label` (its row shows it), `summary`, a destination's `selected` (drawn as a state), a layer's `label`, an error's `text` (design has its own words).
- *Real choices:* the bottom bar leaves out the rail's buttons; Browse's header leaves out the title "Browse". Each needs a contract of its own (bar, rail) or one written word.
**Honest limits.** "Is there" was seen in 58 screens, not proven: something no screen shows isn't caught. A check could read the config instead for buttons and headers, not for data. And *declaring* a prop passes today without drawing it: the list row's tree never uses 11 parts it declares. With trees the check can read the tree, so mandatory would mean drawn.

## Needs
Why they could go, in three sentences: a need is something a thing uses but doesn't own, such as the front header's "is the back layer open?". Today each holder must hand it down, so of 30 needs 8 are only passed through by something that never uses them, and 49 lines say who hands over what. If a thing can look around itself, the handing down is pointless.

**But only the handing down is the trouble, not the needs.** Keep the declaration, drop the passing:
| | (a) today | (b) draft: gone | (c) recommended |
|---|---|---|---|
| FrontHeader | `needs: { params, findOpen }`, each only to pass on; the layer above holds `expanded` | `expanded: From<'backdropPage.state.back.expanded'>` | `needs: { expanded: boolean }` |
| Header | `needs: { title, progress, params, findOpen }` | `progress` can't be a path: two things have one; the draft moved it to computed | `needs: { title?, progress }` |
| ParamControl | `needs: { param }`, from two paths with `$bind` | `computed.param` | `computed.param`: it looks up its own name |
| Costs | passing: 49 lines | **yes, it ties a front header to a backdrop page**, and a move elsewhere breaks it | 15 names: what each thing offers |

In (c) a page, a layer or a list says what it offers:
```ts
backdropPage: offers { params, title, expanded }
backLayer:    offers { progress, openMore }
frontLayer:   offers { findOpen }
content:      offers { itemAction, itemMore, … }
```
Core takes it from the nearest one around. Tried on the 58 screens: **all 14,716 needs came out the same as today's.** Two kinds aren't "around" and go elsewhere: a control's `param` (by its own name) and the empty state's four (they are its own data).
The type check can say "nothing around here offers `expanded`" (in forms.ts, caught). Cost: two things offering the same name, one inside the other: the nearest wins, silently. No such clash gave a wrong value in the 58 screens.

## Not tested
Core doesn't do (c) or the split yet; only types and a comparison. Which hire fulfils which item contract, and the offers, were written by hand.
