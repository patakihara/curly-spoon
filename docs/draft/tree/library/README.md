# B · Library drawn from trees (2 Jan 2027)
Works. Library on a phone is drawn from data by 11 basic pieces, fed by core's real contract tree, and matches today's mockup.
side.png: today | trees, closed; today | trees, open. Run: `node compare.mjs library,libraryOpen,library+list [light]`, `node press.mjs`.

## Match (360 x 720, pixels off by more than 8 of 255)
12 states (grid, list, back layer open, artists, songs, audiobooks, a filter on, empty, loading, requests with badges), dark (the light pictures were dark too: see ../redraw/README.md):
0.21 to 0.44 %, all but ~0.1 % of it two texts ("Search", the front title) half a pixel lower. Cause: today's Header has a 1 px line under its row that
pushes them up (Header.dc.html, `border-bottom:1px solid`). With that line taken out of today's drawing: 0.00 % in 6 states, at most 0.14 % in the others
(the empty state's icon 1 px off, a book's progress bar). Requests: up to 1.1 % in some runs, because today's own drawing differs from run to run there
(tab bar scroll kept from the scene before, a badge measured before its font has loaded).
Presses in the trees' drawing (tab, filter button, chips, switch, front header) go through the app's own actions: both drawings then show the same words.
The trees were written for three states; the other nine needed 4 additions (last row, fits-or-short, keep in view, empty/loading forms), no change of shape.

## Size
components.json 34 trees, 122 lines, 13.6 KB · composition.json (Library + app around it) 36 lines, 2.6 KB.
Platform: pieces.js 125 lines. Glue to today's core: renderer.js 60 lines (goes once core gives this itself).
Today: 36 .dc.html files, 839 lines / 95 KB without comments and boilerplate (1,578 / 167 KB with), plus draw.js 165 and interactive.js 119.
Not equal measures: today's files also do the animations, hidden-but-kept items, RTL mirroring, wide screens, album headers, ripple, and more kinds of row.

## The schema shape is untouched
Input is today's { config, data, state, statePolicy, computed, contract } as core fills it. No new config field was needed for Library.
"Fulfils the config" can be checked: renderer.js lists what core gives, shown, that the composition has no place for. In Library: nothing but two row wrappers
that turned out needless (around the tabs and the switch) and the peek's detail (below).

## Hurdles
Stops it: none found for a still Library screen.
Costs:
1. Who places. Core says where the back layer's regions, the front layer and the mini player are (regions, top, peekPlace); the trees take those numbers.
   Core in turn needs the panel's measured height, which today's drawing (mounted beside) reported. See C. A tree could say `reports: "panel"`.
2. A parent that takes a child apart. The mini player is a header in the config, but its row needs the detail's words and image: SheetLayer.dc.html peekView.
   Here done by hand (LENT). Answer: the peek's contract gives title, subtitle, image, and its buttons as children.
3. Values today's drawing files work out first (GIVES in renderer.js, 5 components): is the index shown, does a cover have marks, percent, is it loading.
   Answer: `computed` in the contract, where they are about the thing; the rest the tree can say with `if`.
4. What a holder says of its children: `wear` (a header gives its buttons a round fill) and `give` (extra room beside the index, last in its group).
   Flutter does the first by themes, the second by constructor arguments. Needed both; the first could be a component `roundButton` instead.
5. Groups. The contract gives a flat list of items and a count per group; the tree had to slice. Answer: children: groups, each holding its items.
6. Options of a control are strings; drawn, they are children (chip, tab). `options: "chip"` in the composition does it. The line under the chosen tab
   became part of the tab, which needs no measuring when still; sliding between tabs is C's.
Small:
7. Named behaviours, 5: press (with its states), grid columns by widest column (the same rule as Flutter's SliverGridDelegateWithMaxCrossAxisExtent),
   sticky, keepsInView, orElse/fits (the short word where the long one has no room).
8. Names clash in the config: the text `tab` and the param `tab`; a text is called `text`. Told apart by component kin here. Needs unique names per page.
9. Look values are CSS strings once resolved ("0 16px 12px", shadows, font stacks). Another platform needs them as lists, which the design JSON has.
10. Two numbers hid in today's drawing: 6 px at each side of a tab is the browser's own default (the design says padX 16, read by nobody), and a 48 px slot.

## Not tested
Animations, hover and ripple, scroll-linked bar, RTL, wide screens, range and date fields (a slider piece is missing; libraryYears shows the gap), a More open,
something playing, keeping drawn pieces between draws (everything is drawn anew each time), speed. No other page. No outside review.
