# The API, joined (2 January 2027, branch api/joined)
A trial: the best of `../has` and `../like`. The app itself is unchanged. Sofia hasn't agreed to any of it.

| file | what |
|---|---|
| app.json | the whole app-config: 529 lines, 19.7 KB without spaces (today 63 KB) |
| schemas.ts | every schema, and the one rule that gives every contract; contract-test.ts shows what it gives |
| names.mjs, check.mjs | a name is looked up in the object and then around it; the type check |
| looks.json, backend.json | for the run only: what the app components say, and what the backend says |
| run-form.mjs, run.mjs | runs today's core from app.json |
| texts.mjs | the words it needs that today's texts don't have, made from today's in all five languages |

## The shape
Three rules, and nothing marked as an exception:
1. **A name is looked up in the object, then in those around it.** Never in a sibling. So there are no needs, and a page without a state policy gets the app's.
2. **What needs something that isn't there, isn't there itself.** Request needs the album's `missing`; Go to artist needs its `artist`; Lyrics needs the song's `lyrics`, which an episode doesn't have. This took the place of most conditions.
3. **An action that would change nothing isn't there.** Go to the artist you are at, clear filters when none is on.

What something is follows from where it stands (`choices`, `lists`, `actions`, `tabs`, `types`), so there is no `kind`. There are no `items`, no params and no conditions.

- **A tab is a page inside a page.** So each tab has its own filters, view and search, and nothing says "one for each tab" any more. Requests simply has no view. Now playing's queue, lyrics and related are tabs too.
- **A filter is a choice the backend writes.** Same object, same contract. Words you type are a choice with a hint.
- **A type says all about its items:** fields, links, what can be done, what pressing does, its page, and which of the player's buttons go with it (`playing`). So nothing asks whether something is spoken.
- **Places, over and gates** are three groups of pages. Where a page stands says how it opens, so `first`, `over` and `everyPage` are gone as lists.
- **The menu is the navigation, unfolded.** It isn't a layer of its own.
- **The contract** is config, data, state and computed, whole, plus a way to set each state. Nobody writes it.

## Checked
- `node check.mjs`: 0 errors. 12 of 12 planted mistakes found.
- `node run.mjs`: 58 scenes, 10,454 objects, every menu opened, and what each button does. 8,551 are the same, 1,903 differ and 156 are new, all of these kinds:
  - A menu holds everything that can be done with an item: 1,894, and 153 menus where there was none. Such as Copy link, Add to queue on a song already in the queue, and Play on an artist or album in a list. A begun one says Resume there. Today these are held back by conditions.
  - Play goes on where a begun book was left, in menus too: 5.
  - An artist's tabs are known before its data is there: 4.
  - A menu in the queue offers Play: 2. An empty Library always offers Search: 1.
  - Of six mistakes planted in app.json, all six are noticed.
- Not drawn: these are the objects core hands over, not pictures.

Today's core runs it, through run-form.mjs, `../like/today.mjs` and the stand-ins. There is no core of its own yet. Names in lists of settings pages (Fliboo …) and the account's words still come from today's files in the run.

## Where the conditions went
| today's 140 | now |
|---|---|
| what can be done with an item | rule 2, and its type |
| spoken or music | the type's `playing` |
| a filter that is there only sometimes | the backend, or the tab |
| shown only while the back layer is shut, wide or narrow, which of Play, Next and Last | the app components, as a choice by one value: 24 in looks.json |
| one text or another | inside the text: 12 new texts pick by a value |

So the last two groups didn't vanish. They moved to where looks and words are decided.

## What the backend must say
Auralis already says whether something is owned, streamed or requested, and how a request stands. An adapter turns that into `missing`, `waiting`, `failed` and `outside`, each holding the id to ask with.
It must add: each item's type, a list's `total` and groups, and which filters there are. Nothing about what can be done with an item: the app's types say that.

## To decide: what a tab is
- **A page inside a page** (here). Each tab says only what it has. Library is 1.4 KB, and Requests repeats nearly 0.4 KB of it.
- **A choice, one page for all tabs.** Shorter, since nothing repeats. But then something must say "a filter for each tab" and "no view for Requests", which are conditions again.

## Not elegant yet
1. `missing`, `waiting` and `failed` are one fact in three fields, split so that rule 2 works.
2. What can be done with a song in the queue stands with the queue (`each`) and replaces the type's. Play last isn't replaced, so it adds the song again.
3. `"statePolicy": { "value": { "default": … } }` is long for a choice that only has a default.
4. Requests repeats the list of the other tabs. `like` can change something but can't leave it out.
5. `opensIn: "browse"`: only the player has it.
6. `domain` stands beside the type and says nearly the same.
7. The event `anything`, for the labels of the bar.
8. A name in `shows` may be a path (`$current.playing`) that gives several names. Only the player does that.
9. Icons: still undecided.
