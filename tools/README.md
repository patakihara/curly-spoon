# Building and trying the mockup

The mockup itself needs nothing but a browser. Building it into one page, and trying it in a headless browser, needs Node 22, Python 3 and
Chromium. `sh tools/setup.sh` puts what is missing into `tools/` (esbuild, Playwright and its Chromium, the React files `support.js`
names, TypeScript, fonttools and brotli for the icon font, pillow), all ignored by git.

On a cloud machine that already has Playwright, `sh tools/setup-cloud.sh` does the same without downloading a browser.

| Do this | With |
|---|---|
| Build the site into `.out/site/index.html` (20 s) | `sh tools/build.sh` (`[repo [out]]` for another checkout) |
| Write the generated files after a change in `design/` or `app/hires/` | `node design/write-generated.mjs` |
| Write the contracts' types after a change in `api/contracts.js` | `node api/gen-contracts.js` |
| Run the rules: invariants, composition, design | `node tools/rules.mjs .` (3 skips are known) |
| Check every data file against the types in `api/api.d.ts` (3 s; `--full` for TypeScript's whole messages; a file may show more once its first errors are fixed) | `node tools/typecheck.mjs` |
| The same, only what hires leave out of their contracts (107 hires do since the check was added, 2026-12-30: not fixed yet) | `node tools/typecheck.mjs \| grep 'leaves out'` |
| The same, only the drawing files (`<Name>.dc.html`): what each reads that its component does not declare (101 such reads in 39 files since the check was added, 2026-12-30: not fixed yet). What every drawing file gets for drawing is in `platforms/web/drawing.d.ts`. It can't see inside values that have no type, such as what a list's groups hold | `node tools/typecheck.mjs \| grep -A1 'dc.html'` |
| Write app-config.json the short way again after an edit | `node tools/format-data.mjs app/app-config.json` |
| Is there a newer Auralis API, and does it change what we use? | `node tools/auralis.mjs` |
| Move to a version of Auralis (then run the rules) | `node tools/auralis.mjs <commit, branch or tag>` |
| Check that every DC's script parses (silent when fine) | `node tools/dcsyntax.mjs .` |
| Build the API page, and `docs/api-page/api.md`, the same as Markdown | `node docs/api-page/build.mjs .out/api.html` |
| Check the draft of a simpler API (`docs/draft/`) against the app: its composition, and Library's config | `node docs/draft/check-composition.mjs`, `node docs/draft/check-library.mjs` |
| Build the page on the app config and the animations | `node docs/config-page/build.mjs` (into `.out/config.html`) |
| Send the mockup to the phone app, and read the comments made there | see `tools/demo/README.md` |
| Click through the whole mockup (2 min) | `cd tools/try && node tour.mjs <label> <index.html> phone-en` (also `phone-he`, `wide-en`) |
| Lay pictures side by side | `tools/.venv/bin/python tools/strip.py <out.png> <height> <max width> <pngs…>` |

The tour must end with `missing [] errors 0` on the phone. On `wide-en` seven steps miss (60 Back, 70 More options and Recently played,
71 Back, More options and Saved, 73 Close player): the script is out of date there, not the app.

`tools/try/` has small scripts, each `node <name>.mjs <absolute path of index.html> <prefix of the pictures>` unless its first lines say
otherwise: `album`, `slow`, `marks` film an animation slowed down; `throw` films a cover thrown into the mini player; `look2` clicks through a list of labels; `back`, `touch`, `glide`,
`land`, `stack` say in numbers how a cover lands, `bars` how the search bar moves between the decks; `bar`, `cost` are about scrolling and what a drawing costs; `tabs`, `slide` the player's tabs; `rail`, `drop`, `chip`, `centre` those
components; `comp`, `cards`, `edit`, `kin`, `pressc`, `same`, `tok` the Components and Tokens pages (`#components`, `#tokens`).

Pages in the built file: the mockup (no hash), `#components`, `#tokens`, `#specs`, `#rules`.

## Updating the artifacts

Both are one file, `index.html`, over the live version (read that version first). Before the mockup's: read the document
`edits/current` of its database. It holds what was changed on the Components, Tokens and Specs pages, as `{ patch (JSON text), changedAt }`
(`design/overrides.js`: `tokens`, `components.<id>.visuals`, `hires`). Write those values into `design/` or `app/hires/`, build, update the
artifact, read the document again, and delete it if its version is still the same. That clears the edits in every browser.
Before an update: rules, the tour once, and open the Components page.
