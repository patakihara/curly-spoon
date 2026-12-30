---
id: api
nav: API surface
part: How it's built
---
## API surface

`schema/generated/openapi.json`, attached to each release, holds every built route, field and refusal, under a guide to playing. Any OpenAPI viewer shows it.

**Every route**

- Sits under `/api`; no name says "browse", so the UI name can change.
- Calls a podcast `podcast`, as every screen does, never a show.
- Stays: routes and fields are only added, until no installed client needs one.
- Counts new fields in seconds, unless named `…Ms` or, for a moment, `…At`.
- Refuses with `{ error }`, a declared code; clients accept unknown ones.
- Shows a thing by one set of fields, wherever a row of it is.
- Sends a signed-in app back only to the address the server's own list has for it. A web frontend shares the server's origin.

**The groups**

- `/setup`, `/auth`, `/devices`, `/health`: signing in
- `/feed`, `/library`, `/items`, `/lists`, `/search`: screens
- `/sessions`: queues, changed by commands
- `/play`, `/progress`, `/plays`, `/played`, `/bookmarks`: listening
- `/media`, `/downloads`, `/lyrics`, `/skips`: what a player loads
- `/requests`, `/keep`, `/subscriptions`: getting and following
- `/settings`, `/admin`

**Planned, not built**

- `/people/{ref}`, `/series/{ref}`, `/feed/shelves/{id}`; `?refresh` on each screen
- `POST /sessions/{id}/continue-here`; `/media/{ref}/preview`; `POST /requests` by `query`
- `/podcasts/{ref}/youtube` (SponsorBlock categories, Shorts, livestreams); the artist-page catalogue in `/settings`
- `/admin/providers` (CRUD, test); `/admin/settings` (paths, approval)
