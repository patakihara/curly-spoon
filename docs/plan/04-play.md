---
id: play
nav: Playback & queues
part: The product
---
## Playback & queues

The rule: **the server works out how to play something; the clients just play the plan.**

::: diagram play

### What each player does

- **Gapless across files.** A multi-file book or an album is one plan. Web keeps two audio elements, preloading the next track about 20&nbsp;s before the end; Android hands ExoPlayer the whole plan as a playlist. Chapters are positions on one timeline, crossing file boundaries.
- **Dirty-streamed tracks** (YouTube Music) are resolved by the server when the plan is built and passed through the same range proxy, untranscoded. The next queued track is fetched ahead in ranged chunks into a small capped cache. A streamed play feeds the taste profile like a Jellyfin play.
- **Episodes don't wait for files.** One still a stub, or unstubbed, plays from its feed enclosure through the range proxy.
- **Transcodes** proxy Audiobookshelf's `/hls/` playlist and segments, played with `hls.js` on web and Media3's HLS module on Android. Downloads always use the original files.
- **Controls on both platforms:** speed (pitch preserved; each book, podcast and channel keeps yours, on every device), sleep timer (including "end of chapter"), bookmarks synced to Audiobookshelf, next/previous, shuffle and repeat for music; spoken: skip back/forward, next/previous only at episode/chapter start/end. Lock screen and notification controls match.
- **SponsorBlock, live.** On a YouTube channel's episode, players skip its segments (`GET /skips/{ref}`). One that can't get them plays the episode whole.

### Queues and autoplay

**Queue style** is a per-user setting:

- **YouTube Music style, the default**: one list. An album goes in whole; Play next inserts after the current item, Play last after everything. Play on a second album drops the first's unplayed rest, never additions not yet reached.
- **Spotify style**: what you add plays before the rest of the album or playlist. Play on a second album puts the first's unplayed rest after it.
- **Auralis style**: four layers. What plays next is the first thing in the first layer that isn't empty.

Several songs played or added together, such as a filtered list's, count as one album.

::: grid g2
::: card
#### Auralis style's four layers

1. **Right after this**: single songs, episodes and chapters, in the order added.
2. **Playing from**: the album, playlist or book you're in, to its end.
3. **Lined up**: every Play next, then every Play last, each in the order added.
4. **Keeps going**: a podcast, mix, radio, similar music or the listening list.

- **Play next** puts a single thing in layer 1, a whole one in 3; **Play last** puts either at the end of 3; neither takes a whole podcast or mix. With nothing playing, both play.
- **Play** starts now. An album, playlist or book, whole or from a song or chapter on its page, replaces layer 2; a podcast, mix or radio, likewise, replaces 4 and empties 2. A single thing from elsewhere replaces neither. What you added stays.
:::

::: card
#### Two queues, in every style

- **Music** and **spoken** (podcasts and audiobooks) follow the same style. Starting one pauses the other as it was; a resume button in Browse brings it back whole.
- Play next on the other queue's item plays it when the current one ends; Play last, once the playing queue has only autoplay left. Nothing else switches by itself.
- **Runs**: books and podcasts keep your place in each listen. Playing the title resumes its latest run; Play on an episode starts one there, a book's Start again one from its beginning. The title's page lists earlier listens; tapping one continues it, now the latest. Albums and playlists start over.
- **Shuffle** is saved with each album or playlist; **repeat** covers what you're playing from, or one song.
- Editing a playlist changes the queue playing from it; editing a queue never changes the playlist.
- **Back walks what really played**, across both queues, changing neither; Forward retraces it. A chapter or an episode goes on where you left it, one heard to its end from its start; a song starts over.
- Tapping an entry in the queue **jumps** to it, skipping those before; its menu moves it, removes it or opens its page. **Clear** keeps only the current item (in a book, the chapter): nothing follows it, autoplay, repeat and the other queue included, until you play or add something there. A seek then goes to its chapter alone. **A seek is not a play**: seeking back a chapter queues those after it again, unrecorded. In a mix, seeking past a chapter's end plays the chapter you land in, still that book's turn.
- The default button plays when nothing does. While music plays, a **song → Play next**, an **album → Play last**; while a podcast or book plays, either → **Play**. An episode or book → **Play next**, and tapping one opens its page. Buttons never move, and name their action.
- **Autoplay**, last in every style, has a switch per queue, on all your devices.
:::
:::

| Autoplay | What it plays |
|---|---|
| Music | Similar music you own (Jellyfin's Instant Mix); from M3, YouTube Music's radio for the last track (not personalised) joins it. Then Discovery's algorithm takes over. Without a Jellyfin account, Instant Mix uses Auralis's own. When no source has anything, music stops and says why. |
| Podcast | The run's next episode, towards newer ones, or down a page sorted Random. Started on an unfinished episode, it skips finished ones, whatever the page's filter; on a finished one, it plays them all. Then the run before it, from where it stopped; then the first unplayed from the top of the page as sorted (serial shows oldest first, episodic ones newest first, by the feed's `itunes:type`). |
| Book | Your oldest listening list's top, else the next in the series. A book 10 minutes into a run joins the top by itself; a podcast never does. |

**The server decides, the player plays ahead.** Each session answer lists what is current and the next entries, autoplay's included, ready to play. Offline the player goes down that list as far as it holds the audio, and sends each change on reconnecting, applied through the same queue rules. What played always counts, on the day it was heard, what plays is never interrupted, and a command applies once. Of two devices' places the most recent listen stands, and the other device is told which.

### Radios

Endless, whatever autoplay's switch says; in every style, what you add plays first:

- **From a song**: that song, then similar ones you own mixed with YouTube Music's radio.
- **From a show or episode**: similar podcasts in turn, followed or not; where Apple knows none, yours and their like. Picks never subscribe you: unfollowed, each plays from its feed, and Auralis keeps your place.

### Lists that aren't queues

- **Listening lists** (books, and limited-run podcasts): finished items crossed off. Below, what to add next, filterable by type.
- **Playlists**: episodes or songs you pick, never both, or a Spotify playlist imported in order, from a public link (importing it again updates its songs and keeps those you added, after them) or Spotify's data export: your own copy of a song, else YouTube Music's, listing those neither has.
- **Mixes** alternate between any number of books and podcasts: one chapter or episode from each in turn. Each title picks up its latest run and moves it on; one with nothing left leaves. A title you interrupt comes back first, where you left it. Auralis keeps one, _In Progress_: titles heard this past month with something left. A mix plays from layer 4; in the other styles, Play on another episode, book or list ends it.
- **Digests** are mixes Auralis generates, each picking or creating its own runs. Those never become a show's latest, so autoplay and Up next keep your place. _The Digest_ alternates between every subscription's unplayed episodes of the last 14 days; a custom digest, between shows you name. Each show's run goes oldest or newest first. Finishing an episode, or Next, marks it played and it leaves; jumping past does not. Unlike other mixes, a digest sets the spoken queue aside, and nothing else plays once it ends. Playing the queue's current episode, or its next if that finished, brings it back; playing the digest, or an episode from its page, brings the digest's back.
