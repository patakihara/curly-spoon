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
- **Chapter names are for reading.** Auralis asks Audible for each book's chapters and shows them where they fit the files to a few seconds, so a chapter always starts where it says. A book Audible lacks shows its files' own chapters, less what is there for sorting: "HPMOR 007 - Chapter 7 - Reciprocation" is "Chapter 7 – Reciprocation". The files are never changed.
- **In-library marking:** not-playable items are greyed out. Streamable ones stay normal, with "Streams" on their meta line.

### Accounts, and one listening session per device

- **Users**: each household member has their own account, taste profile, queues, lists, digests and recommendations. Everyone signs in through the household's single sign-on (Authelia over LLDAP; Jellyfin checks the same directory through its LDAP plugin), with Auralis as one more OpenID Connect client. At first sign-in Auralis finds each person's ABS and Jellyfin user by login name, ignoring case and accents, and pins those upstream ids; a member with no ABS account gets a listen-only one from Auralis; Jellyfin accounts are never created. `lldap_admin` members are Auralis admins, owning providers, paths and approvals.
- **Sessions are per device, and by default they don't mix**: the phone's and the laptop's queues are separate, and each resumes its own, even after a restart, from the server's per-(user, device) store.
- **What is shared across a user's devices** is library state, not the session: your position in a book or episode (in Audiobookshelf), favourites, lists and history.
- **Mixing is explicit**: "Continue here" moves another device's session to this one, and "Play on…" sends this one elsewhere. Both come later.
- **Recommendations are per user.** One person's listening never reaches another's Browse.

### Your YouTube account

**Watched state and position for your YouTube channels** sync with your YouTube account, opt-in per person, off until you connect it, and only for the channels you've added. Google's API hides watch history, so this uses your browser sign-in cookies, stored encrypted on the server under your user only.

- **From YouTube:** an hourly job checks your watch history for videos from your channels. A finished video marks the episode played; a half-watched one sets your position in it. YouTube gives only a percentage, so Auralis resumes a few seconds early. Anything else in the history is skipped, not stored.
- **To YouTube:** on pause and stop, Auralis sends your position as the "watched up to here" report YouTube's own player sends; finishing an episode marks the video watched. Whichever side played most recently wins.
- **Accounts never mix.** Each person's cookies serve only their own sync and their own Audiobookshelf progress. The show feeds are fetched without any account, so they carry nothing personal.
- **When it breaks:** when the cookies expire, sync pauses and Settings shows a "YouTube sign-in expired" warning with how to re-export them. Channels keep updating and playing without your account.

### Shared files, personal view

- **Files are stored once, for the whole household**: one Music library in Jellyfin, one Books and one Podcasts library in Audiobookshelf.
- **Auralis shows each person their own library**: what they added, requested, subscribed to or played; things already on the server count as yours once played, except a show you unsubscribed from.
- **Everyone else's things stay findable**: search covers the household, and those results play at once through Auralis's own account, not as requests.
- **"Show everyone's library" is a setting**, only in Settings, never a toggle on library screens.
