# schema

The one place an API shape is written. Everything else that knows the API's shapes is generated
from here.

- `src/` holds the zod schemas and the route declarations (method, path, response schema). The
  server serves each declared route and parses its answer through the route's schema.
- `cases/queue.json` holds what the server's queue does with one command, recorded from the server
  itself, for a player to be held to; its format is below.
- `test/` holds the tests of those schemas; it stays out of the server image, which copies `src/`.
- `codegen/` turns them into three files:
  - `schema/generated/openapi.json`, the OpenAPI 3.1 document (zod-to-openapi);
  - `web/src/generated/api/schema.ts`, the web client's types (openapi-typescript), used through
    openapi-fetch in `web/src/api/client.ts`;
  - `android/app/src/main/java/net/develivarr/auralis/generated/api/ApiModels.kt`, the Android
    models as kotlinx.serialization data classes, from the in-repo generator `codegen/kotlin.ts`.

Run `pnpm gen` after changing `src/` and commit its output. CI regenerates and fails when the
committed output differs. Folders named `generated` are never edited by hand.

The Kotlin generator accepts the OpenAPI subset zod emits, and nothing else:

- a component that is an object with properties, or a string enum;
- a property that is `string` (`String`), `boolean` (`Boolean`), `number` (`Double`), `integer`
  (`Long`, or `Int` for format `int32`), an array of any accepted shape (`List<T>`), an inline
  string enum, or a `$ref` to another component;
- a nullable property, written `type: [<type>, "null"]` or, for a reference, an `allOf`, `anyOf`
  or `oneOf` of exactly one `$ref` and one schema whose only key is a type including `null`. It
  becomes `T?`; a property left out of `required` becomes `T? = null`.

An inline enum becomes the class `<Component><Property>` (`Item` appended for an array's items).
The generator throws, naming the component and property, on anything else: any other
`allOf`/`anyOf`/`oneOf`, a nested inline object, a type list with more than one non-null type,
a non-string enum, two enum values with the same constant name, an array without `items`, an
unresolvable `$ref`, a component or property name that is not a Kotlin identifier (or is a Kotlin
keyword), and an inline enum class name that a component or another inline enum already has.

## Building a player

A device's session is read with `GET /api/sessions/this` and changed with
`POST /api/sessions/this/commands`. What each field and command means stands beside it in
`src/sessions.ts` and `src/commands.ts`; this is who does what.

The server decides:

- what is queued, once it has a player's commands: its answer replaces what the player holds;
- what a list, an album or a show holds when an `add` names it by `of`, and what of a list of episodes
  or books is left out as played already;
- where a book or an episode goes on, unless `from` says;
- autoplay's picks, and the order a shuffle puts entries in, unless `order` says;
- what moves in a queue when somebody changes a playlist it plays from;
- in YouTube Music style, how many of the entries past those shown give way to a whole thing played now. A
  player leaves `more` as it is till the answer.

A player does itself, whenever the server is out of reach or slow to answer:

- plays through `upcoming`, which has the files to play, and tells `started` as it goes on;
- keeps its commands in a log, each with an id and the time it happened, until an answer names it;
  a batch sent twice applies once;
- moves its own copy of the queue as each command will: where an added item lands (`placement`), what
  gives way to it (`replaces`), what it cuts short in the middle and brings back, under which ids
  (`entryIds`, `groupId`), what plays after what across the two queues, and what a jump, a seek to another
  chapter, Back, a removal, a move, Clear or a round of repeat does. The rules are
  at the top of `server/src/queues/engine.ts`, and the cases below hold a player to them;
- tells a seek into another chapter of the book that plays as `started` going forward, and as a `position`
  with `backTo` going back, whatever is queued in between: what was put next stays next;
- loops the one song that repeats;
- passes over the parts `GET /api/skips/{ref}` names in a YouTube episode. It asks as the episode begins,
  without waiting for it, and lets a part play when the person went into it.

A list longer than `QUEUE_SHOWN` is cut, and `more` counts what follows. A player adds to that count
what lands past what it was shown. Once it has played all it was shown of a cut list, only the server
knows what is next. When it reaches a whole thing in a cut `line`, and has that thing's entries up to
where the list is cut, what `more` counts there goes along to what the queue plays from: the server alone
knows how much of it is of that thing.

### `cases/queue.json`

One JSON object, plain data, written by `pnpm gen` from `server/src/queues/cases.ts`:

- `things`: everything the cases play, as a player knows it from its pages. `kind` is `song`, `album`,
  `episode`, `show`, `book` or `list`; `queue` the queue it plays in; `ref`, or `list` for a list's id,
  its name; `entries` what it goes in as, a chapter with where it starts in the book (`startMs`); `show`
  an episode's show.
- `starts`: the sessions the cases begin from, by name.
- `cases`: each has its `name`; whether a `player` must get it right alone; the name of its `start`; the
  `command`, exactly as the route takes it, or a new `style`, which is a setting; the `result` as the
  route answers it, without its id; and the session `after`.

A session has the fields of `SessionView`, without titles of entries, positions and tracks. `upcoming`
holds ids alone, and none of autoplay's picks: those are the start's `picks`, which play once nothing
else is left. A start's `played` is what has played, oldest first, which Back goes by. `after.queues`
holds only the queues that changed.

To run a case: load the start, apply the command, and compare every field of `after`, but:

- an id that begins with `eeeeeeee` was made by the server, and any id will do in its place;
- `groups` are in no order, and of a cut queue only those count that an entry shown names, or that it plays
  from: what came with an entry not shown is not for a player to know;
- of a cut list, compare the entries as far as the player has them, and how many there are in all: those
  it has and its `more`, against those of the case and its `more`. `upcoming` is compared so too;
- the `group` of an entry Back brought back is the server's to know.

A case has no positions, so nothing in it is as good as over: a chapter or an episode of a list that a play
cuts short always comes back. By the position it told last, a player leaves out one within 30 seconds of its
end.

Those that are not for a player to get right alone (`player` is `false`) say what the server's answer
will change: the order it shuffles in, songs played before repeat was turned on, a cut list that gives way
in YouTube Music style, a second Back in a row, which goes by plays an answer does not tie together, and a
change of style, which only a server takes.
