/**
 * The recorded cases: what the engine does with one command, for a player that moves its own queue
 * while it cannot reach the server. Each case is a session as `GET /api/sessions/this` shows it, one
 * change, and the session after, all from the engine itself. `writeCases.ts` writes them to
 * `schema/cases/queue.json`, whose format `schema/README.md` describes. The same every time: ids are
 * counted up, chance and the clock are fixed.
 */
import { isDeepStrictEqual } from 'node:util';
import {
  type Command,
  type CommandResult,
  type MediaRef,
  mediaRefKey,
  QUEUE_SHOWN,
  type QueueItem,
  type QueueStyle,
  type QueueType,
  type RepeatMode,
} from '@auralis/schema';
import { tappedIn } from '../lists/play.js';
import {
  emptyQueue,
  type Going,
  type GroupFrom,
  keptQueue,
  type SessionValue,
} from '../store/listeningSessions.js';
import { storedAutoplay } from './autoplay.js';
import { applyCommand, type CommandDeps, type QueueCommand } from './commands.js';
import { isShuffled, setQueueStyle } from './engine.js';
import { type ShownQueue, shownQueue, switchAtEnd } from './shown.js';
import { upcoming } from './upcoming.js';
import { type Expansion, type ItemKind, queued } from '../store/queueEntries.js';

/** What a player knows of an item, from its page: which queue it plays in and the entries it is. */
interface CaseThing {
  kind: 'song' | 'album' | 'episode' | 'podcast' | 'book' | 'list';
  queue: QueueType;
  ref?: MediaRef;
  list?: string;
  title: string;
  /** Its entries, a chapter with where it starts in the book; a podcast's are not queued by adding it. */
  entries: { ref: MediaRef; chapter?: number; startMs?: number }[];
  /** An episode's podcast. */
  podcast?: MediaRef;
}

type CaseQueue = Omit<ShownQueue, 'type' | 'position' | 'digest' | 'rev'>;

/** What of a session a command may change, short of its queues. */
interface CaseSession {
  style: QueueStyle;
  active: QueueType;
  switchAfterCurrent: QueueType | null;
  switchAtEnd: QueueType | null;
  shuffle: boolean;
  repeat: RepeatMode;
  /** The ids of what plays next, but for autoplay's picks. */
  upcoming: string[];
}

/** A session a case begins from. */
interface CaseStart extends CaseSession {
  queues: Record<QueueType, CaseQueue>;
  /** Autoplay's picks, which follow `upcoming`. */
  picks: QueueItem[];
  played: { seq: number; queue: QueueType; ref: MediaRef; chapter?: number; skipped?: boolean }[];
}

interface Case {
  name: string;
  /** Whether a player must get it right alone. */
  player: boolean;
  /** The name of the session it begins from, among `starts`. */
  start: string;
  /** The command told; a change of style, which is a setting, has `style` in its place. */
  command?: Command;
  style?: QueueStyle;
  result: Omit<CommandResult, 'id'>;
  /** The session after, with only those of its queues that changed. */
  after: CaseSession & { queues: Partial<Record<QueueType, CaseQueue>> };
}

const song = (id: string): MediaRef => ({ source: 'jellyfin', id });
const spoken = (id: string): MediaRef => ({ source: 'abs', id });
const songsOf = (ids: string) => ids.split(' ').map((id) => ({ ref: song(id) }));

const CHAPTER_MS = 60_000;

const single = (id: string): CaseThing => ({
  kind: 'song',
  queue: 'music',
  ref: song(id),
  title: `Song ${id}`,
  entries: songsOf(id),
});
const album = (id: string, title: string, tracks: string): CaseThing => ({
  kind: 'album',
  queue: 'music',
  ref: song(id),
  title,
  entries: songsOf(tracks),
});
const episode = (id: string, podcast: string): CaseThing => ({
  kind: 'episode',
  queue: 'spoken',
  ref: spoken(id),
  title: `Episode ${id}`,
  entries: [{ ref: spoken(id) }],
  podcast: spoken(podcast),
});

/** Everything the cases play, by the name they call it. */
const THINGS: Record<string, CaseThing> = {
  ...Object.fromEntries(
    ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'k1', 'k2', 'k3', 's1', 's2', 's3', 's4'].map((id) => [
      id,
      single(id),
    ]),
  ),
  albumA: album('albumA', 'Album A', 'a1 a2 a3'),
  albumB: album('albumB', 'Album B', 'b1 b2 b3'),
  // The person keeps it shuffled, which no player can tell from an answer until it plays.
  albumK: album('albumK', 'Album K, kept shuffled', 'k1 k2 k3'),
  mix: {
    kind: 'list',
    queue: 'music',
    list: 'mix',
    title: 'A mix',
    entries: songsOf('s1 a2 s2 b3'),
  },
  ...Object.fromEntries(['e1', 'e2', 'e3'].map((id) => [id, episode(id, 'podcastE')])),
  ...Object.fromEntries(['f1', 'f2'].map((id) => [id, episode(id, 'podcastF')])),
  podcastE: {
    kind: 'podcast',
    queue: 'spoken',
    ref: spoken('podcastE'),
    title: 'Podcast E',
    entries: ['e1', 'e2', 'e3'].map((id) => ({ ref: spoken(id) })),
  },
  podcastF: {
    kind: 'podcast',
    queue: 'spoken',
    ref: spoken('podcastF'),
    title: 'Podcast F',
    entries: ['f1', 'f2'].map((id) => ({ ref: spoken(id) })),
  },
  book: {
    kind: 'book',
    queue: 'spoken',
    ref: spoken('book'),
    title: 'A book',
    entries: [0, 1, 2].map((chapter) => ({
      ref: spoken('book'),
      chapter,
      startMs: chapter * CHAPTER_MS,
    })),
  },
  commute: {
    kind: 'list',
    queue: 'spoken',
    list: 'commute',
    title: 'Commute',
    entries: ['f2', 'e1', 'f1'].map((id) => ({ ref: spoken(id) })),
  },
};

