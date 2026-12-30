---
page: podcasts
pageHash: 81775a2e8c01488e79ba76db66cecb59785aa568da3e6568c216e09244dd6f39
sonora: [kit:desktop/podcasts, kit:mobile/podcasts]
spotify: [S20, S31]
---

# Podcasts

Canvas renders: `podcasts/canvas-phone.png` (390 px) and `podcasts/canvas-desktop.png` (1440 px),
both in the app shell. Sonora UI kit renders, the design this page is compared against:
`sonora/kit-desktop-podcasts.png` and `sonora/kit-mobile-podcasts.png`. Also looked at: the page
scrolled on the phone (the local search out, the spy band on "Podcasts", the Lists), Spotify's S20 (subscribed podcasts with an unplayed dot) and S31 (the sort row).

## What the Sonora UI kit renders show

- **Mobile kit.** "Podcasts" with search and settings buttons, no tabs, an empty band, then a
  3-across grid of podcast covers captioned "Podcast · 212 eps", one with a resume bar, one "not in
  library".
- **Desktop kit.** The same grid at 190 px, 3 across, "Podcast · 212 episodes" captions.

## What the canvas page draws

The back layer holds "Podcasts" ending in the local search's button (`BackLayer search="Search your
podcasts and their episodes"`). No filter row. The front layer has a scroll-spy subheader: no band at
rest, then the section title that last passed ("Podcasts" in the scrolled look). The body: the
`SortFilterBar` "Title" with the `ViewToggle` opposite (its label opens a menu of Title, Host, Random, the current one checked), then
"Podcasts", every subscribed podcast in title order as a `MediaCard` with its unplayed count as the
caption and, when there are unplayed episodes, Sonora's accent dot on the art, as S20 marks them.
"Fleeting Verses" is a YouTube channel, captioned "YouTube · 2 unplayed". Each podcast opens its Podcast
page. Then "Lists" (The Digest first, Commute, Saved for later), each opening its List page,
ending the page. A YouTube channel is added from Search, never here.

**Empty state**, per nav.json (not drawn as an artboard): the heading and sort row stay; the Podcasts
grid gives way to one line saying there are no subscriptions, pointing to Search's podcast results.

## Differences

- Changed on purpose: every Sonora control the page binds no action to is drawn disabled, a
  card or row as much as a button: its ink at 38% and a filled one's container at 12% (Material's
  disabled state). Part C of the states item binds each such control or leaves it deliberately
  disabled.
- Matches: the 3-across phone grid of podcast covers.
- Changed on purpose: on desktop the Podcasts and Lists grids fill the front layer, where the kit's grid stops at 190 px
  columns and leaves the row's end empty. Sonora's `LayoutGrid` decides the count: as many columns
  as its 160 px minimum allows, sharing the rest, so 4 across at 184 px beside the panel at 1440 px,
  3 at 1240, 4 at 1024, 3 at 600 and 7 at 1920, as the plan's "bigger on desktop" asks.
- Changed on purpose: captions carry the unplayed count, as nav.json's Podcasts section asks, not
  "Podcast · 212 eps"; the unplayed dot follows S20.
- Changed on purpose: the kit's empty band is a scroll-spy subheader, hidden at rest.
- Changed on purpose: the kit's app-bar search is the back layer's local search, out on scroll.
- Changed on purpose: a sort row leads the grid, as in S31.
- Changed on purpose: Lists follow the podcasts (provisional in nav.json); the kit has none. Lists have no art of their own, so each shows its items' covers
  (`covers`): The Digest and Commute a 2×2 mosaic, Saved for later, all from one podcast, that cover
  alone, as Sonora's Media Cards card draws them.
- Changed on purpose: no "Not in library" podcast; a home shows only your subscriptions.
- Open: the Host sort is this page's reading of "Title, Artist or Author, Random" for podcasts.
- Open: the Downloaded filter is Android's alone and not drawn.
- Changed on purpose: the rail's head carries old Sonora's hamburger (`NavRail toggle`), `menu_open` on this labelled rail, on the heading's line; it collapses the rail to the icon rail and back. The mini-player's play and pause glyph is white (`--play-contrast`) and filled: solid bars, not the icon font's hairline outline.

## M3.requests

- Changed on purpose: an empty state, Sonora's `EmptyState`, says the library shows the podcasts you've played, subscribed to or requested, and "Go to Search" opens Search. A podcast on its way binds `status` and `tone` on its `MediaCard`, greyed as the card draws it: "Tide Tables", Searching….

## M3.requests failure

- Changed on purpose: a list that failed to load draws the page's `failed` state, on its own phone artboard, in place of the sort bar and the grid: Sonora's `EmptyState`, as Search's, with "Try again".
