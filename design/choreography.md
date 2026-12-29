# Choreography

choreography.json says which piece does what, when: each rule matches one kind of state change and lists its steps (the five
blocks: `tween`, `travel`, `swap`, `reveal`, `keep`; api.d.ts "17.0 MOTION AS STEPS"). `sequences` are steps several rules share.

## Moving from where it was

A move that gives no start begins where the piece is on screen before the change, and one that gives no end stops where the
piece is after it, so a move cut short by the next one goes on from where it got to. What no rule names changes at once.

## Coming into the app (`app.launch`, `app.session`)

The launch screen, or the sign-in page once signed in, stays over the app until this is over, and takes no input. Its fill,
text and logo fade out. When the fill has gone, the back layer's content fades in while rising, then,
one short step after another, the front layer (or an app-bar page), the navigation (the rail from the start side, the bar
from below) and the sheet's peek or card. Launched while signed out, only the logo moves, taking the sign-in page's colour, onto its logo, emphasized and slow. With
reduced motion it is a short, plain cross.

## Showing more of the back layer (`backLayer.expanded`, `backLayer.openMore`)

The front layer slides to its new height and its scrim fades with it; the back layer's header, controls, buttons and panel
move, grow and fade to their new places. With reduced motion all of it changes at once.

The same moves (without the fade of the back layer's parts) go with every change that alters those heights: opening and
closing a backdrop page, changing a param. Switching deck moves only the front layer, the header and the peek card: the new
deck's controls fade in where they belong.

## Hiding the back header (`backLayer.headerHidden`)

A scroll that hides or shows the back header slides the back layer's parts and the front layer by the header's height,
quickly; the scrolling itself stays direct.

## The Up next sheet (`pageSheet.expanded`)

The sheet slides up over the player, or back down, emphasized and slow; the header and body it covers fade out quickly while
the peek row fades in, and the other way round. With reduced motion all of it changes at once.

## Moving a row (`rowDrag`)

A row taken by its handle lifts at once (its fill and shadow come in quickly) and follows the pointer; the rows it passes
slide out of its way, and let go it slides into the place made for it. Moved by the arrow keys, or with reduced motion, it
is simply in its new place.

## Signing out (`app.session`)

The sign-in page fades in over the app, which stays as it was until it is covered, so the screen never goes dark between two
light pages. With reduced motion it is the same, shorter.

## Fading through (`swap`)

The old fades out, the change happens, and only then the new comes in, growing a little where the rule says so.

- Switching deck (`app.activeDeck`): the back layer and the front layer's content (the front surface stays); an app-bar
  page over them fades without growing.
- Changing a param (`page.params`): the front layer's content, in place (`motion: swap`). With `motion: slide` (tabs) the
  old leaves to one side and the new arrives from the other, toward the direction of travel; no direction, no motion.
  In the player its tabs slide what is in its own sheet, and the page under it stays still; on any other app-bar page the new
  content is there at once.

With reduced motion each is a short, plain cross through the same pieces, and leaving the launch screen or the sign-in
page is one too.

## The top row between the decks

The main decks share one top row: the same buttons and the same search field, so nothing in it plays when the deck changes. The field
widens and its neighbours go while the text cursor is in it, and back, by the header's own motion (`header`: itemWidth, itemOpacity),
on whichever deck that is. A page opened from a deck has no search bar: it fades out as the page opens, and in on going back.

## Opening a page and going back (`deck.stack`, `layer.stack`: a backdrop page)

Opening (the stack grew) and going back (it shrank) are two rules, the same but for the entrance.

- The image of what was tapped lifts and flies, straight, onto the new page's large image; going back, from the large
  image onto the item the page was opened from. Where the header, its find field, a group's heading, the bar, the Now
  playing peek or a scrolling edge hides a part of it, it slides out from behind that, and in behind it at the landing. Where
  its way crosses that edge (the header, on the way up), it is whole soon after it leaves and until shortly before it lands.
- The back layer's details, buttons, controls and panel, and the front layer's content, fade through; the front layer's
  surface stays, visible the whole way, and moves to its new height.
- The back header's items and title fade through only where they differ: one found on both pages stays, sliding if its
  place changes.
- Opening, the back layer's header, buttons and controls also rise into place, one after another, after a short wait.

## Opening an app-bar page and leaving it (`deck.stack`, `app.activeDeck`)

The page grows out of the front layer, at once and medium: the surface under it, and the page below its top row, are cut to
the front layer's shape and open up to the shape of the page's sheet, which slides up from the front layer's top as they do.
What is left of the back layer (its title, glow, buttons, tabs) and the front layer's content fade out, so nothing dark covers
what is still showing; the page's top row fades in over the one it replaces, and the page's rows and what is on its sheet fade
in after it. The image of what was tapped flies, straight, onto the page's large image.

Leaving it, by going back or by switching deck, is the same read backwards: a still copy of the page shrinks into the front
layer, fading as it goes, and the content fades back in; the large image flies back to the item it was opened from. With
reduced motion it changes at once. A title showing in its top row goes at once, so that it never lies over what that row
gives way to.

## Opening and closing layers (`layer.open`)

The drawer slides in from the start side while its scrim fades; the account page slides up from the bottom; the bar along
the bottom slides away when something covers it. What gives way moves with them: the page beside it
narrows (long, emphasized), and an app-bar page's frame follows. With reduced motion only the scrim fades.

The rail showing its labels (`navigation.expanded`) widens, and what lies beside it gives way on the same clock (long,
emphasized): the page, an app-bar page's frame, an open fullscreen layer and the floating peek. With reduced motion it changes at once.

Settings is revealed by a circle that grows from what opened it (with no such control, from the start of its header) until it
covers the page, long, standard; closing is the same circle shrinking back to where it
started. The bar along the bottom slides away with it. With reduced motion it changes at once.

Now playing grows from its peek into the player, emphasized and very slow: a bottom sheet rises and its corners straighten, a
side sheet slides in and its scrim fades. The cover flies between the peek row and the page, on
the sheet's own clock, so it stays inside it. On opening the row's words and buttons fade out at once and the page fades in after them,
the corners stay round until the sheet has all but arrived, and the pill's colour gives way to the page's last of all, on the page's own sheet too;
on closing the page fades out and the row in at once (sequence playerMoves). While the page's own sheet is up, the cover flies from or to
the small row above it. What is beside a side sheet narrows and widens with it, on its clock. With reduced motion only those fades play,
quickly.

The floating peek card moves to its new place with the same slow, emphasized move, whatever moved it: a layer, or a change to
the back layer.

## Dialogs, menus and snackbars (`app.overlays`)

One that opens fades in, slowing down; one that closes fades out, speeding up, and is gone when the fade ends. Both are short,
and the same with reduced motion.

## Playing or queueing (`player.queue`)

Every position starts with `throwIntoPeek`:

What flies is what starts playing: the pressed item's image, or, where the pressed row has none (a song, a chapter), the row itself. The
row is cut to the shrinking box as its words fade out, and the image of its album or book comes in; both are done when it starts to
fall. With a page's Play button it is the page's cover, and nothing flies while that isn't shown.

1. A copy of the source's image, casting a shadow, shrinks to the peek art's size on its way to
   right above its place in the Now playing peek, in a straight line, and falls onto it (`drop`), straight down. The fall
   picks up speed the same way however far it is, up to a top speed it then keeps. Until it falls the peek cuts it off. By position it lands on the art (`now`), beside it
   (`next`) or where the last control was (`last`), and becomes part of the peek.
2. The peek's art shows what it showed before until the copy lands: an empty peek gets its image only then.
3. The peek dips and springs back.

`next`: as it starts to fall, title and subtitle slide aside. After a rest the copy slides under the art, which shades
it, while the title and then the subtitle slide back.

`last`: as it starts to fall, the controls slide aside one after another, the end-most first, with the cover (the peek's
colour) under them, moving with the start-most one and hiding the text; its shadow shows only while it covers text. After a rest they slide back all together, and the copy is
seen only past the end of the first control to move, which shades it.

`now`: the peek keeps the look it had (art, title, subtitle, controls; `keep`) until the copy lands, then all of it changes at once, and
the copy fades out over the new art. With reduced motion none of this plays.
