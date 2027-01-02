# Hurdles seen in the drawing files

None stops it. None touches a thing's schema (config, data, state, statePolicy, computed, contract). In order of cost:

1. **A parent changes how its children look.** Seven places: Header fills and rounds its buttons, makes two a split pair, turns bottom
   buttons into circles (Header 125, 145); PanelRow makes chips wrap (15-16); NavBar hides its items' labels (10); NavRail folds and fills
   drawer items (16, 19); Drawer fills them (34); ListLayout gives rows room for the index; FrontLayer gives its header a line.
   Best answer: the child has it as a setting of its own (`wraps`, `bare`, `folded`, `filled`, `circle`), and the tree sets it where it
   places the child. For children a parent can't know, such as a header's items, the place has the setting.
2. **A parent takes its children apart and draws them itself.** SignInPage (30) and Drawer (33) dig two levels into the page for title and
   buttons; SheetLayer's `peekView` (39) and AppBarPage's `mini` (108, 124) pull title, picture and controls out of a header; AppBarPage
   gathers loose buttons into a row (119); Carousel (15-16) draws its entries itself, though composition says `gridCard` draws them.
   Best answer: these become trees of the app's own (the composition). They keep today's contracts: the sign-in page's tree places "the
   header's title" and "the body's button" by name. So a tree must be able to place a child's child. That is the one thing here that is
   not in Flutter's pattern, and the one to judge.
3. **Three files calculate**: Header (66 lines), Menu, Morph. Best answer: a basic piece each (bar, popup, morph), written once per platform.
4. **Measuring.** 11 files measure the screen. App's is a browser repair. Six go by choice of piece: GridLayout (grid by largest width),
   ListRow (buttons in the row), TabBar (line as wide as the picked), both chip rows (keep in view), Menu (popup). Left: Badge (text that
   fits), Header (bar), BottomSheet (follow), BackLayer (core asks for the panel's height; part C).
5. **The press layer.** Today a sibling laid over the row (ListItem), with buttons lifted above it by z-index. Best answer: press wraps the
   tree and the innermost press wins. On the web it then can't be a `<button>`, as a button inside a button isn't valid HTML.
6. **Groups.** Lists get items and, in `computed.groups`, counts, and cut the items up themselves (ListLayout 40, GridLayout 48). Best
   answer: "once for each group" does the cutting, so the contract stays as it is.
7. **Easily lost**: roles and labels, right-to-left, larger text (`enlarged` frees the line limits), a chip's check still seen as it
   closes, the keyboard's place when a field closes.

Not tested: nothing here was drawn (part B draws Library). Not looked at: speed of large trees; whether these pieces are enough on Android;
the components' JSON beyond what the files read.