const thingOf = (ref: MediaRef): CaseThing | undefined =>
  Object.values(THINGS).find((t) => t.ref !== undefined && mediaRefKey(t.ref) === mediaRefKey(ref));

const fromOf = (thing: CaseThing): GroupFrom | null => {
  if (thing.kind === 'list') return { kind: 'list', list: thing.list! };
  if (thing.kind === 'episode') return { kind: 'podcast', ref: thing.podcast! };
  return thing.kind === 'song' ? null : { kind: thing.kind, ref: thing.ref! };
};

const KINDS: Record<CaseThing['kind'], ItemKind | null> = {
  song: 'track',
  album: 'album',
  episode: 'episode',
  podcast: null,
  book: 'book',
  list: null,
};

/** The engine's own lookup of `thing`; null for a podcast, which no player queues whole. */
function expansionOf(thing: CaseThing): Expansion | null {
  const kind =
    thing.kind === 'list' ? (thing.queue === 'music' ? 'track' : 'episode') : KINDS[thing.kind];
  if (kind === null) return null;
  const entries = thing.entries.map(({ ref, chapter }) => ({
    ref,
    ...(chapter === undefined ? {} : { chapter }),
  }));
  return { kind, entries, from: fromOf(thing) };
}

const NOW = 1_760_000_000_000;

type Told = Command extends infer C ? (C extends Command ? Omit<C, 'id' | 'at'> : never) : never;

/** A command, or a change of style, once the ids of what is queued are known. */
type Change = Told | { style: QueueStyle };
type Step = Change | ((id: (name: string) => string) => Change);

/** An `add` of the things or items named, tapped `on` a page or not. */
const add = (
  names: string,
  how: 'now' | 'next' | 'end' | 'default' = 'now',
  {
    on,
    ...more
  }: { on?: string; at?: number; start?: number; from?: number; shuffle?: boolean } = {},
): Told => {
  const { at, ...rest } = more;
  const named = names === '' ? [] : names.split(' ').map((name) => THINGS[name]!);
  const page = on === undefined ? undefined : THINGS[on]!;
  return {
    type: 'add',
    refs: named.map(({ ref }) => ({ ref: ref! })),
    how,
    ...rest,
    ...(page === undefined
      ? {}
      : {
          of: {
            kind: page.kind as 'album' | 'podcast' | 'list',
            ...(page.ref === undefined ? { list: page.list! } : { ref: page.ref }),
            ...(at === undefined ? {} : { at }),
          },
        }),
  };
};
const next: Told = { type: 'next' };
const back: Told = { type: 'back' };
const jump = (name: string) => (id: (name: string) => string) => ({
  type: 'jump' as const,
  itemId: id(name),
});
/** The player went to this chapter of the book by itself, which it names as it is queued. */
const went = (chapter: number) => (id: (name: string) => string) => ({
  type: 'started' as const,
  itemId: id(`book ${chapter}`),
  ref: spoken('book'),
  chapter,
});
const remove =
  (...names: string[]) =>
  (id: (name: string) => string) => ({
    type: 'remove' as const,
    itemIds: names.map(id),
  });
const move = (name: string, before: string | null) => (id: (name: string) => string) => ({
  type: 'move' as const,
  itemId: id(name),
  before: before === null ? null : id(before),
});
const clear = (queue: QueueType): Told => ({ type: 'clear', queue });
const switchTo = (queue: QueueType): Told => ({ type: 'switch', queue });
const repeat = (mode: RepeatMode): Told => ({ type: 'repeat', mode });
const style = (to: QueueStyle): Change => ({ style: to });

interface CaseOf {
  /** What the case shows, to go behind `<style>: `. */
  name: string;
  /** What was done before, from nothing. */
  first: Step[];
  then: Step;
  /** For one a player cannot get right alone; true otherwise. */
  player?: boolean;
  /** How many entries of a list are shown, for one of a cut list. */
  most?: number;
  /** Autoplay's picks, after what music's queue ends with. */
  picks?: string[];
  styles?: readonly QueueStyle[];
}

const STYLES: readonly QueueStyle[] = ['youtube', 'spotify', 'auralis'];
const HOWS = [
  ['now', 'Play'],
  ['next', 'Play next'],
  ['end', 'Play last'],
] as const;

