# The API as “an object names what it has” (2 Jan 2027, branch api/what-it-has)

A trial, not built into the app. `app.json` is the whole app in this shape, `types.ts` the schemas, `core.js` a small core that runs Library from it.

## The idea
An object has **choices** (what you set), **filters**, **fields** (what you type), **lists** and **actions**, each by its name. `shows` names which of them the back and the front layer show.
What something is follows from where it stands, so nobody writes a `kind`. A name is looked up in the object and then in those around it, never in a sibling.
Each object keeps the division config, data, state, statePolicy, computed, contract.

## What went, and why it could
| went | because |
|---|---|
| `kind`, `items`, `params`, `ParamSpec`, prefs | a tab, a sort order, a setting and where you are in the app are all a choice |
| every condition (`when`, `if`: 140 today) | what there is to filter and what can be done with an album is data, so the backend says it. The rest was looks (wide or narrow, hidden while the back layer is open) or belongs to a type |
| back, close, retry, cancel, more, apply, menus, message boxes as written objects | an object always has them, or the component does |
| one rule in place of many conditions: an action that can't be done now, or would change nothing, isn't there | clear filters, go to the artist you are at, search while in Search |
| `Track`, `spoken`, speed and sleep timer in the API | song, chapter and episode are types of this app; the player is an object of this app |

## Checked
- `node check.mjs`: 0 errors. Nine planted mistakes (BAD=1…9) are all found, such as a name of another page. 18 KB against 63 KB today, without spaces.
- `node beside.mjs`: Library on a phone drawn from it beside today's, 11 states. 0.3 to 0.8 % of the pixels differ in nine, mostly today's thin line under the header. Two differ on purpose: with the back layer open (16.7 %) Layout stands last, after the filters, and “From – to” has no field yet; an empty list (1.5 %) always offers Search.
- `node rules.mjs`: the tab pressed again, filters kept per tab, clearing, and so on, in the core alone.

Only Library was drawn. The other 24 pages are written and checked as types, never run. The made-up backend was given a part that answers in the new shape (`backend.js`).

## What isn't elegant yet
1. **The play buttons.** Today Play now becomes Play next once the queue has something. That depends on the player and not on the album, and has no place here.
2. **`first`, `over`, `everyPage`** are three lists in the app that say something about pages. They belong to the pages, or shouldn't be needed.
3. **A filter and a choice are nearly the same object.** One comes from the backend and the other is written here. They could be one.
4. **`query` against `query.typed`.** A field has two values, and search needs both. Only the field has that.
5. **How a filter looks is picked by what it has** (options, several, a range). An app component has to work that out.
6. **Can't be done: hidden or grey?** The rule says it isn't there, but the little player shows Play in grey when nothing is playing.
7. **`like: playable`** is a type that isn't the type of anything, and a person is “like” it only to be played.
8. **Pressing a row in Now playing** means three things, so the queue and the lyrics are types of their own (`queued`, `line`), though they are a song and a text.
9. **Reactions** still list what happens (`leave`, `again`, `enter`). The bar's hidden labels take six of them.
10. **The backend must know more**: which filters there are, what can be done with an item, its groups, its words in your language, and its type. Auralis has none of that today.
11. **Small losses:** what to copy or cancel is offered in every menu and not only on the item's own page, and See all after a search is now data (`more` on a group), which wasn't tried.
12. **The contract is written by hand** in types.ts. It is the config, data, state and computed together, in words of the app's language, so a rule could make it. Not tried.
13. In `draw.js` the join still adds things for the app component: where the layers lie, the objects around it, and which shape a filter has.
