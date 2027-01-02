# Yes: a component can fill a child's contract itself, without a slot. The app already does it; only nothing says so.

The best example is the **little player**. Tried: drawn by a hire that says so, it looks the same as today's (little-player.png: today | tried).

## Is her sentence right?
"`children` = the contracts of the things whose configs this thing's config holds." True for **30 of 49** child fields (`node fields.mjs`). The rest:
- 4 are in another thing's config: a row's menu and buttons (the list's), an empty list's button (the list's), the navigation's destinations (the app's).
- 15 are in no config as such: the songs of a list and a shelf (from the backend), their groups, a control's options, the page on top, an open menu.

So say it so: **a child is another thing that belongs to this one. Mostly the config holds it; else core makes it or the backend sends it.**

## Who fills a child's contract: two ways
1. **A slot.** The component has a place. The child's own hire decides what is drawn there. A front header: its items.
2. **The component itself.** It has a text, a picture, and the child's words go in them.

Today way 2 is hidden in drawing files. For the little player, composition says that `detailHeader` (its form `peek`) draws the detail. That is never drawn:
`SheetLayer.dc.html` takes the title, subtitle and picture out of it and gives them to `nowPlaying`. So that hire and that form of the component exist for nothing.

## Three real examples
**1. The little player.** Its contract is a header: a detail (the song) and two buttons. The song is filled by the component itself, the buttons go in a slot.
```
"littlePlayer": {
  "for": "header",
  "use": "nowPlaying",
  "with": { "detail": {
    "title": "$title",
    "subtitle": "$subtitle",
    "image": "$image" } },
  "controls": { "each": "items" },
  "open": "sheetLayer.openLayer"
}
```
(The trial also names `iconAction` for the buttons; with default hires it needn't.) `with` names the child, and `$` is then that child. With it the extra thing `Peek`, which my earlier draft had to invent, isn't needed.
**2. The sign-in page.** Its text and its button are two things in the page's body. The component has one place for each, so it takes the words of the one and the press of the other. (Not drawn.)
**3. The other way round: a carousel.** It draws its cards itself, and shouldn't. Composition names `gridCard` for them, and that isn't used. So one card is written twice and they already differ: 140 wide with a title of 14 in `gridCard`, 124 with 13 in `carousel`. A slot would leave one.

Chips and tabs look like way 2, but aren't: each option has states (picked, pressed), so each is best a small component of its own, in a slot.

## Rule of thumb
**Fill it yourself** when there is just one, it is words or a picture, and they are part of this component's own layout.
**Use a slot** when there can be many, when it can be more than one sort of thing, when the same thing is drawn elsewhere too, or when it is pressed: hover, busy and disabled belong to whatever is pressed.
A button that is always there (a dialog's two) is neither: it is no child.

## Does the type check still hold the contract?
Yes. `with` is checked against the child's contract and the component's props: 304 checks, 0 errors, and all 8 mistakes planted in it are caught (a wrong name, a child that isn't there, a prop given twice, `with` taken out …).
It can also be strict (`check-trees.mjs mandatory`): everything in the child's contract must be used. The little player then fails, rightly: it leaves out 5 of the detail's 8 parts (heading, meta, progress, badge, link). So "mandatory" bites here too; see part B.

## What the trial showed
| | |
|---|---|
| the little player alone, 5 states (nothing playing, playing, Hebrew, light, larger text) | 0 to 0.9% of pixels differ, exactly as many as with `Peek`; the difference I see is the page behind its corners, as the test page lacks Search |
| pressed | the player opens |
| `with` taken out | 6 to 12% differ: it is noticed |

## Costs
1. Pressing the little player asks the **layer** to open. A header can't ask for that, so a hire must be able to name an intent of something around it (`sheetLayer.openLayer`), as contract paths already do. The check accepts any thing's intents, not only those really around: still to tighten.
2. A child that isn't there or is hidden gives nothing: the component's pieces need an `if`.
3. Animations know a piece by the component's name. `nowPlaying.title` stays; nothing can move "the detail", as it isn't there as a thing. Not a problem today.
4. `with` is my word. Others: `fills`, `itself`.

## Not tested
Sign-in and the carousel drawn this way; a child's child; its opening and closing (../../flutter/player did that with `Peek`); `with` for a list. No outside review. No app file changed.
Run: `cd draw && node mini.mjs` · `cd draw/types && node check-trees.mjs [mandatory]`