/** Music with something in every list its style has. */
const MUSIC: Step[] = [add('albumA'), add('s1', 'next'), add('s2', 'end')];
/** The same with an album lined up last. */
const MUSIC_LONG: Step[] = [...MUSIC, add('albumB', 'end')];
const SPOKEN: Step[] = [add('e1'), add('e2', 'next'), add('f1', 'end')];
/** A book in its second chapter. */
const BOOK: Step[] = [
  add('book', 'now', { from: CHAPTER_MS }),
  add('e1', 'next'),
  add('e2', 'end'),
];
/** An album playing, the spoken queue paused on an episode with one behind it. */
const BOTH: Step[] = [add('e1'), add('e2', 'end'), add('albumA')];
/** The same, an episode having played to its end before the one it is paused on. */
const ENDED: Step[] = [add('e1'), add('e2', 'end'), next, add('albumA')];

const PLACEMENT: CaseOf[] = HOWS.flatMap(([how, button]) => [
  ...(
    [
      ['a song', add('s3', how)],
      ['two songs', add('s3 s4', how)],
      ['an album', add('albumB', how)],
      ['a playlist', add('', how, { on: 'mix' })],
      ['a song on its album', add('b2', how, { on: 'albumB' })],
      ['a song on a playlist', add('s2', how, { on: 'mix', at: 2 })],
    ] as const
  ).map(([what, then]) => ({ name: `${button} on ${what}`, first: MUSIC, then })),
  ...(
    [
      ['an episode', add('f2', how)],
      ['an episode on its podcast’s page', add('e3', how, { on: 'podcastE' })],
      ['a book', add('book', how)],
      ['a playlist of episodes', add('', how, { on: 'commute' })],
      ['an episode on a playlist', add('e1', how, { on: 'commute', at: 1 })],
    ] as const
  ).map(([what, then]) => ({ name: `${button} on ${what}`, first: SPOKEN, then })),
]);

