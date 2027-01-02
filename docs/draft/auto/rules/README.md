**Yes, it works: five rules give every contract, and no thing writes one.** 40 things (today's 29, with item, overlay and a few others split), 176 lines, no contract in any of them. Every difference from today's contracts has a cause, listed below. The app is unchanged.

## The rules (rules.ts, 54 lines with their checks)
1. **A value** in config, data, state, computed or needs → **a prop** of the same name.
2. **Another thing**, or a list of them → **a child**. The config names the thing itself: `header: Header`, `items: Named[]`.
3. **An action** the app wrote → an intent the component **must** offer, or what the app wrote can't be reached.
4. **A value that can be asked to change** says so once: `expanded: By<boolean, 'toggleExpanded'>`. Whoever has it, its own or as a need, **may** ask.
5. What stands in **`inner`** (core's own) or in **`offers`** (for others to find) → not in the contract.

`?` carries over by itself. Words and rules come out as what they answer: a `text` becomes a string.

## Before and after
```ts
// today                                  // by the rules: this is all of it
frontHeader: {                            interface FrontHeader {
  needs: { params, findOpen? }              config: { title: Words, items: Named[] }
  entity: { config }                        needs:  { expanded: By<boolean, 'toggleExpanded'> }
  contract: {                             }
    props: { title: config.title }        // comes out:
    slots: { disclosure, items }          //   props    title, expanded
    intents: [ toggleExpanded ] } }       //   children items[] · may toggleExpanded
```
```ts
Header {  config { items: Named[], detail?: Detail }  needs { title?, progress: By<number, 'scroll'> } }
   → props title? progress · children items[] detail? · may scroll
BackLayer { config { header, actions?, controls?, panel?, panelActions? }
            state { expanded: By<…'toggleExpanded'>, headerHidden, scroll: By<…'scroll'> }
            computed { regions, more? }  offers { progress }  inner { state { openMore } } }
   → props expanded headerHidden scroll regions · children those five + more? · may toggleExpanded scroll
Row {     data { title subtitle? image? shape progress? badge? dot? dimmed? number? done? past? note? }
          computed { action? move? label? placeholder current }  needs { more?, actions?[] }  inner { data { id opens? at? marked? } } }
   → props: data's + label? placeholder current · children more? actions?[] · must action? move?
ParamControl { computed { what its param says, value: By<…5 intents>, options: Option[], pending, summary, more? }  asks openOverlay  inner { config { bind … } } }
   → props: all but options · children options[] · may those 5, openMore, openOverlay
```
`node compare.mjs row` prints any of them whole. contracts.json has all, with each part's path.

## Against today's contracts (`node compare.mjs`)
164 parts come out the same, 12 of 29 contracts exactly. 113 props that kept their name also keep their type (same-types.ts). The differences:
- 24: buttons that are always there are no children now (agreed on 30 Dec)
- 8: a choice and a group are things of their own (the earlier draft)
- 7 new values that were missing: where a scrolling thing is scrolled to (4; today the web code finds that itself), a control's `type` and `axis`, a list's message `state`
- 4 intents more, as whoever has `open` may ask for all that changes it (a fullscreen layer could ask to open)
- 4 props gone: `deck`, `layout`, `featured` only pick the component, so composition reads them; `opens` is said by having an action
**Today's schemas as they are** (`node today.mjs`): the rules alone give 80 of 93 props right and add 63, mostly needs handed on and core's own state. So moving fields is the real work, and it was done by hand, knowing what should come out.

## The app-config hardly changes
It stays flat. Its shape comes from the same things: config plus `inner.config`. Today's app-config.json fits it with **0 errors** once one field is renamed: a layer's `name` is its `label`. 4 planted mistakes are caught (`BAD=1 node config.mjs`).
Not in that check: a dialog's `texts` would lose its wrapper, and its `confirm` becomes words and an action.
Also by rule, no longer written: each state field's policy has the field's name, and a place for a `Page` takes whatever has what a page must have. No lists of kinds.

## How a rule knows that a field is core's own (`node own.mjs`: 267 fields, 156 of them core's)
| | |
|---|---|
| **by its type** (a config value that may be a rule is shown; else not) | nearly free for the config: 5 of 162 wrong, and as good as a list of 40 names. But 22 wrong in all. `collapse` may be a rule, and is core's |
| **by a mark on the field** | right, but 156 marks |
| **by the part it stands in** (`inner`) | right, and you see it: what is in `config` is shown. **What I'd choose** |

## What is still written by hand
- `asks`, for intents that change no value the thing has: a control opening its menu, closing More, closing an overlay. 6 of 40 things; the only exception to the rules.
- what a thing needs, what it offers, and which field is `inner`.

## Where it is weak
1. **A config field you add is shown at once**, and with whole contracts every component of that thing must take it. Good for honesty; but a field put in the wrong part is a fault the rules can't see.
2. Rule 4 says what may be asked, never that it must: a back layer nobody can press passes.
3. A wrong answer type slips through quietly: my first version turned a cover of four pictures into words. Found by looking, hence same-types.ts.
4. Data and state can't both have a name: the backend's `current` had to become `marked`. The check says so (it also says when nothing offers a need, but not whether it is really around).

Not tested: core filling contracts from this (part C); hires against it; that a need's offer is around it. `By`, `inner`, `offers`, `asks` are my words.
Run: `tsc -p .` · `node compare.mjs` · `node today.mjs type` · `node config.mjs` · `node own.mjs`
