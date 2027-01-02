Auralis plays the audiobooks, podcasts and music a household keeps on its own servers (Audiobookshelf for books and podcasts, Jellyfin for music), and songs from YouTube Music, and fetches what the library lacks. This is all its server does for a client. Every path begins at the server's own address. Bodies and answers are JSON, but for sound and pictures.

## Signing in

People sign in at the household's own sign-on, which the server sends them to. Each browser or app is a _device_ of theirs, with queues of its own.

- **A web page** sends the browser to `/api/auth/login?return_to=/where/it/was`. It comes back there with a session cookie, which every later call carries by itself. A sign-in that failed comes back to `/sign-in?error=<code>&return_to=…`. The page must be served from the server's own address: there is no CORS, and a write from another site is refused.
- **An app** makes a PKCE verifier and a `state` of its own, and opens a browser at `/api/auth/login?client=…&code_challenge=…&app_state=…`. `client` is its id, one of `ClientId`, whatever kind of device it is on: the server knows each app by it, and sends the browser back to that app's own address and no other, as `auralis://auth/callback?code=…&state=…` for `android`. The app then swaps the code at `POST /api/auth/token` for a token, sent from then on as `Authorization: Bearer <token>`. A new app is first added to the server's list (`server/src/auth/clients.ts`).

A 401 on any call means signing in again. `GET /api/health` needs no sign-in, and says which release the server is.

## Rules that hold everywhere

- **Refs.** An item is named by a `MediaRef`, `{ source, id }`; in a path or a query it is written `source:id`. Keep it as it comes.
- **Units.** New fields are in seconds, or, where the name ends in `Ms`, in milliseconds; a name that ends in `At` is a moment, in milliseconds since the epoch. Some fields of today are otherwise, such as `startAt` and `endAt`, which are seconds into an item, and `ms`, `from` and `at`; each says its own.
- **One card.** Every row that shows a thing says `kind`, `title`, `creators`, `art`, `parent` (an episode's show, a song's album), `availability` and `youtube` by those names, so one card draws them all; one of the library also says `progress` and `finished`. Other names beside them, such as `sub` and `artist`, say the same in another form. Three things differ: a list calls a `track` a `song`; a thing to ask for has in `ref` what to ask by, in `item` what it became, and in `progress` its download; and a page's own episodes and tracks say only what the page does not.
- **Nothing there.** A field that is always sent is null when it has nothing to say, and its description says when that is. One that is not required is left out.
- **Words.** Titles and names are as their source has them. All else a person reads is the client's to say: states and reasons come as fixed words.
- **Pictures and sound** come as ready addresses, each a path on this server (`art`, `url`), and need the sign-in like any call. Every `art` takes `?size=` `small`, `medium` or `large`.
- **It only grows.** Routes and fields are added, and none is taken away while an installed client needs it. Ignore a field you do not know. A route the server does not have answers 404 `no_such_route`.

## Refusals

Anything but a success is `{ "error": "<code>" }`. Each route lists its codes, and `ErrorCode` all of them. More are added in time: go by the status for one you do not know. 401 is for signing in again; 502 and 503 are for trying again later; a 429 or 503 may say in `Retry-After` how many seconds later.

## Playing

There are two ways to play, and a player keeps to one of them.

**By plans, with no queue of its own.** `POST /api/play` with an item answers a `PlaybackPlan`: the files, the chapters, where to start, and the play it has opened (`progressTarget`). Play the files; report to `POST /api/progress` every 10 seconds or so, and at each pause and seek; stop where an answer says `endAt`. When the item ends, plan the plan's `next`. `POST /api/play/{playId}/close` ends it. The server moves the device's queues along by itself.

**By the session, which has all the queues do.** `GET /api/sessions/this` answers both queues, what each is on (`currents`) and what comes next (`upcoming`), each with the files to play it. Every change, such as a play, a Next or a new order, is a command to `POST /api/sessions/this/commands`, whose answer is the new session. To play something, send an `add` with `how` `now`, and play what `currents` has for the `active` queue. It tells `position` every 10 seconds or so, and at each pause and seek. As it goes on to the next entry by itself, it tells a last `position` at the end of the one that is over, then `started`, in one batch. Without that `position` the listening since the one before is lost, and an episode or a book last told of more than 30 seconds from its end is not finished. With nothing to go on to, the `position` is all there is to tell. A seek into another chapter of the book that plays is told going forward as `started`, which is at the chapter's start, then a `position` with the exact place; and going back as a `position` with `backTo`.

A session's answer is all it takes to begin anything: what `currents` has says what it is, of which show, whether that is a YouTube channel (`youtube`), and where to start, with the files of the song, the episode or the chapter. A book or an episode takes two things more, each asked for once, as it begins:

- **The rest of the book.** The session is answered every 10 seconds or so, so it leaves out the list of chapters and the files of the other chapters. `GET /api/downloads/{ref}` has them all and starts nothing, so it may be asked for ahead, and what it says be kept. `GET /api/downloads` names what the spoken queue comes to next, for a player that keeps that. What plays as a transcode it refuses with `unsupported_format`; the plan below has that, and the rest too.
- **An open play**, which makes one listen of what is told. To have one:

1. Send the commands first, so that the queue is on it.
2. Then `POST /api/play` with its ref. As the queue is on it already, nothing in the queues changes. Keep the place the session gave, and not the plan's.
3. Tell where you are by `position` alone, and not by `POST /api/progress` too: the server passes it on to the open play.
4. A play that nothing is told of closes by itself, after an hour, or sooner for a transcode. Plan again when going on after that.

Playing need not wait for the plan. Without one the place is kept all the same, but the listening reaches Audiobookshelf in pieces.

An entry whose `tracks` is null is planned too: that opens it, or says why it cannot play. When the plan or a file is refused with 404, 409 or 422, the entry cannot play: send `next`. It is then listed as played, with no listening counted, though of a digest it is marked played. With 502 or 503 it may play later, so stay on it and try again. A track whose `mime` is `application/vnd.apple.mpegurl` is an HLS playlist, and any other is one file that takes ranges. While an episode with `youtube` begins, ask `GET /api/skips/{ref}` for the parts to pass over, and let a part play when the person went into it.

Nothing is pushed to a client. A device's session changes by its own commands and plays, and besides when the person changes a setting or a list it plays from; so read it again when the app is opened, or has been paused for long.

## The queues

A device has two queues, `music` and `spoken`, and the controls drive the `active` one. After its current item a queue plays three lists in turn: `user`, `context` and `line`. Then comes what keeps it `going`, such as a radio or a mix, or else autoplay, where the person has that on. What came in together, as an album's songs did, is one of its `groups`.

Where an added item lands goes by the person's queue style. A _whole thing_ is an album, a book, a list, or several loose songs or episodes added at once; of one that is played now, the first entry plays and the table says where the rest goes. "Next" stands for the entries at the front that were put there with Play next.

|                          | `youtube`                                        | `spotify`                                         | `auralis`                                           |
| ------------------------ | ------------------------------------------------ | ------------------------------------------------- | --------------------------------------------------- |
| Play, a whole thing      | front of `user`; what the queue played from goes | front of `context`, whose old rest plays after it | front of `context`; what the queue played from goes |
| Play next, one item      | front of `user`                                  | front of `user`                                   | `user`, after its Next                              |
| Play next, a whole thing | front of `user`                                  | front of `user`                                   | `line`, after its Next                              |
| Play last, anything      | end of `user`                                    | end of `user`                                     | end of `line`                                       |

Playing one song or episode moves nothing else, but an episode played from its show's page takes the place of what the queue played from, as a whole thing does.

What is put next in the queue that is not active plays once the current item ends, and the controls move there (`switchAfterCurrent`); what is put last there waits until the active queue has nothing left but autoplay (`called`, `switchAtEnd`).

## Playing with no connection

A player can wait for each answer and hold only what it says. One that goes on when the server is out of reach, or slow, does more by itself:

- it plays through `upcoming`, and tells `started` as it goes on;
- it keeps its commands in a log, each with its id and the time it happened, until an answer names it; a batch sent twice applies once; one refused with 400 is sent again a command at a time, and the command refused then is dropped;
- it moves its own copy of the queues as each command will, by what the commands say of themselves and the table above;
- it loops the one song that repeats;
- it finds the files of what it has just added, which only an answer names, at `/api/media/{ref}/tracks/0` for a song or an episode, and in `GET /api/downloads/{ref}` for a book.

The server has the last word: its answer replaces what the player holds. It alone decides what a list, an album or a show holds when an `add` names it by `of`; where a book or an episode goes on, unless `from` says; autoplay's picks; the order of a shuffle, unless `order` says; what moves when somebody changes a list a queue plays from; and what comes after the entries it has shown.

Of a list longer than those, a player adds to `more` what lands past them. When a whole thing played now takes the place of entries past them, only the answer says how many went, so `more` stays as it is till then. When a whole thing in a cut `line` is reached, what `more` counts there goes along to `context`, as only the server knows how much of it is of that thing.

**Ids.** An entry added with no `itemId`, or as part of a whole thing, gets an id that the player can work out as well. It is the command's id in lower case, its last 48 bits XORed with a hash of the text `source:id:chapter:n`: the entry's ref, its chapter or nothing, and how many of the same came before it in the command. The group the command makes has the command's own id; the `n`th one after it, from 1, that id changed in the same way by `group:n`.

The hash goes over the text's UTF-16 units `c`, all of it on unsigned 32-bit numbers that wrap. Begin with `a = 0x811c9dc5` and `b = 0x41c6ce57`. For each `c`: `a = (a ^ c) * 0x9e3779b1`, `b = (b ^ c) * 0x5f356495`. Then `a = ((a ^ a >>> 16) * 0x85ebca6b) ^ ((b ^ b >>> 13) * 0xc2b2ae35)`, and with that `a`, `b = ((b ^ b >>> 16) * 0x85ebca6b) ^ ((a ^ a >>> 13) * 0xc2b2ae35)`. The 48 bits are the upper 16 of `b`, then all of `a`. So the song `jellyfin:0123456789abcdef0123456789abcdef`, added by the command `11111111-1111-4111-8111-111111111111`, gets `11111111-1111-4111-8111-75b7ac70df1f`.

The repository has `schema/cases/queue.json`: what the server's queues do with one command after another, for a player to be tried against. `schema/README.md` says how to read it.
