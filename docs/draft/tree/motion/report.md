# C. Do layout, scrolling, dragging and animation survive when components are trees?

**Yes. Nothing found that stops it.** The schemas ({ config, data, state, statePolicy, computed, contract }) stay as they are: the test
below is fed by today's contract tree, unchanged. What changes comes after the contract.

## What was run
`trees.js` (67 lines: 15 components as data) + `tree.js` (51 lines: the whole renderer) + today's own core, `steps.js`, `scroll.js`,
`choreography.json` and tokens, none of them changed. `cmp.mjs` plays the same thing in today's built mockup and in the trees, stops
both at the same 8 moments and compares boxes (numbers: `cmp.txt`). `more.mjs`: the rest.

| What | Result |
|---|---|
| Library's front layer goes down | same top, height and fade at every moment (124, 134.9, 180.3 … 544) |
| Album opens: sheet and the shape that grows | identical at every moment |
| Album opens: cover flies | same path and time; ends differ by up to 17 px, as my simplified text makes the header's middle lie lower and I left out the grid's 8 px scrollbar room |
| Wheel collapses the album's bar: height, fade, shrink | identical at 5 positions, down and back up |
| Album closes | same as opening |
| Turned back half way | goes on from where it was (334 → 333.9) |
| Tab change that swaps midway; open and leave at once; right to left | ends clean: no copy, no hidden picture, nothing running. Only the end was checked here |

**Not tested:** Now playing opening and closing (the largest rule), covers thrown into the mini player, moving a queue row, the shape
of the search field, wide screens, a finger (simulated touch doesn't scroll here), speed on a real phone, any platform but the web.

## Who decides what today
- **Core** (`core/layout.js`, 202 lines, pure) works out the big places before anything is drawn: front layer top, back-layer regions, bar height
  and progress, mini player. It gets ~17 sizes from design and **one** measurement from the drawing: the back layer's panel height
  (`BackLayer.dc.html:59`). Its results already are `computed` props (`regions`, `top`, `headerProgress`, `peekPlace`), so a tree just uses them.
- **Animations** name pieces: a component, a part design declares, or what fills a slot. Of about 120 different names, all but special ones (`source`, `app` …)
  and one (`sheetLayer.peek.nowPlaying.art`) are declared in JSON already. In a tree a part is a node with a `name`. So the rules stay word for word.
- **Scroll**: one page offset in core; the bar collapses first, then the list scrolls (`scroll.js:18`). A tree only marks its `scroll` piece.
- **Dragging**: only three things are dragged: the scrollbar, a queue row, the seek bar. **No sheet is dragged by finger today**, so
  the earlier "dragging a sheet needs its own code" was about something the app doesn't have.

## Hurdles
**Stops it:** none found.

**Costs work**
1. *Core asks composition for sizes by place* (`layout.js:22–198`, via `compose.js:58`: contract + page + within). Without placements that
   question has no answer. → Ask the tree: "the component that fulfils this page's header" → its height. Same numbers. Not built.
2. *These sizes must be known before drawing*, so a bar, row or rail that core places can't get its height from its content. Already so today. A
   component core places must say its height; all others can be as tall as what is in them.
3. *Values that follow the scroll* (the header's fade, shrink, title, shadow) are sums in `Header.dc.html:139–152`. → A tree value "from a
   to b, by this number": `{ by: '$p.progress', from: 1, to: 0 }`. Worked. The API has a `progress` clock for this that nothing uses; one of the two should do it.
4. *A tree must allow some measuring.* About ten places: menu placing (Menu:33), tab underline (TabBar:29), picked chip or tab scrolled into view,
   short words when there is no room (Badge:24), columns from width (GridLayout:54), a row's end (ListRow:71), Header's middle item (Header:81,119), following the lyrics
   (BottomSheet:42–62), panel height. → Each is a named ability of a basic piece (`keepInView`, `columns: { max: 140 }`, `elseWhenTight`, `placeNear`),
   written once per platform. Flutter has the same: LayoutBuilder, Scrollable.ensureVisible, CustomMultiChildLayout, CompositedTransformFollower.
5. *Each platform needs its own animation player.* True today (`steps.js`, 1369 lines). Trees help: "a still copy of how it was" can be the old tree
   drawn again with its old values, where the web copies HTML. Flutter's Hero likewise draws a widget in an overlay during the flight.

**Small, but the format must say it**
6. One element per named piece: a wrapper around it breaks tweens of `top`, `width` and the like.
7. Things keep their identity by core's node key; without it a change redraws instead of moves.
8. Pieces that exist only for motion (`frontLayer.surface`, hidden) must be writable.
9. 91 of 385 names in the rules go through a slot into another component (`backLayer.header.title`). They depend on the composition, and 7 of 36 rules name
   this app's own things (`player`, `nowPlaying`, `Dedede`). So part of choreography belongs to `app/`. True today too; trees make it checkable: walk the tree.

## Code that stays code (once per platform)
animation player · scroll with a collapsing bar and its scrollbar · moving a row · press, ripple, focus · the measuring abilities in 4.

## Flutter (api.flutter.dev, docs.flutter.dev; read 2 Jan 2027)
- Constraints go down, sizes go up, the parent sets the position; "a widget can't know its own position". Core's layout fits: it is the parent.
- Collapsing bar: SliverPersistentHeaderDelegate.build gets `shrinkOffset`, and the widget works out its look from it: our `progress`.
- NestedScrollView links an outer and an inner scroll: our "bar first, then list". ReorderableListView: rows need keys, as in 7.
- Hero: pairs by tag, a rectangle tween, drawn in an overlay: our `travel`.
- Its own "widgets as data" package, rfw, leaves animation values and scroll controllers to built-in widgets (from search results, not checked in full): the same split as above.