const CASES: CaseOf[] = [
  ...PLACEMENT,
  { name: 'Play last with nothing playing plays', first: [], then: add('albumA', 'end') },
  { name: 'a song’s plain button puts it next', first: MUSIC, then: add('s3', 'default') },
  { name: 'an album’s plain button puts it last', first: MUSIC, then: add('albumB', 'default') },
  {
    name: 'a playlist’s plain button puts it last, as an album’s',
    first: MUSIC,
    then: add('', 'default', { on: 'mix' }),
  },
  { name: 'a book’s plain button puts it next', first: SPOKEN, then: add('book', 'default') },
  {
    name: 'a song’s plain button plays it over a podcast',
    first: SPOKEN,
    then: add('s3', 'default'),
  },
  { name: 'a second Play next', first: MUSIC, then: add('s3', 'next') },
  {
    name: 'a second album put next',
    first: [...MUSIC, add('albumB', 'next')],
    then: add('', 'next', { on: 'mix' }),
  },
  {
    name: 'Play on several songs from the second',
    first: MUSIC,
    then: add('b1 s3 s4', 'now', { start: 1 }),
  },
  {
    name: 'Play on a song a playlist no longer holds goes on from its place',
    first: MUSIC,
    then: add('b1', 'now', { on: 'mix', at: 1 }),
  },
  {
    name: 'Play on a song a playlist no longer holds, its place not told, plays it alone',
    first: MUSIC,
    then: add('b1', 'now', { on: 'mix' }),
  },
  {
    name: 'Play on a book from its second minute',
    first: SPOKEN,
    then: add('book', 'now', { from: CHAPTER_MS + 5000 }),
  },
  {
    name: 'songs named twice in one Play last go under ids of their own',
    first: MUSIC,
    then: add('s3 s4 s3', 'end'),
  },
  {
    name: 'an id a player made is the entry’s',
    first: MUSIC,
    then: {
      type: 'add',
      refs: [{ ref: song('s3'), itemId: 'aaaaaaaa-0000-4000-8000-000000000001' }],
      how: 'next',
    },
  },
  {
    name: 'an id another entry has is not taken',
    first: MUSIC,
    then: (id) => ({ type: 'add', refs: [{ ref: song('s3'), itemId: id('s1') }], how: 'next' }),
  },
  {
    name: 'Play on an album the person keeps shuffled',
    first: MUSIC,
    then: add('albumK'),
    player: false,
  },
  {
    name: 'Play last on an album the person keeps shuffled',
    first: MUSIC,
    then: add('albumK', 'end'),
    player: false,
  },
  {
    name: 'Play in order on an album the person keeps shuffled',
    first: MUSIC,
    then: add('albumK', 'now', { shuffle: false }),
  },
  {
    name: 'Shuffle on an album',
    first: MUSIC,
    then: add('albumB', 'now', { shuffle: true }),
    player: false,
  },

  {
    name: 'Play on an album after several songs, a song put next',
    first: [add('s1 s2 s3'), add('s4', 'next')],
    then: add('albumB'),
  },
  {
    name: 'Play on the same album from another song',
    first: [add('a1', 'now', { on: 'albumA' }), add('s1', 'end')],
    then: add('a2', 'now', { on: 'albumA' }),
  },
  {
    name: 'Play on a playlist, songs and an album added before',
    first: [...MUSIC, add('albumB', 'end'), add('s3 s4', 'end')],
    then: add('', 'now', { on: 'mix' }),
  },
  {
    name: 'Play on a playlist once an album put last is played from',
    first: [...MUSIC_LONG, add('s3', 'end'), jump('b1')],
    then: add('', 'now', { on: 'mix' }),
  },
  {
    name: 'Play on a playlist once an album put next is played from, the one before it waiting',
    first: [add('albumA'), add('albumB', 'next'), jump('b1')],
    then: add('', 'now', { on: 'mix' }),
  },
  {
    name: 'Play on a playlist after a song that left an album put last waiting',
    first: [...MUSIC_LONG, jump('b1'), add('s3')],
    then: add('', 'now', { on: 'mix' }),
  },
  {
    name: 'Play on a playlist, one song left of an album put next, moved to its end',
    first: [
      add('albumA'),
      add('albumB', 'next'),
      (id) => ({ type: 'move', itemId: id('b1'), before: id('a2') }),
      remove('b2', 'b3'),
    ],
    then: add('', 'now', { on: 'mix' }),
    styles: ['youtube', 'spotify'],
  },
  {
    name: 'a move to the end of an album put next',
    first: [add('albumA'), add('albumB', 'next')],
    then: move('b1', 'a2'),
    styles: ['youtube', 'spotify'],
  },
  {
    name: 'Play last on an album, which plays at once as the spoken queue is over',
    first: [add('albumB'), add('e1'), next],
    then: add('albumA', 'end'),
  },
  {
    name: 'Play on an album while the queue repeats',
    first: [...MUSIC, repeat('queue'), next, next],
    then: add('albumB'),
  },
  {
    name: 'Play on an album among songs, after another',
    first: [add('albumB'), add('s4', 'end')],
    then: add('s1 albumA s2'),
  },
  {
    name: 'Play on an album over songs that came round',
    first: [add('s1'), add('s2', 'end'), repeat('queue'), next],
    then: add('albumB'),
  },
  {
    name: 'Play on an album over one put last, a song of it moved to before one put next',
    first: [add('s1'), add('albumB', 'end'), next, add('s2', 'next'), move('b3', 's2')],
    then: add('albumA'),
  },
  {
    name: 'Play on an album over one a song was moved into',
    first: [add('albumA'), add('s1', 'end'), move('s1', 'a3')],
    then: add('albumB'),
  },
  {
    name: 'Play next on several songs while music is shuffled by its own switch',
    first: [add('s1'), { type: 'shuffle', on: true }],
    then: add('s2 s3 s4', 'next'),
  },
  {
    name: 'Play on several episodes while music is shuffled by its own switch',
    first: [add('s1'), { type: 'shuffle', on: true }],
    then: add('e1 e2 f1'),
  },
  {
    name: 'Play on several songs while music is shuffled by its own switch',
    first: [add('s1'), { type: 'shuffle', on: true }],
    then: add('s2 s3 s4', 'now', { start: 0 }),
    player: false,
  },
  {
    name: 'Play on several songs after a shuffled album',
    first: [add('albumA', 'now', { shuffle: true })],
    then: add('s2 s3 s4'),
  },
  {
    name: 'several songs put last go round once they are played from',
    first: [add('s1'), add('s2 s3', 'end'), next, repeat('queue')],
    then: next,
  },
  { name: 'Next into several songs put last', first: [add('s1'), add('s2 s3', 'end')], then: next },
  {
    name: 'Play on a book over a playlist of episodes, one added',
    first: [add('', 'now', { on: 'commute' }), add('e3', 'end')],
    then: add('book'),
  },
  {
    name: 'Play on a playlist of episodes over a book paused behind an episode put next',
    first: [add('book'), add('s1'), add('e3', 'next')],
    then: add('', 'now', { on: 'commute' }),
  },
  {
    name: 'Play on a book over an episode paused behind one put next',
    first: [add('e2'), add('s1'), add('e3', 'next')],
    then: add('book'),
  },
  { name: 'Play on several episodes over a book', first: [add('book')], then: add('e1 f1') },
  {
    name: 'Play on a book after several episodes',
    first: [add('e1 f1 e2')],
    then: add('book'),
  },

  { name: 'Play on an episode in the middle of a book', first: BOOK, then: add('f2') },
  {
    name: 'Play on an episode in the middle of several',
    first: [add('e1 f1 e2')],
    then: add('e3'),
  },
  {
    name: 'Play on an episode of the playlist that plays, from elsewhere',
    first: [add('', 'now', { on: 'commute' })],
    then: add('e1'),
  },
  {
    name: 'Play on an episode in the last chapter of a book',
    first: [add('book', 'now', { from: 2 * CHAPTER_MS }), add('f1', 'end')],
    then: add('f2'),
  },
  {
    name: 'Play on an episode with the book paused behind music',
    first: [...BOOK, add('s1')],
    then: add('f2'),
  },
  {
    name: 'Play on an episode with the book paused behind an episode put next',
    first: [add('book'), add('s1'), add('e3', 'next'), next],
    then: add('f2'),
  },
  {
    name: 'Play on a playlist of episodes in the middle of a book',
    first: BOOK,
    then: add('', 'now', { on: 'commute' }),
  },
  {
    name: 'Play on an episode after a Back in a book',
    first: [add('book'), next, back],
    then: add('f2'),
  },
  {
    name: 'Play on an episode after a Back from a book to what played before it',
    first: [add('e1'), add('book'), back],
    then: add('f2'),
  },
  {
    name: 'Back to the chapter an episode was played over',
    first: [add('book'), add('f2')],
    then: back,
  },
  {
    name: 'Play on an episode on its podcast’s page over several, some added',
    first: [add('e1 f1 e2'), add('f2', 'next'), add('book', 'end')],
    then: add('e3', 'now', { on: 'podcastE' }),
  },
  {
    name: 'Play on an episode on its podcast’s page over a book',
    first: BOOK,
    then: add('e3', 'now', { on: 'podcastE' }),
  },
  {
    name: 'Play on the episode that plays, on its podcast’s page',
    first: [add('e1 f1 e2')],
    then: add('e1', 'now', { on: 'podcastE' }),
  },
  {
    name: 'Play next on an episode on its podcast’s page, which plays at once as the music is over',
    first: [add('book'), add('s1'), next],
    then: add('e3', 'next', { on: 'podcastE' }),
  },
  {
    name: 'Play last on a book, which plays at once as the music is over',
    first: [add('e1 f1'), add('s1'), next],
    then: add('book', 'end'),
  },

  { name: 'a seek on over a chapter', first: [add('book')], then: went(2) },
  {
    name: 'a seek on over a chapter and an episode put next',
    first: [add('book'), add('e1', 'next'), add('e2', 'end')],
    then: went(1),
  },
  {
    name: 'a seek on to the last chapter over an episode put next',
    first: [add('book'), add('e1', 'next'), add('e2', 'end')],
    then: went(2),
  },
  {
    name: 'a seek on in a book put next in a playlist of episodes',
    first: [add('', 'now', { on: 'commute' }), add('book', 'next'), jump('book')],
    then: went(2),
    styles: ['youtube', 'spotify'],
  },
  {
    name: 'Play on a later chapter of the book that plays, an episode put next',
    first: [add('book'), add('e1', 'next'), add('e2', 'end')],
    then: add('book', 'now', { from: CHAPTER_MS }),
  },
  {
    name: 'Play on a later chapter of the book that plays, cleared, an episode put next',
    first: [add('book'), clear('spoken'), add('e1', 'next')],
    then: add('book', 'now', { from: CHAPTER_MS }),
  },
  {
    name: 'Play on an earlier chapter of the book that plays, an episode put next',
    first: [...BOOK, add('e1', 'next')],
    then: add('book', 'now', { from: 0 }),
  },
  {
    name: 'Play on an earlier chapter of the last one, an episode put next',
    first: [add('book', 'now', { from: 2 * CHAPTER_MS }), add('e1', 'next'), add('e2', 'end')],
    then: add('book', 'now', { from: 0 }),
  },
  {
    name: 'Play on an earlier chapter after a Back in the book, an episode put next since',
    first: [add('book'), next, next, back, add('e1', 'next')],
    then: add('book', 'now', { from: 0 }),
  },
  {
    name: 'Play on an earlier chapter with one after it moved to the end',
    first: [add('book'), move('book 1', null), next],
    then: add('book', 'now', { from: 0 }),
  },
  {
    name: 'Play on a later chapter of the book paused behind music, an episode put last',
    first: [add('book'), add('s1'), add('e1', 'end')],
    then: add('book', 'now', { from: CHAPTER_MS }),
  },

  { name: 'Next', first: MUSIC, then: next },
  { name: 'Next into the album', first: [...MUSIC, next], then: next },
  { name: 'Next into the album lined up', first: [...MUSIC_LONG, jump('s2')], then: next },
  {
    name: 'Next into another album with nothing left of the one it played from',
    first: [add('albumA'), next, next, add('albumB', 'end')],
    then: next,
  },
  { name: 'Next with nothing left', first: [add('s1')], then: next },
  {
    name: 'Next with nothing queued plays autoplay’s pick',
    first: [add('s1')],
    then: next,
    picks: ['s3', 's4'],
  },
  { name: 'Next with nothing playing', first: [], then: next },
  { name: 'a jump past what is put next', first: MUSIC, then: jump('a3') },
  { name: 'a jump into the album lined up', first: MUSIC_LONG, then: jump('b2') },
  { name: 'a jump to what plays', first: MUSIC, then: jump('a1') },
  {
    name: 'the player went on by itself to what follows',
    first: MUSIC,
    then: (id) => ({ type: 'started', itemId: id('s1'), ref: song('s1') }),
  },

  { name: 'Back', first: [...MUSIC, next], then: back },
  { name: 'Back past what a jump passed over', first: [...MUSIC, jump('a3')], then: back },
  { name: 'Back with nothing played', first: MUSIC, then: back },
  { name: 'Next after a Back', first: [...MUSIC, next, next, back], then: next },
  { name: 'Play next after a Back', first: [...MUSIC, next, back], then: add('s3', 'next') },
  { name: 'Play last after a Back', first: [...MUSIC, next, back], then: add('s3', 'end') },
  { name: 'Play after a Back', first: [...MUSIC, next, back], then: add('albumB') },
  { name: 'a second Back', first: [...MUSIC, next, next, back], then: back, player: false },
  { name: 'Back into the other queue', first: ENDED, then: back },
  { name: 'Next after a Back into the other queue', first: [...ENDED, back], then: next },

  { name: 'Remove from what plays next', first: MUSIC, then: remove('s1') },
  { name: 'Remove from the album', first: MUSIC, then: remove('a2') },
  { name: 'Remove from each list at once', first: MUSIC_LONG, then: remove('s1', 'a3', 'b2') },
  { name: 'Remove what is left of a thing', first: MUSIC_LONG, then: remove('b1', 'b2', 'b3') },
  {
    name: 'Remove an entry that is gone and one that is not',
    first: MUSIC,
    then: (id) => ({
      type: 'remove',
      itemIds: ['aaaaaaaa-0000-4000-8000-000000000009', id('s2')],
    }),
  },
  { name: 'a move within the album', first: MUSIC, then: move('a3', 'a2') },
  { name: 'a move out of the album', first: MUSIC, then: move('a3', 's1') },
  { name: 'a move into the album', first: MUSIC, then: move('s2', 'a3') },
  { name: 'a move to the end', first: MUSIC, then: move('s1', null) },
  {
    name: 'a move from the album lined up to the front',
    first: MUSIC_LONG,
    then: move('b3', 's1'),
  },
  {
    name: 'a move before an entry that is gone',
    first: MUSIC,
    then: (id) => ({
      type: 'move',
      itemId: id('s1'),
      before: 'aaaaaaaa-0000-4000-8000-000000000009',
    }),
  },
  { name: 'Clear', first: MUSIC_LONG, then: clear('music') },
  {
    name: 'Clear a podcast queue',
    first: [...SPOKEN, add('e3', 'now', { on: 'podcastE' })],
    then: clear('spoken'),
  },
  {
    name: 'Clear the other queue, its paused episode waiting behind one put next',
    first: [...BOTH, add('f1', 'next')],
    then: clear('spoken'),
  },

  { name: 'Play next on an episode over music', first: BOTH, then: add('f1', 'next') },
  {
    name: 'a second episode put next over music',
    first: [...BOTH, add('f1', 'next')],
    then: add('f2', 'next'),
  },
  { name: 'Next into the episode put next', first: [...BOTH, add('f1', 'next')], then: next },
  {
    name: 'Next from the episode put next to the one that was paused',
    first: [...BOTH, add('f1', 'next'), next],
    then: next,
  },
  { name: 'Play next on a book over music', first: BOTH, then: add('book', 'next') },
  {
    name: 'Next into the book put next over music',
    first: [...BOTH, add('book', 'next')],
    then: next,
  },
  {
    name: 'Next with music at its end calls the book over',
    first: [...BOTH, add('book', 'end'), jump('a3')],
    then: next,
  },
  { name: 'Play last on an episode over music', first: BOTH, then: add('f1', 'end') },
  { name: 'Play last on a book over music', first: BOTH, then: add('book', 'end') },
  {
    name: 'Next with music at its end calls the episode over',
    first: [...BOTH, add('f1', 'end'), jump('a3')],
    then: next,
  },
  {
    name: 'Next with music at its end calls the episode over, ahead of autoplay’s pick',
    first: [add('e1'), add('s1'), add('f1', 'end')],
    then: next,
    picks: ['s3'],
  },
  {
    name: 'Next from the episode called over to the one that was paused',
    first: [...BOTH, add('f1', 'end'), jump('a3'), next],
    then: next,
  },
  {
    name: 'Play last on a song once the episode waits to be called over',
    first: [...BOTH, add('f1', 'end')],
    then: add('s1', 'end'),
  },
  { name: 'a jump into the other queue', first: BOTH, then: jump('e2') },
  { name: 'a jump to the other queue’s paused episode', first: BOTH, then: jump('e1') },
  { name: 'the switch to the other queue', first: BOTH, then: switchTo('spoken') },
  {
    name: 'the switch to a queue with an episode put next in it',
    first: [...BOTH, add('f1', 'next')],
    then: switchTo('spoken'),
  },
  {
    name: 'Remove the episode put next over music',
    first: [...BOTH, add('f1', 'next')],
    then: remove('f1'),
  },
  { name: 'Play on an episode over music', first: BOTH, then: add('f1') },
  { name: 'Play on an album over a podcast', first: [add('s1'), ...SPOKEN], then: add('albumA') },

  { name: 'repeat turned on as the album begins', first: MUSIC, then: repeat('queue') },
  {
    name: 'Next while the queue repeats',
    first: [...MUSIC, repeat('queue'), jump('a2')],
    then: next,
  },
  {
    name: 'Next from what was put next while the queue repeats',
    first: [...MUSIC, repeat('queue'), next],
    then: next,
  },
  {
    name: 'the round’s own end while the queue repeats',
    first: [add('albumA'), repeat('queue'), next, next],
    then: next,
  },
  {
    name: 'a jump while the queue repeats brings what it passes round again',
    first: [add('albumA'), repeat('queue')],
    then: jump('a3'),
  },
  {
    name: 'nothing is called over while the queue repeats',
    first: [add('e1'), add('albumA'), add('f1', 'end'), repeat('queue'), jump('a3')],
    then: next,
  },
  {
    name: 'repeat turned off',
    first: [...MUSIC, repeat('queue'), jump('a2')],
    then: repeat('off'),
  },
  {
    name: 'repeat turned on with songs played brings those back',
    first: [...MUSIC, jump('a3')],
    then: repeat('queue'),
    player: false,
  },
  { name: 'repeat of one song moves nothing', first: MUSIC, then: repeat('one') },

  {
    name: 'shuffle in the order the player picked',
    first: [add('albumA'), add('s1', 'next')],
    then: (id) => ({ type: 'shuffle', on: true, order: [id('a3'), id('a2'), id('s1')] }),
  },
  {
    name: 'shuffle in an order that leaves some out',
    first: MUSIC_LONG,
    then: (id) => ({ type: 'shuffle', on: true, order: [id('a3')] }),
    player: false,
  },
  {
    name: 'shuffle in the server’s order',
    first: MUSIC_LONG,
    then: { type: 'shuffle', on: true },
    player: false,
  },
  {
    name: 'shuffle off, as it was before',
    first: [...MUSIC_LONG, (id) => ({ type: 'shuffle', on: true, order: [id('a3'), id('a2')] })],
    then: { type: 'shuffle', on: false },
    player: false,
  },

  ...STYLES.map((to): CaseOf => ({
    name: `the style changed to ${to}`,
    first: MUSIC_LONG,
    then: style(to),
    player: false,
    styles: STYLES.filter((from) => from !== to),
  })),

  ...(
    [
      ['Play last on a song', add('s3', 'end')],
      ['Play last on an album', add('', 'end', { on: 'mix' })],
      ['Play next on a song', add('s3', 'next')],
      ['Next', next],
      ['a jump', jump('a2')],
      ['Remove', remove('s1', 'a2')],
      ['a move to the end', move('s1', null)],
      ['Clear', clear('music')],
    ] as const
  ).map(([what, then]): CaseOf => ({
    name: `${what}, each list showing two`,
    first: MUSIC_LONG,
    then,
    most: 2,
  })),
  {
    name: 'Play on an album over four songs, each list showing two',
    first: [add('s1 s2 s3 s4')],
    then: add('albumB'),
    most: 2,
    styles: ['spotify', 'auralis'],
  },
  ...STYLES.map((on): CaseOf => ({
    name: 'Play on an album, each list showing two',
    first: MUSIC_LONG,
    then: add('albumA'),
    most: 2,
    styles: [on],
    // Of one list, only the server knows how much past the entries shown gives way.
    player: on !== 'youtube',
  })),
  {
    name: 'Next into an album lined up in a cut list',
    first: [...MUSIC_LONG, jump('s2')],
    then: next,
    most: 2,
  },
];

