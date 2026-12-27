---
id: get
nav: Getting things
part: The product
---
## Getting what you don't have

One pipeline and status vocabulary for all three media, so every request renders alike.

::: diagram get

- **"Done" means it plays.** A request reaches <span class="pill t-lib">In library</span> only once the item is in the local index, so the card turns playable by itself.
- **A Requests view** (opened from global Search) lists your albums and books in flight with source, size, status, retry and cancel. Podcasts never appear: a new show or channel is an unlisted request, seen as subscribing.

### Music

- **Songs: kept from YouTube Music.** A song you stream is **added automatically once about 90% has played**; a few seconds and a skip doesn't count. By hand it's _Add to library_ in the song's three-dot menu, not a button on the card or in Now Playing. The server saves the original Opus stream without re-encoding, reusing any cached copy, and writes tags from the matching MusicBrainz release for Jellyfin. It lands in `/data/media/Music` and turns into an owned card.
- **Albums: always by torrent, in lossless.** Until it arrives, it streams from YouTube Music. Not through Lidarr; Auralis does what you do by hand:
  - searches Prowlarr with several query forms (artist + album, album alone, discography packs), with results cached and spread across indexers so it stays under their limits;
  - scores each release on format (FLAC over 320 over the rest), how well its track list fits the usual edition, or the smallest with every song you kept (others only from the picker), a sensible size and seeders;
  - picks automatically only when one release clearly wins. Otherwise the request shows <span class="pill t-req">Needs choice</span> with the candidates, one tap to choose;
  - imports itself: matches the files to an edition by track list, tags them, files them under `/data/media/Music` (sharing the torrent's disk space, so seeding continues) and refreshes Jellyfin. Any songs from that album already kept from YouTube Music are replaced by the lossless copies, with play history and favourites following the MusicBrainz ids.
  - **A clean album catalogue** from MusicBrainz, unlike Lidarr's raw one:
    - **one entry per album**, with its editions, remasters and regional releases folded under it;
    - EPs, singles, compilations and live albums shown in their own groups;
    - **gaps filled from YouTube Music and Deezer**: albums they list that MusicBrainz lacks still appear, play through YouTube Music, and can be added like any other.

### Books

- **Books are request-only**, a hard line. A book you don't own is greyed out; tapping it requests it and shows _Requested_, with download progress in search. Requests sit among the library's items, greyed with their live status, with no separate filter.
- **Book imports are Auralis's job, not yours.** A finished download needs four hand-run Claude commands on mediaserver (`~/.claude/commands/`); each becomes a step of the book fulfil job:
  - `audiobook-import`: hardlink the download into `/data/media/Books/<Author>/<Book>`, wrapping loose audio files in their own book folder, without copying data, so seeding continues;
  - `audiobook-narrator-tag`: write a clean title to `metadata.json`, and add the narrator's name only when you own the same book in more than one narration;
  - `audiobook-series-tag`: set the series and its number from Audible and Audnexus, one narration per series so the series view has no duplicates or gaps;
  - `audiobook-author-image`: add an author photo when the folder has none and give it to Audiobookshelf (Audnexus has author images, so no web scraping).

  Audiobookshelf then picks up **only the new folder** through its folder watcher (on for Books), never a full scan.

### Podcasts

- **Podcasts are subscriptions**, and per your notes **you subscribe to listen**. Episodes of shows you don't follow are greyed out; playing one yourself subscribes you. Unsubscribing is yours alone, until nobody follows the show: then it and its downloaded episodes are deleted from Audiobookshelf. Shows already without followers stay. Subscribing gives you the whole show at once, played from the feed, and as Auralis's stubs in Audiobookshelf within the hour. Episodes live in Audiobookshelf, whose app keeps what's downloaded if Auralis breaks; stubs, like channels, need Auralis running.

### YouTube channels

A channel you add comes in as an audio-only show in your Podcasts library, with SponsorBlock.

- **Adding a channel** happens only in Search, where it ranks among podcasts or its pasted link finds it. Auralis serves an ordinary podcast feed for it (`/feeds/youtube/{channel}.xml`): one episode per upload, carrying its title, description, date, and thumbnail as cover art. Each episode's file is the video's audio-only stream, SponsorBlock segments cut out. Audiobookshelf subscribes like any feed, so the show gets progress, autoplay and digests. Until Audiobookshelf has an episode, Auralis lists it and plays it from YouTube. New episodes download automatically; older ones when you ask in either app, and all follow your other shows' 7-day clean-up. Shorts and livestreams are left out by default, per channel.
- **SponsorBlock.** Segments come from SponsorBlock's public API (no key; checked live). By default Auralis removes sponsor reads, self-promotion and "like and subscribe" reminders; intros, outros, filler and non-music sections in music videos can be switched on per channel. They're cut from the file without re-encoding, so the Audiobookshelf app, downloads and Android Auto get the clean version. The cut file is cached, so every fetch matches. Segments are community-submitted, often days after an upload, so an episode you haven't started is re-cut when new ones arrive; one you've started is left alone, so your position doesn't jump, and Auralis's players skip the new segments live.
- **Cut episodes, full videos.** Auralis keeps each episode's cut list, so position sync with your YouTube account maps between the cut episode and the full video, both ways.
