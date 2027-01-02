---
id: library
nav: Library & accounts
part: The product
---
## Library and accounts

### Your library

- **Library pages stay pure.** External items appear only on Browse, in Search, and on artist or author pages. Your requests sit among your items, greyed with their status.
- **Artist and author pages** do what Spotify's do, plus an "In your library" carousel.
- **Library:** a 3-across grid on phones, bigger on desktop, a grid/list toggle, and sort by title, artist or **Random** (tap again to reshuffle).
- **A podcast story in parts** ("Part One", "(2/3)") stands together, in order, however its show is sorted.
- **An album on several discs** is one album, even where Jellyfin has each disc apart.
- **New episodes** of the podcasts you follow are notified on Android, within about two hours of coming out. None you have begun, or from before you followed.
- **Chapters** come from Audible where they fit a book's files to a few seconds, so each starts where it says. Any other book shows its files' own, their names cleaned: "HPMOR 007 - Chapter 7 - Reciprocation" is "Chapter 7 – Reciprocation".
- **In-library marking:** what you own is marked wherever other things show too; not-playable items are greyed out. Streamable ones stay normal, with "Streams" on their meta line.

### Accounts, and one listening session per device

- **Users**: each household member has their own account, taste profile, queues, lists, digests and recommendations. Everyone signs in through the household's single sign-on (Authelia over LLDAP; Jellyfin checks the same directory through its LDAP plugin), with Auralis as one more OpenID Connect client. At first sign-in Auralis finds each person's ABS and Jellyfin user by login name, ignoring case and accents, and pins those upstream ids; a member with no ABS account gets a listen-only one from Auralis; Jellyfin accounts are never created. `lldap_admin` members are Auralis admins, owning providers, paths and approvals.
- **Sessions are per device**: the phone's and the laptop's queues are separate, and each resumes its own, even after a restart.
- **What is shared across a user's devices** is library state, not the session: your position in a book or episode (in Audiobookshelf), lists and history.
- **Mixing is explicit**: "Continue here" moves another device's session to this one, and "Play on…" sends this one elsewhere. Both come later.
- **Recommendations are per user.** One person's listening never reaches another's Browse.

### Your YouTube account

**Watched state and position for your YouTube channels** sync with your YouTube account, off until you connect it, and only for the channels you've added. Google's API hides watch history, so this uses your browser sign-in cookies, stored encrypted on the server under your user only. Until Settings can, a server command connects it.

- **From YouTube:** an hourly job checks your watch history for videos from your channels. A finished video marks the episode played; a half-watched one sets your position, to the second. Anything else in the history is skipped, not stored.
- **To YouTube:** on pause and stop, Auralis sends your position as YouTube's own player does; finishing an episode marks the video watched. The side that moved since the last check wins, a replay included; if both did, or at the first check, a finish wins, else Audiobookshelf's place. Marking unplayed never syncs. Connecting another account starts afresh.
- **Accounts never mix.** Cookies serve only their owner's sync; show feeds are fetched without an account.
- **When it breaks:** when the cookies expire, sync pauses and Settings says how to re-export them; channels keep playing.

### Shared files, personal view

- **Files are stored once, for the whole household**: one Music library in Jellyfin, one Books and one Podcasts library in Audiobookshelf.
- **Auralis shows each person their own library**: what they added, requested, subscribed to or played; things already on the server count as yours once played, except a show you unsubscribed from.
- **Everyone else's things stay findable**: search covers the household, and those results play at once through Auralis's own account, not as requests.
- **"Show everyone's library" is a setting**, only in Settings, never a toggle on library screens.
