# A · Hires as one tree per contract
Sofia, 2027-01-02: a hire is now called an **app component** and a component a **bare component**. `types.ts` is their type tree, checked by `check-types.mjs`.

**It works, and it is what I'd choose.** The whole app fits in 116 small trees, one file of 175 lines, for 29 contracts. For all 28,050 things drawn it picks the same
component, settings, places and connections as today. It isn't shorter than one big tree, but an exception can only change what stands directly in the tree that says it.

## How it works
- A **hire** is a small tree for one contract. It names a component, connects it, and says where the children go.
- Every contract has one **default** hire. A tree that says nothing of a child gets that.
- An **exception** stands in the parent's tree. Look there, then at the default. Nothing further out is ever read.
```
"deckHeader": { "contract": "header", "bareComponent": "backHeader",
  "start": ["menu"], "middle": ["search"], "end": ["rest"],   ← places
  "items": { "search": "searchButton", "tab": "tabTitle" } }  ← exceptions, by name
"dialog": { "contract": "overlay", "bareComponent": "dialog",
  "confirm": "filledButton", "cancel": "plainButton" }        ← exceptions, by child
"library": { "like": "deck",                                  ← the same, but
  "back": { "like": "backLayer",
    "panel": { "like": "panelRow", "controls": { "sort": "dropdown" } } } }
```
## 1. Does the parent always decide? Nearly
9,794 things in 58 scenes are 206 different cases (today's parent, slot, what the child is). 5 were undecided: one by screen width, and four because one parent does two jobs:
the person page's header, the sheet's empty message, rows in a layer or an album, Sort by in Library. In each the parent becomes two hires. Nothing was left that can't be said so.

## 2. Checked (`node check.mjs`, `MORE=1 node check.mjs`)
58 scenes: 9,794 of 9,794 the same. With every overlay, every layer page and a shelf's own page too: 28,050 of 28,050. Six planted mistakes: all noticed.
Icons are left out (one list, undecided). Looks such as `tonalButton` are components here, as in the earlier draft; about 30 of those don't exist yet.
Never drawn, so not checked: `playRowButton`, `checklistOne`, and the two defaults `detail` and `menuItem`, which no screen reaches today either.

## 3. Against one big tree (`node compare.mjs`)
| | lines | to know what draws a thing |
|---|---|---|
| **a tree per contract** | 175; 107 without the 68 that only connect one component | its parent's tree, then the default. From nothing: 4 steps up on average, 7 at most |
| one nested tree, inner beats outer (the earlier draft) | 114, plus connecting 94 pairs of contract and component | the same number of steps, but every level out to the top may hold the answer |
| each page written out, no defaults | 275 entries, **114 of them said again** on another page | one |
| today | 4,371 | 77 placements read on average, 181 at most |

So Sofia's guess is right: page by page, 4 of 10 entries would be repeats. Defaults stop that in both of the first two. What differs is reach: in the nested tree, a line under
"appBarPage" changes buttons five levels down. Here it can't.

## 4. The exceptions, 137 in all
by parent 47 (a dialog's confirm) · by name 46 (Now playing's play button; 26 of them are buttons in three trees) · by sort 30 (a yes/no setting is a switch) · by page 8 · by screen width 4 · by state 2 (the rail, open or folded)
Seven words cover them: `contract`, `bareComponent`, `like`, `by`, `is`, `otherwise`, `rest`. Width, sort, state and page are all the same thing, a choice by a value:
`{ "by": "width", "is": { "narrow": "navBar", "wide": "navRail" } }`.
Page exceptions are one short list, in the default hire of the page's contract: library, person, shelf; album for collection and episode; gate for sign-in.

## Where it is weak
1. **A deep exception has to name the way there.** Library's Sort by needs three levels (above). It is the only one that deep; the others need two.
2. **Two things can share a name.** Search has a button and a field both called `search`. I let a hire for another contract be passed over; renaming one is clearer.
3. **A child and an event can share a name**: the sheet's `follow` is both. One must be renamed.
4. **Many hires say almost nothing.** 33 of the 116 are another tree with only the component swapped, half of them buttons. If a place could name a component directly, and the contract's default
   said how to connect it, those 33 would go. Not tried.
5. `like` copies another tree, so changing `backLayer` changes Library's too. That is wanted here, but one must know it.

## My choices, not Sofia's
The seven words · children's hires and places written apart (`items` and `start`) · page exceptions in the page's default hire.
Not tested: nothing was drawn from this file (the picks were compared, not pictures); no types for it; that core could ask it for sizes.
Files: hires.json · lookup.mjs (the whole lookup, about 25 lines) · check.mjs · more.mjs (the extra screens) · decides.mjs (1) · compare.mjs (3, 4; `LIST=1` lists them).
