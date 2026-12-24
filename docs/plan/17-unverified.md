---
id: unverified
nav: Not verified
part: Delivery
---
## What this plan hasn't verified

::: small
- Where audiobook previews come from (a retail sample URL keyed by ASIN) (M4.browse).
- MusicBrainz ids in Jellyfin's `ProviderIds` for the household's own tracks: they carry none (M4.identity).
- How well YouTube Music and Deezer fill MusicBrainz's gaps for your artists (M3.catalog).
- How long YouTube Music extraction keeps working from this server's IP (M3.ytmusic).
- Watched-state and position sync on your account: reading history and marking videos watched with cookies is untried here; no known tool sets a resume position other than "the end"; cookies' lifetime is unknown (M3.ytsync).
- Cutting SponsorBlock segments without re-encoding is precise to an audio frame, which should be inaudible; and whether Audiobookshelf takes a re-cut file of an unstarted episode cleanly, new length and no stale progress (M3.ytshows).
- Whether Auralis's container can catch Audiobookshelf opening a stub; today's daemon needs a filesystem-wide watch and admin capability (M3.stubs).
- PodcastIndex results, waiting on a key (M3.podcasts).
- Recommendation quality, measured by the held-out replay score on your history; YouTube's watch history, missing from the first takeout, and whether it tells music from video (M4.reco).
:::
