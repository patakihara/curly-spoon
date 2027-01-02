# The app-config, with every object component-like
An experiment (2 January 2027). The app itself is unchanged.

| file | what |
|---|---|
| app.json | the whole app-config in the new form: 1,212 lines, 37 KB (today 2,866 lines, 63 KB without spaces) |
| schemas.ts | every schema; `Contract` is one rule for all |
| draw/app-components.json | what draws it: the phone, Library, the lists, the little player |
| backend.json | what the backend would say: Library's filters, a list's groups |
| where.json | for the test only: where things go on the other pages, until they have app components |
| make.mjs, words.mjs, today.mjs | today's config → app.json, and back |

## The shape
- Each object is one schema: config, data, state, statePolicy, computed, contract. An object is known by where it stands, so there is no `kind`, and it has a name, so there are no `items`.
- A page is a back layer (what you set) and a front layer (what you get). That holds for all 25: Now playing is one too, its sheet is its front layer.
- A back or front layer holds `controls`, `actions`, `texts` and `entries`, each by name. A header is only a look: the app component makes it.
- A control sets one value. The value is state, its default and behaviour are its one entry in `statePolicy`.
- Filters are data: which there are and what can be picked comes from the backend. What is picked is `$picked`.
- A source gets what it asks for from the page or the app by name. A list's items and its total are two values.
- What is there only sometimes is `{ if, then }`, the same rule as for any other value. So there is no `when`.
- The contract is config, data, state and computed, whole. A rule is given as its answer. Nothing is marked as core's own.
- What an object always has isn't written: a way back, closing, apply, cancel, retry, more, a dialog's cancel.

## Checked
- `node check.mjs`: every scene run from both configs. 58 scenes, 10,454 objects: the same, except three things done on purpose: Play in a menu goes on where a book was left (2), an artist's Play uses that same action, and the sleep timer's name in the player's menu is the one of its button.
- `node check-types.mjs`: 0 errors, 6 of 6 planted mistakes caught. `contract-test.ts`: what the rule gives.
- `cd draw && node compare.mjs library,libraryOpen+he`: Library drawn from these contracts, on a phone. 19 states, dark, light, Hebrew and larger text (make a folder draw/shots first). All but four look the same as today, apart from a 1 px line of my test and a pixel in an icon. The four: two where one badge stays long that today is short (how the drawing measures it, not the shape; the older tree drawing has one of them too), and the ranges for years and dates, whose bare components aren't written as trees yet.

Core still runs on today's form, turned back by today.mjs. draw/objects.js fills the new contracts from core's tree by hand. The other pages have types and behave the same, but are not drawn from app components.

## Not elegant yet
1. **71 conditions are left, and 21 ask what an entry is.** One list of actions for every song, book, podcast and request, each guarded by what it isn't. Each sort of entry should say what can be done with it.
2. **10 more ask whether what plays is spoken.** The same mistake: music and speech have different controls.
3. **Requests is a tab of Library, but isn't like the others.** It causes 3 of Library's 6 conditions. It wants to be a page of its own.
4. **The page decides when Play, Next and Last take each other's place** (9 conditions on three pages). That is one button, and how it shows is a look.
5. **`$tab.words`**: the words of what is picked are in the control, but the value is the page's. A title has to reach through.
6. **`does` is still a list of sorts:** open, close, set, toggle, do, send, say, ask, offer. They are verbs and not objects, but a new one means a change in core.
7. **The list in Now playing is three lists** (`by: $tab`): the queue, the lyrics and what is related share only their place.
8. **Two states for one search field** (`findOpened`, `findClosed`), as today.
9. **`types` and `sources`, `languages` and `notice` are no objects.** They are settings of core and the backend, in the same file.
10. **Three little lists of changes say the same on every layer** (close when another deck opens).
11. **Icons** are in draw/objects.js, outside everything. Undecided, as before.
12. **Same name, two things:** `controls` is a place in the bare back layer and a field of the object. It works, because one is a list and the other isn't.
13. The app's own types don't say that `$sort` exists; today.mjs finds a wrong name, the type check doesn't.
