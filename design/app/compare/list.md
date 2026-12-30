---
page: list
sonora: [kit:mobile/collection, kit:desktop/collection]
spotify: []
---

# List

Canvas renders: `list/canvas-phone.png` (390 px) and `list/canvas-desktop.png` (1440 px), both in
the app shell; `list/canvas-phone-mix.png` and `list/canvas-desktop-mix.png`, a mix, which was also
read in light and dark and, on the phone, scrolled to its last title. Sonora UI kit renders, the design
this page is compared against: `sonora/kit-mobile-collection.png` and
`sonora/kit-desktop-collection.png`. nav.json names no Spotify screen. Also looked at: the Episode
Rows card and the drawn Podcast page.

## What the Sonora UI kit renders show

- **Mobile kit.** "Recently added" under a back arrow and a menu, a list/grid toggle, then a
  3-across grid of mixed items with progress and "not in library" states.
- **Desktop kit.** The same grid, 190 px covers, in the backdrop with the rail and the player panel.

## What the canvas page draws

**A digest.** The heading is its name, "Morning", led by the close control. A `MediaHeader`
over a 2×2 mosaic of its episodes' covers, with "DIGEST" and "4 podcasts · 6 episodes · oldest first",
Play, which plays the digest on its own, and the menu (Play newest first, Choose podcasts, Remove Sonic
Tales, Rename, Delete digest), whose verbs act on the digest. Then "Podcasts", a shelf of its
four podcasts, each opening its page, then "Episodes": a `SortFilterBar` "Oldest first" and six
`EpisodeRow`s in the order it plays them, one of each podcast in turn, each naming its podcast, one
part-played with the time left, each opening its episode and playing the digest from there.

**A mix** (`placeholders/list.mix.json`), the same page: "Evenings", "MIX" and "2 books · 2 podcasts ·
taking turns" over its titles' covers, Play, and a menu that removes a title, renames or deletes it.
No Podcasts section and no sort row; its rows stand under "Titles", in its own order, each a book or a
podcast with its author or host, a book's length and how much is left, and, last, what it plays next.
A row opens the title's page, and its Play plays the mix from that title.

**The other kinds**, in data only: a **podcast playlist** has no Podcasts section and no sort row, and
lists its episodes in your order, dropping each once played; a **listening list** holds books and
limited-run podcasts, crosses off finished items instead of dropping them, and ends in "Add next",
recommendations to add, filterable by type. Both have Play next. No list takes away what you added
to your queue.
**Empty**: says what fills it, a book's, podcast's or episode's menu, or the digest's podcasts.

## Differences

- Changed on purpose: every Sonora control the page binds no action to is drawn disabled, a
  card or row as much as a button: its ink at 38% and a filled one's container at 12% (Material's
  disabled state). Part C of the states item binds each such control or leaves it deliberately
  disabled.
- Changed on purpose: rows, not the kit's grid of covers; a list is read in order, and each episode
  needs its synopsis and podcast.
- Changed on purpose: a `MediaHeader` heads it with Play; the kit's collection has no header. Play
  plays the list as its own source (`<Play … source>`), what you added to your queue kept. Play next
  puts a playlist or a listening list after what is playing (the web draws it disabled for now); a mix
  and a digest have none, since the server refuses both there.
- Changed on purpose: a list has no art of its own, so the header shows its items' covers
  (`covers`), four different ones as a 2×2 mosaic, as Sonora's Media Header card draws it.
- Changed on purpose: a digest's play order is its sort row, and the header's meta says it too; a mix has one
  order, its titles taking turns, so only its meta says so.
- Changed on purpose: on the phone the page sits under a top app bar, with no back layer, the
  bottom bar and mini-player kept; on desktop it keeps the Podcasts backdrop, its rail item lit.
