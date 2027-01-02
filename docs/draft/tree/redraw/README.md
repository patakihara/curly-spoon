# Library redrawn from the final contracts (2 Jan 2027)
What library/ drew from today's contracts is drawn here from api/'s: things.js fills them from core's state, composition.json and
component-trees.json say the rest, pieces.js puts it on the page. side.png: today | trees | difference, in Hebrew. The app is unchanged.
Run: `node compare.mjs library,libraryOpen+he+light` · `node hover.mjs` · `node keys.mjs` · `node speed.mjs 6 20` (6 times slower, 300 albums) · `cd types && node check-trees.mjs`

## It works
| | |
|---|---|
| 24 states (11 in English, the same 11 in Hebrew, 2 with larger text) dark, 16 of them light (light.png) | every state at most 0.9 % of pixels off. With today's 1 px line under the header taken out: 0.00 % in the dark (light not run so) in all but two kinds: the empty state's icon (1 px) and the line my own patch wrongly adds under an open back layer |
| Right-to-left | nothing mirrors by itself: every side is written as start or end, so only icons that point along the reading direction are turned (the list design already has) |
| Hover and press, 6 screens dark and 3 light, everything that can be pressed | the same, to a few pixels at round corners. Two differ: the search field (the trees show a press, today's drawing file never does, though its design says so) and the switch row (today's is 4 px wider on each side) |
| Keyboard | the same stops and names, in the same order, except: the front header is one stop (today it is two with one name), things hidden while the back layer is open are no stops (today they are), "Sort by: Name" is only "Sort by" |
| Enter, space and clicks | both drawings show the same words after 10 of 11 presses. The 11th (Audiobooks) differs by how far today's copy was still scrolled |
| A change redraws only what differs | a chip keeps its keyboard focus when the list is sorted anew |

## Speed: mine / today's, in ms (headless Chrome, core's own work in both)
| | normal | 6x slower | 6x slower, 300 albums |
|---|---|---|---|
| first drawing | 16 / 24 (the very first: 66 / 48) | 115 / 132 | 573 / 570 (the very first: 956 / 562) |
| sort | 13 / 24 | 94 / 164 | 510 / 843 |
| list or grid | 16 / 33 | 107 / 214 | 803 / 1262 |
| another tab | 14 / 48 | 101 / 326 | 530 / 1579 |
| back layer | 11 / 22 | 86 / 154 | 299 / 597 |

Half the page elements (254 against 568). Working out the trees is the smaller part; putting elements on the page is the larger. Not like for like:
today's also prepares its animations. With 300 albums both are slow: neither draws only what is in view. That is needed either way.

## What had to change (all in this folder's copies)
**Mistakes in api/, found only by drawing. The type check had passed all four:**
1. `panel`: `only: ["sort"]` and then `left` put Sort by first. A list with an exception must keep its order → `each` with `but: { "sort": … }`.
2. A bar's width was `{ percent: "$progress" }`, but progress is 0 to 1 → `{ share: … }`.
3. The title in the header had no size, so it got another font.
4. "More" was called "Genre" by a screen reader: `label` connected by itself to the control's label. This is the danger api/README names (hurdle 2), met for real.

**Words the tree form lacked:** `feels` (whose look a press has: a header row feels like a list item) · `reads` (a player's buttons stay left to right) ·
`inert` (a collapsed front layer answers nothing but a tap on its header) · `keys: false` · `label` on any component · `loading` on gridGroup · `@enlarged` in every look.
With them: 302 checks, 0 errors, 15 of 15 planted mistakes still caught.

**To settle:**
- Names that mean two things: `row`, `menu`, `dialog`, `app` are both a component of design and one of the app; `padX` is both a prop and something its holder says. Each needs a rule or other names.
- `"page": "library"` doesn't say which child it takes. Write `{ "from": "deck", "use": "library" }`.
- A control and the row it is in go by one name; `from` means the control, `only` the row.
- Lists of sides come out of design as one CSS string ("0 16px 0 4px"); I split it. Another platform needs the list itself.

## Size
pieces.js 165 lines, all a platform writes for this screen without its animations · values.js 27 · compose.js 80 · things.js 47 (goes once core fills the contracts itself).
component-trees.json 38 long lines · composition.json 72.

**Correction to library/README.md:** its light pictures were dark (the app's theme is set to dark, so the browser's wish changes nothing). Light is
checked here, with `+light`. Now and then the little player's two lines differ for one picture (about 0.6 %), when its font has not loaded yet: run again.

## Not tested
Animations and ripple, scroll position kept per tab, a finger, wide screens, a real phone, More open, ranges and dates, something playing, other pages. Hover needs a device with a mouse: a phone has none, in both.
No outside review.
