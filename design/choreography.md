# Choreography

choreography.json says which piece does what, when: each rule matches one kind of state change and lists its steps (the four
blocks: `tween`, `travel`, `swap`, `reveal`; api.d.ts "17.0 MOTION AS STEPS"). `sequences` are steps several rules share.

## Fading through (`swap`)

The old fades out, the change happens, and only then the new comes in, growing a little where the rule says so.

- Switching deck (`app.activeDeck`): the back layer and the front layer's content (the front surface stays); an app-bar
  page over them fades without growing.
- Changing a param (`page.params`): the front layer's content, in place (`motion: swap`). With `motion: slide` (tabs) the
  old leaves to one side and the new arrives from the other, toward the direction of travel; no direction, no motion.
- Signing out (`app.session`): the app, then the sign-in page.

With reduced motion each is a short, plain cross through the same pieces, and leaving the launch screen or the sign-in
page is one too.

## Playing or queueing (`player.queue`)

Every position starts with `throwIntoPeek`:

1. A copy of the source's image, casting a shadow, is thrown (`drop`): straight up from the original, round a semicircle as
   wide as the way across, straight down onto its place in the Now playing peek. It speeds up as it goes and takes the peek
   art's size by the top of the arc; until then the peek cuts it off. By position it lands on the art (`now`), beside it
   (`next`) or where the last control was (`last`), and becomes part of the peek.
2. The peek's art shows what it showed before until the copy lands: an empty peek gets its image only then.
3. The peek dips and springs back.

`next`: from the top of the arc, title and subtitle slide aside. After a rest the copy slides under the art, which shades
it, while the title and then the subtitle slide back.

`last`: from the top of the arc, the controls slide aside one after another, the end-most first, with the cover (the peek's
colour) under them, moving with the start-most one and hiding the text; its shadow shows only while it covers text. After a rest they slide back, and the copy is
seen only past the end of the first control to move, which shades it.

`now` ends with the dip. With reduced motion none of this plays.
