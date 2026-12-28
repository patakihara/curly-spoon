---
id: search
nav: Search & lyrics
part: The product
---
## Search & lyrics

- **One tap opens Search with the keyboard up.**
- **Suggestions as you type** come from a prefix index over your local catalogue (titles, creators, series) plus recent searches, served by one `GET /search/suggest` within about 50&nbsp;ms. Spotify-style: each suggestion names its kind.
- **Results are one global ranking.** One call searches your library and every outside source (YouTube Music, YouTube channels, MusicBrainz, iTunes podcasts, PodcastIndex for those Apple lacks, Audible and the book indexers, LRCLIB): the **most relevant result of any kind or source comes first** (possibly a carousel). The list renders once every source answers or times out, so the top result never jumps. Each row shows whether it's owned (plays), streamable (plays straight away) or requestable (a request or subscribe button with live status); an owned title is never requestable. A YouTube channel ranks as a podcast does, with a subscribe button unless you follow it; pasting its link finds it too. The back layer's kind buttons only filter, never sort or group.
- **Lyrics.** A background job fills in and caches LRCLIB's synced and plain lyrics for every owned track. Now Playing shows synced lyrics. Song results also match a remembered line, from the local lyric index then LRCLIB's full-text search, showing it; a hit plays owned or not, through YouTube Music if not.
