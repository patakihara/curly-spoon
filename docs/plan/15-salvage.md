---
id: salvage
nav: Keep or rewrite
part: Delivery
---
## Keep or rewrite

Each carried-over part is taken from the tag `legacy` when its plan item starts.

::: grid g2
::: card
#### <span class="pill t-lib">Carry over</span>

- Recommendation core: `profile`, `score`, `shelves`, `ownership` (pure functions), `listenbrainz.ts`
- Android: `ApiClient` cookie jar, DownloadManager wiring, Auto `BrowseTree`, the service skeleton
- Release and F-Droid publishing (`release.yml`, `fdroid-repo.yml`, `docs/FDROID_REPO.md`), the app id and both signing keys
:::

::: card
#### <span class="pill t-err">Rewrite</span>

- Android playback: the file-id/HLS chain, the player core, queues and loaders
- Android `PlayerViewModel` (multi-file, progress, speed, sleep)
- Live fan-out in recommendations → index plus candidate pool
:::
:::
