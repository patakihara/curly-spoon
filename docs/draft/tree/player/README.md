# D · Now playing drawn from trees (2 Jan 2027)
**It works, and nothing stopped it.** The player's components are data here (trees.js, 98 lines: 19 written here, the rest from ../motion). Core, the
animation player, all animation rules and the tokens are today's, unchanged; the contracts too. Nothing in the app changed.

The pictures (today beside trees) aren't kept here; `PICS=1 node cmp.mjs phone` makes them.

## Checked
`node cmp.mjs phone|tablet|window|desktop` plays the same change in today's app and in the trees, stops both at the same 11 moments, and compares 17 to 20 pieces:
place and size (0.5 px), strength, corners, colour, shadow and cut. `BENCH='&wrong' node cmp.mjs phone` moves one thing 4 px: it is noticed.

| change | phone | wide: beside the content (1100), over it with a scrim (720 touch), by its handle (720 mouse) |
|---|---|---|
| play now: the cover falls into the little player | same | same |
| play next: it slides in beside the cover | same | same |
| add to queue: the buttons move aside, play before skip | same | same |
| the little player becomes the page | same | same |
| the page becomes the little player | same | same but for the cover (below) |
| its Up next sheet goes up, and closing from there | same | same but for the cover (below) |

`node more.mjs` (phone): turned back half way it goes on from where it was (164.8 → 165.3); nothing is left over at the end of any of them; a new song's old cover
stays until the new one lands, at the same moment (829 and 825 ms); in Hebrew it opens, mirrored, and ends clean (not compared with today's).

**A fault in today's app, found by this:** on a wide screen, closing the player shrinks the big cover into the top corner of the side sheet, onto a row nobody
can see. SheetLayer.dc.html draws the little player's row in the side sheet too, at opacity 0, and the rule finds it there. The tree has no such row, so the cover just leaves with the
sheet. With the row added (`BENCH='&peek'`) the trees do the same as today: 0 differences.

## What it took (none needs a new config field)
1. **The little player is shown in two or three places** (the pill or card; the bar over the raised sheet; today also the unseen row). Each wants the same words, picture and buttons.
   → It must be a thing of its own, as `Peek` is in ../api, that a tree anywhere inside the layer can use. Here put together by hand (bench.html `compose`).
2. **The page's body is one list in the config** (cover, seek bar, five buttons, a card). Where each goes is said by the composition, by name: `art`, `seek`, `controls`, `below`.
3. **What lies over what.** A tree says it by order; no z-index was needed, if each `stack` is closed (nothing in it reaches over what comes after it). Without that, a list's sticky letter showed through the page.
4. **Places from core**: the closed player's place, the screen's size, the side sheet's form. Used as they are.
5. **A component's own animation** (the little cover making room) is told to the animation player after each drawing: one word on a piece, `moves`.
6. **What a place says to what it holds**: a look (`wear`: round filled buttons) and a value (`give`: where the sheet's top is).
7. The format needed these besides part B's and C's: `let` (a value used several times), `all`/`any`/`not`/`sum`, "100 % less 70", m:ss times, `off` (can't be pressed), a slider.
8. One word must mean one thing for every piece: `stretch` meant a font's width and a box's, and quietly broke a title.
9. A number only the drawing code knew: the big play button's icon, 24.

## Size
trees.js 98 lines, renderer 69 (../motion's 51 included), bench 60. Today these 11 components have about 356 lines of markup and code without comments, but they also do
what isn't tested below, so the two don't measure the same.

## Simplified here, so not compared
The album page's rows and glow, the bottom bar's and the rail's items, the Library header, the sheet's list. Title and text widths in the page, and icons, were only looked at.

## Not tested
Songs thrown from a row, moving a queue row, dragging the seek bar, lyrics that follow the song, opening by the mouse on the edge handle, press and hover looks, reduced motion, speed on a real phone, any platform but the web. No outside review.
Run from scratchpad: needs `repo/` = ../motion's clone with tools/setup-cloud.sh and tools/build.sh run in it.
