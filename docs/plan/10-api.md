---
id: api
nav: API surface
part: How it's built
---
## API surface

All under `/api`. Route names avoid "browse", so the UI name can change.

::: grid g3
::: card
#### Session

`GET/POST /setup` (first run or admin)\
`GET /auth/login` · `GET /auth/callback` · `POST /auth/token` · `POST /auth/logout` · `GET /auth/me`\
`GET /devices` · `PATCH/DELETE /devices/{id}` · `GET /sessions` (per device)\
`POST /sessions/{id}/continue-here` (later)\
`GET /health` (the release too: routes and fields are only added, until no installed client needs one)
:::

::: card
#### Screens

`GET /feed` · `/feed/shelves/{id}`\
`GET /library/{medium}?sort&seed`\
`GET /items/{ref}?sort` · `/people/{ref}` · `/series/{ref}`\
Each takes `?refresh` (pull to refresh)
:::

::: card
#### Search

`GET /search/suggest?q`\
`GET /search?q&kinds`
:::

::: card
#### Playback

`POST /play` → PlaybackPlan\
`POST /progress` · `POST /play/{id}/close`\
`GET /sessions/this` (both queues, what is current and next, ready to play)\
`POST /sessions/this/commands` (every queue change, in order, each with its own id)\
`GET/POST/DELETE /bookmarks`\
`GET /lyrics/{ref}` · `GET /skips/{ref}` (what players skip in a YouTube episode) · `GET /downloads/{ref}` (an item's files, to keep)
:::

::: card
#### Media bytes

`GET|HEAD /media/{ref}/tracks/{n}` (range)\
`GET /media/{ref}/hls/*`\
`GET /media/{ref}/art?size` (resized, cached)\
`GET /media/{ref}/preview` (sample)
:::

::: card
#### Library actions

`/lists` (CRUD) · `POST /lists/import[/spotify-file]` · `POST /lists/{id}/play`\
`PUT/DELETE /subscriptions/{ref}` (a show held; a new feed or channel is an unlisted request)\
`GET /feeds/youtube/{channel}.xml` · `/feeds/youtube/{channel}/{video}` (audio only)\
`PUT /items/{ref}/played`
:::

::: card
#### Requests

`POST /requests {ref | query}`\
`GET /requests` · `/requests/{id}`\
`POST /requests/{id}/retry|cancel|choose`\
`POST /keep {ref}` (a song, from YouTube Music)
:::

::: card
#### Admin

`/admin/providers` (CRUD + test)\
`/admin/settings` (paths, approval)\
`/admin/jobs` (status, run now)\
`GET /admin/users` (who can sign in, and their role)
:::

::: card
#### Settings

`GET/PUT /settings` (theme, autoplay switches, queue style, first-run setup, artist-page catalogue, show everyone's library)\
`PUT/DELETE /settings/youtube-account` (connect or disconnect YouTube sync) · `GET /settings/youtube-account` (status, last sync, expired)\
`GET/PUT /shows/{ref}/youtube` (SponsorBlock categories, Shorts and livestreams)
:::
:::
