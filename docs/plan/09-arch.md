---
id: arch
nav: Architecture
part: How it's built
---
## Architecture

**One container, one port**, a TypeScript backend holding every secret and talking to every service, and two clients on one API.

::: diagram arch

::: cap
Features sit on a shared index and store; only adapters talk to the outside world.
:::

### Eight rules the rebuild is organised around

::: grid g2
::: card
#### 1 · One schema, generated clients

Zod-declared server routes emit an OpenAPI document, which each release attaches under its version. The web client (TypeScript) and Android models (Kotlin, kotlinx.serialization) are **generated** by `pnpm gen` and committed under `generated/` folders; CI regenerates them and fails on any difference or a change breaking either. The server parses every response through its zod schema, so clients needn't re-check.
:::

::: card
#### 2 · Screen-shaped endpoints

Every screen gets one call returning what it draws, fields named for the UI (`status`, `progress`, `reason`, `kind`).
:::

::: card
#### 3 · A local index, refreshed in the background

A job mirrors the Audiobookshelf and Jellyfin libraries into SQLite as shared metadata; each person's progress is read with their own token (M1.progress). Browse, search, ownership checks and recommendations read that index, not live fan-out; an explicit `?refresh` re-syncs only that page's items.
:::

::: card
#### 4 · Recorded reality, not guesses

The recorder, `server/record`, captures real responses from mediaserver, secrets scrubbed, as fixtures. A nightly re-record fails on upstream drift. Recordings are made from the laptop with Auralis's own API keys, named so, in a 0600 file on mediaserver; no other service's is reused. The ABS key belongs to `auralis`, a listen-only non-admin user. A second, admin ABS key, kept only on mediaserver, creates a member's missing ABS account and mints each person's key at first sign-in; Jellyfin's key (always admin) mints each person's session through Quick Connect. Upstream calls carry the person's own token, encrypted at rest.
:::

::: card
#### 5 · One request pipeline

All three media share one state machine, table and status vocabulary. Only _search_ and _fulfil_ are per medium; in music, a song is kept from YouTube Music, an album torrented or taken from there.
:::

::: card
#### 6 · Secure by default

Setup claims the admin role once, with a one-time code written to the data folder on first start; then only an admin can run it. Download URLs come only from the server's own search results; the one exception, a pasted podcast feed, reaches Audiobookshelf only once Auralis's guard finds every hop public; Audiobookshelf's filter guards the feed's cover. Forwarded headers are trusted only from the configured proxy; the cookie is `Secure` whenever the request came over HTTPS. A signed-in write is refused unless its Origin (else Referer) is `PUBLIC_ORIGIN`, or when unset, the request's own origin.
:::

::: card
#### 7 · The extractor lives in the server

The server resolves streams itself: YouTube's own player API first, `yt-dlp` behind it. It never transcodes, and keeps a small capped cache: streamed tracks (next, recent, being kept), cut channel episodes. Audiobooks always come from Audiobookshelf. A daily job promotes a new extractor only once a canary search-and-resolve passes, else keeps the last that passed; failures show on the admin jobs page. Android may later add NewPipeExtractor as an offline fallback.
:::

::: card
#### 8 · Audio only, enforced

The extractor adapter's type has only audio-only formats, so no response can hold video. Web plays everything through audio elements; lint rejects `<video>`. Android builds Media3 with no video renderer, so a video podcast plays its soundtrack. Sonora gets none.
:::
:::

### The server's layers

A folder of `server/src` imports only from those below it; lint checks (`scripts/lint/layers.mjs`). From the top: `routes`; `recommend`; `home`, `search`, `playback`; `queues`; `lists`; `listening`; `runs`; `requests` (getting); `youtube`; `streaming`; `catalogues` (finding); `library`, `chapters`, `lyrics`, `adverts`; `upstream`; `libraryIndex`; `covers`; `services`; `config`; `auth`; `store`; `stubs`; `adapters`; `audioFiles`; `text`, `crypto`, `jobs`.

### The shared domain model

| Type | What it is | Key fields |
|---|---|---|
| `MediaRef` | A pointer to anything: book, episode, show, track, album, artist, author, series, owned or not | `kind`, `source` (abs · jellyfin · ytmusic · external), `ids` (local id, ASIN, ISBN, MBID, feed GUID, provider id), `parentRef` (show, album or series, which is what the per-podcast dedupe keys on) |
| `Availability` | Where you stand with it, on every card and row | `owned` · `streamable` (plays now, can be kept) · `requested{status, progress}` · `external{requestable}`. Sonora's four tones: <span class="pill t-lib">In library</span> <span class="pill t-prog">Downloading · 87%</span> <span class="pill t-req">Not in library</span> <span class="pill t-err">Failed</span> |
| `PlaybackPlan` | Everything a player needs to play one item, from the start or a resume point | ordered `tracks[]` (url, mime, duration, offset), `chapters[]`, `startAt`, `speed`, `progressTarget` (where the server reports progress), `next` (the autoplay rule) |
| `User` · `Device` | Who is listening, and on what | An Auralis user maps to their own Audiobookshelf and Jellyfin accounts, so progress and play history stay theirs upstream too. |
| `ListeningSession` | What's playing on one device | Owned by (user, device): its two queues (music and spoken, in the queue style's order), the active queue, position, and play history. |
| `Shelf` | A carousel on Browse or a library home | `eyebrow` (a string key: "More like"), `title`, `subject` + `subjectArt` (what the shelf is about), `subtitle` (names the types in a mixed shelf), `items[]` of `MediaCard` or `FeatureCard` data, `mixed` flag |
