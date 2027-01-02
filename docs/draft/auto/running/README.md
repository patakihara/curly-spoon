**It runs. The whole app works on contracts that follow from the schemas by rules; nobody writes one. Everything it draws is the same.** Nothing in the real app changed.

`repo/` is a copy whose `api/contracts.js` is made by `derive.mjs` from `entities.mjs` (35 lines: what each thing has) and the types. Its core reads that.
Run: `node derive.mjs R1` (what differs from today's) · `node derive.mjs R1 write && node same.mjs` · `node must.mjs` · `node offers.mjs` · `node item.mjs`. What changed in the copy: app.patch.

## Is it really the same?
| | |
|---|---|
| 58 scenes, every node with its props, slots, events and what it is given | 10,454 of 10,454 the same (160,777 values). Two planted mistakes: one noticed; the other (the farthest around instead of the nearest) changed nothing, as in these scenes no two things around offer the same name |
| 33 pictures, phone dark and light, wide | 0 pixels differ (side.png: today above) |
| the app's own rules | 92 and 4 pass as before; one fails: the bar has no place for the rail's buttons. Today the contract says "may be empty" there, which hid it |
| type check | as many props and slots left out as today (102, 37). 24 more intents, see below. One error because the config still says `texts` |

## The rules that were needed
1. A value → a prop. Another thing → a child. Something to do → the intent `action`. Same name, always.
2. **Later wins**: config or data, then state, then computed. So an item's title in words replaces its raw title.
3. **What a thing offers to those inside it, it doesn't show itself.** A page offers its title: the header shows it, the page doesn't. I found this rule by running; it takes out 12 parts that were wrong.
4. A state's intents are all those that say they change it.
5. Core's own fields are marked once, where the type is written: 26 types (ItemName, Condition …) and 43 single fields.

With these, 92 of today's 93 props and 61 of 62 children come out. The two others only have another name than their field: `deck` is `id`, `destinations` is `decks`.
I had to change three types: a dialog's words stand beside its kind, not in `texts`; an empty list's notice carries its own words and button; a control also reads its param's spec.

**Lines**: written by hand before, 448 for the schemas. Now 35, plus 8 of marks, plus about 50 for the rules, once. A new field in a type (tried: `rating`) is in the contract at once, in one place.

## Without marks it runs too, but the contract is useless
Rules 1 to 4 alone: same app, but 110 more props cross (ids, conditions, the whole config at the root). Then mandatory can't be: **124 hires** fail, not 35.
So the marks aren't decoration. They are the price of Sofia's idea: for each field someone must say "core only" or let it cross.

## With "fulfilled whole"
| | hires that leave something out | parts |
|---|---|---|
| today's contracts | 35 | 56 |
| made by rules | 35 | 56 |
| made by rules, item in five | 28 | 34 |
| **made by rules, and what is only found around may be left out** (item not split) | **29** | **36** |

**The last row may be the better answer to "a card shows less than a row".** A row's menu and buttons aren't the song's: the list offers them, the row takes them, the card doesn't ask. So a card can fulfil the song whole and still have no menu button.
Then `item` needs no split for that. What cards still drop of the song's own are real gaps: `reason`, `done`, an artist's round shape.
A shelf and a lyric line can come from the data instead (a shelf is what has `entries`), as they are other data types. Not built.
Three item fields are for core or the composition, not for show: `layout`, `featured`, `opens`. A shelf has a `shape` it never needs. I set these four aside by hand in must.mjs.

## Needs and offers
Core no longer hands anything down; a thing looks around itself. 7 needs stay of 30, all shown by the thing that says them (title, progress, a row's buttons, the decks).
**Offers needn't be written either**: a thing offers a field when something that can sit inside it needs one of that name. Worked out so, all 6 come out as I had written them, if five fields take the need's name (`rowActions` → `actions`, `headerProgress` → `progress` …).

## Where it fails or costs
1. **Intents come out too many**: all 27 of today's, and 68 more (a tab bar "may" also reset all params). So they can only mean "may ask", never "must". Today's check demands all.
2. Eight things change a state they don't hold (a front header opens the back layer). They must say so: one line each, `reads`. That is an intent list in other words.
3. Which child is shown now (the page on top, the open More, the splash) must be written as computed. 7 such lines.
4. Core still has hand-written code that makes each child. The rules say which children there are, not how to make them. A new child still needs code there.
5. A name now carries weight: rename a field and the contract changes. The type check says where.

## Not tested
Animations and taps in the browser (events were compared as data) · a phone · TypeScript types made by the rules (part A) · the five item contracts in the running app · offers worked out by themselves in core.
No outside review. My choices: the words `reads`, `offers`; what is marked as core's own.
