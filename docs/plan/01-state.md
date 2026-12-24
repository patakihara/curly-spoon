---
id: state
nav: Where it stands
part: Why and what
---
## Where it stands

The old Android app is still unreplaced; everything else in the old project is.

| What | Evidence | Effect |
|---|---|---|
| Android multi-file books | <span class="pill t-err">code</span> `firstPlayableTrack` in `PlaybackItemResolver.kt` | Only file 1 of a multi-file book plays, including downloaded books. |
| Android progress | <span class="pill t-err">code</span> `syncSession`/`closeSession` have no callers | No resume across devices, and no speed control, sleep timer or bookmarks. |