/** Runs one case in one style. */
function run(
  { name, first, then, player = true, most = QUEUE_SHOWN, picks = [] }: CaseOf,
  on: QueueStyle,
): { start: CaseStart; one: Omit<Case, 'start'> } {
  let s: SessionValue = {
    active: 'music',
    switchAfterCurrent: null,
    queueStyle: on,
    autoplayOn: { music: true, spoken: true },
    queues: { music: emptyQueue(), spoken: emptyQueue() },
    history: [],
    shuffle: false,
    repeat: 'off',
    musicFrom: 0,
    autoplay: { music: null, spoken: null },
    radio: null,
    autoplayAt: null,
    spokenRadio: null,
  };
  const deps = depsOf();
  const idOf = (what: string) => {
    const all = [s.queues.music, s.queues.spoken].flatMap((q) => [q.current, ...queued(q)]);
    const found = all.find(
      (item) => item?.ref.id === what || `${item?.ref.id} ${item?.chapter}` === what,
    );
    if (!found) throw new Error(`${name}: ${what} is not queued`);
    return found.itemId;
  };
  let told = 0;
  const tell = (step: Step) => {
    const change = typeof step === 'function' ? step(idOf) : step;
    if ('style' in change) {
      s = setQueueStyle(s, change.style);
      return { change, result: { outcome: 'applied' as const } };
    }
    const id = `cccccccc-0000-4000-8000-${String(++told).padStart(12, '0')}`;
    const command = { ...change, id, at: NOW + told } as QueueCommand;
    const { session, outcome, reason, entries } = applyCommand(s, command, deps);
    // Each answer is of the session as it was saved.
    const { music, spoken } = session.queues;
    const saved = { music: keptQueue('', 'music', music), spoken: keptQueue('', 'spoken', spoken) };
    s = { ...session, queues: saved };
    const result = {
      outcome,
      ...(reason === undefined ? {} : { reason }),
      ...(entries === undefined ? {} : { entries }),
    };
    return { change: { command }, result };
  };
  for (const step of first) tell(step);
  if (picks.length > 0) {
    const { music } = s.queues;
    const { ref } = [music.current, ...queued(music)].at(-1)!;
    s.autoplay.music = {
      after: { ref },
      picks: picks.map((id) => ({ itemId: deps.newId(), ref: song(id) })),
    };
  }
  const queues = queuesOf(s, most);
  const start: CaseStart = {
    ...sessionOf(s, deps),
    queues,
    picks: s.autoplay.music?.picks ?? [],
    played: s.history.map(({ seq, queue, ref, chapter, skipped }) => ({
      seq,
      queue,
      ref,
      ...(chapter === undefined ? {} : { chapter }),
      ...(skipped === undefined ? {} : { skipped }),
    })),
  };
  const { change, result } = tell(then);
  const now = queuesOf(s, most);
  const changed = (['music', 'spoken'] as const).filter(
    (type) => !isDeepStrictEqual(now[type], queues[type]),
  );
  const after = {
    ...sessionOf(s, deps),
    queues: Object.fromEntries(changed.map((type) => [type, now[type]])),
  };
  return { start, one: { name: `${on}: ${name}`, player, ...change, result, after } };
}

