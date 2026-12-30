# Not yet

This list says where the repo doesn't yet do what `docs/api-page/api.md` says it should; it gets shorter as things are fixed, and is done when it is empty.

Counts are from December 30, 2026. "Undecided" means Sofia hasn't chosen yet.

## The sketches still decide things

The `.dc.html` files should only draw what they are told. Today they are the only place where these are written:

- **How a component is arranged.** That a card's title stands under its image is only in `GridCard.dc.html`. What lies on top of what in the whole app is only in `App.dc.html`. The page calls its list "all a component's file can hold", but that list (`ComponentDef` in `api/api.d.ts`) has no field for arrangement. Of the 104 parts that components name, 65 are `null`: the drawing code draws them itself. Undecided: where arrangement should be written.
- **Much of how things behave.** A few examples:
  - Tapping Now playing's title closes it on a phone.
  - The floating player closes the player if it is already open.
  - Up next opens at the current song.
  - A progress bar takes the subtitle's place on a card that is begun.
  - A menu opens above its button when there is no room below.
  - A grid works out its own number of columns.
  - A number outside a range field's limits is corrected when you leave the field.

  `ComponentDef` has no field for this either. Undecided: where it should be written.
- **Which component draws a thing, a second time.** `app/composition.json` should decide this alone. Today several drawing files have a fixed list of what they can hold, or always draw the same component. The two can disagree: for the Undo button in a message, composition picks `menuItem`, and `Snackbar.dc.html` draws a `button` anyway.

## Hires do more than connect

A hire should only say which name goes with which.

- **Hires carry looks.** 52 of the 149 hires name an icon, and 33 fix settings of their component, such as its size, in `picks`. One names a color (`backLayer`), which no drawing code reads.
  - Agreed: a button's icon belongs on the button in the app-config, next to its label. Today `ButtonConfig` has no icon, and 47 button hires name one. Five of those choose it by the button's `state`, and the comment on that field says composition picks tokens by it.
  - Undecided: where the other icons go, such as those of Browse, Library and Search, and where the settings in `picks` go.
- **Hires arrange.** Nine hires choose which items go in which place, such as the start or end of a header. Agreed: that belongs in `app/composition.json`, which can't say it today.
- **The format of placements is undecided.** A placement in `app/composition.json` has eight optional fields for saying where it applies. Sofia dislikes this format, and stopped a rewrite of it.

## The contract is not the only thing that crosses

- **Hires leave things out.** A hire should use every prop, slot and intent of its contract. 107 of the 149 leave something out. `node tools/typecheck.mjs` lists them.
- **Drawing files read things their component doesn't declare.** The same check finds 101 such reads, in 39 files.
- **Drawing files know contracts by name.** Five of them (`App`, `AppBarPage`, `Drawer`, `Header`, `SignInPage`) look at which contract a thing has to decide how to draw it. A component should know only what it is given.

## The app can't be used for real yet

- **The music is made up.** The app should get its data from a real server. Today `app/fake-backend.js` makes it up, and only Browse and the pages its shelves open ask for it in the shape of Auralis's own API.
- **There is no sound.** The platform should play it. Today a timer in `app/fake-backend.js` only pretends that time passes.
- **It runs only in a browser.** Another device should need little more than its own drawing code. Today `platforms/` has only the web, and core exists only in JavaScript. `docs/RUST.md` plans to rewrite core in Rust, which the page doesn't mention.
- **Settings is partly a stand-in.** It is called `Dedede` in the app-config, and some of its pages have made-up names and contents.

The page itself describes today, not the goal, where it says "There is no server yet" and "Only the web so far".

## Smaller things

- **`design/` knows this app.** It should know nothing of it. Today `tokens.json` has icons named `browse`, `library`, `album` and `book`, `choreography.json` has a rule for the layer `Dedede`, and the component `detailHeader` has layouts called `player` and `person`.
- **`api/` names this app once.** It should have no app in it. Today a check in `invariants.js` uses the menu button on Browse as its example.
- **The web's drawing files are in the wrong place.** The page says the web draws from `platforms/web/`. Today the 71 files that draw components are in the repo's top folder.