/** What the engine is given: the things above, ids counted up, and the same chance every time. */
function depsOf(): CommandDeps {
  let ids = 0;
  let chance = 0.61;
  return {
    expand: (ref) => {
      const thing = thingOf(ref);
      return thing === undefined ? null : expansionOf(thing);
    },
    autoplay: storedAutoplay,
    newId: () => `eeeeeeee-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    random: () => (chance = (chance * 997) % 1),
    now: () => NOW + CHAPTER_MS,
    shuffled: (from) => from.kind === 'album' && from.ref.id === 'albumK',
    place: () => null,
    episodeOf: () => null,
    hasSpokenRadio: false,
    listen: () => null,
    list: (list, tapped) => {
      const whole = expansionOf(THINGS[list]!)!;
      if (tapped === undefined) return { expansion: whole };
      const found = tappedIn(
        whole.entries,
        tapped,
        ({ ref }) => ref,
        () => ({ ref: tapped.ref }),
      );
      if (found === null) return null;
      // A list of episodes leaves those before the one tapped; a music list counts from it.
      return { expansion: { ...whole, entries: [...found.things] }, start: found.index };
    },
    at: ({ id }, ms) => ({ index: id === 'book' ? Math.floor(ms / CHAPTER_MS) : 0, ms }),
  };
}

const titleOf = (from: GroupFrom | Going): string | null =>
  (from.kind === 'list' ? THINGS[from.list] : thingOf(from.ref))?.title ?? null;

/** The queues as an answer shows them, without the titles of entries, positions and revisions. */
function queuesOf(s: SessionValue, most: number): Record<QueueType, CaseQueue> {
  const queue = (type: QueueType) => {
    const { current, user, context, line, going, groups, more, cleared } = shownQueue(
      s,
      type,
      0,
      titleOf,
      most,
    );
    const kept = { current, user, context, line, going, groups, more };
    return cleared ? { ...kept, cleared } : kept;
  };
  return { music: queue('music'), spoken: queue('spoken') };
}

const sessionOf = (s: SessionValue, deps: CommandDeps): CaseSession => ({
  style: s.queueStyle,
  active: s.active,
  switchAfterCurrent: s.switchAfterCurrent,
  switchAtEnd: switchAtEnd(s),
  shuffle: isShuffled(s),
  repeat: s.repeat,
  upcoming: upcoming(s, deps).flatMap(({ item, autoplay }) => (autoplay ? [] : [item.itemId])),
});

/** What the file holds. */
export interface RecordedCases {
  /** Everything the cases play, as a player knows it. */
  things: CaseThing[];
  /** The sessions the cases begin from, each by the name of the first case that does. */
  starts: Record<string, CaseStart>;
  cases: Case[];
}

/** Every case, in every style it is about. */
export function recordedCases(): RecordedCases {
  const starts: Record<string, CaseStart> = {};
  const cases = CASES.flatMap((which) =>
    (which.styles ?? STYLES).map((on): Case => {
      const { start, one } = run(which, on);
      const same = Object.keys(starts).find((name) => isDeepStrictEqual(starts[name], start));
      starts[same ?? one.name] = start;
      const { name, player, ...rest } = one;
      return { name, player, start: same ?? name, ...rest };
    }),
  );
  return { things: Object.values(THINGS), starts, cases };
}

/** The file as it is written: a line for each thing, start and case, so that a change shows by its case. */
export function casesFile(): string {
  const { things, starts, cases } = recordedCases();
  const lines = (all: readonly unknown[]) =>
    all.map((one) => `    ${JSON.stringify(one)}`).join(',\n');
  const named = Object.entries(starts)
    .map(([name, start]) => `    ${JSON.stringify(name)}: ${JSON.stringify(start)}`)
    .join(',\n');
  return `{\n  "things": [\n${lines(things)}\n  ],\n  "starts": {\n${named}\n  },\n  "cases": [\n${lines(cases)}\n  ]\n}\n`;
}
