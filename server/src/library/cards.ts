/**
 * A thing as every row of it shows it (`CardFields` in the schema), whatever answer the row is in: what the
 * library holds, from its index alone; an episode that plays from its podcast's feed; a song that streams; and what
 * can be asked for. What it is part of, its album or its podcast, is read once with it, for its picture, its
 * `parent` and whether it is from YouTube.
 */
import type {
  Availability,
  CardKind,
  LibraryEntry,
  LibraryEntryKind,
  MediaRef,
  Parent,
  PlaybackMeta,
  RequestStatus,
} from '@auralis/schema';
import type { Creator, IndexKind } from '../libraryIndex/rows.js';
import type { Db } from '../store/connection.js';
import { type StoredRow, indexedRow } from '../libraryIndex/store.js';
import type { Standing } from '../upstream/reach.js';
import type { WholeAlbum } from './discSets.js';
import { artOf, artUrl, PAGE_KINDS } from './art.js';
import { channelOfFeed } from '../libraryIndex/channelFeed.js';
import type { FeedEpisode } from '../store/feedEpisodes.js';
import type { RequestState } from '../store/requestMachine.js';
import type { StoredRequest } from '../store/requests.js';
import { type StreamedTrack, streamedTrack } from '../store/streamedTracks.js';
import { keptTrack } from './keptSongs.js';
import { songStanding, standingIn } from './standing.js';

/** What all rows of a thing say of it. */
export interface Card {
  kind: CardKind;
  title: string;
  creators: string[];
  art: string | null;
  parent: Parent | null;
  availability: Availability;
  youtube?: true;
}

/** Who a row names, by what it is of. */
const CREATOR_ROLE: Record<IndexKind, Creator['role']> = {
  book: 'author',
  podcast: 'host',
  episode: 'host',
  album: 'album-artist',
  track: 'artist',
};

/** Names in one line; null for none. */
export const line = (names: readonly string[] | null | undefined): string | null =>
  names != null && names.length > 0 ? names.join(', ') : null;

/** A card as a plan of the thing names it, `sub` being the line under its title. */
export const metaOf = (
  {
    kind,
    title,
    sub,
    art,
    parent,
    youtube,
  }: Omit<Card, 'creators' | 'availability'> & {
    sub: string | null;
  },
  variant: PlaybackMeta['variant'],
): PlaybackMeta => ({
  kind,
  title,
  sub,
  art,
  parent,
  variant,
  ...(youtube === undefined ? {} : { youtube }),
});

type Indexed = Pick<StoredRow, 'source' | 'id' | 'kind' | 'title' | 'creators' | 'hasArt'>;
type Holder = Pick<StoredRow, 'source' | 'id' | 'title' | 'hasArt'>;

/** An album or a podcast, as what is in it names it, and its picture. */
const holding = ({ source, id, title, hasArt }: Holder) => ({
  parent: { ref: { source, id }, title },
  art: hasArt ? artUrl({ source, id }) : null,
});

/** The card of an item of the index, `of` being the album or the podcast it is in. */
export function indexCard<Row extends Indexed>(
  row: Row,
  of: Holder | null,
  isChannel: boolean,
): Card & { ref: MediaRef; kind: Row['kind'] } {
  const { source, id, kind, title } = row;
  const ref: MediaRef = { source, id };
  const names = row.creators.filter(({ role }) => role === CREATOR_ROLE[kind]);
  return {
    ref,
    kind,
    title,
    creators: [...new Set(names.map(({ name }) => name))],
    ...(of === null
      ? { parent: null, art: row.hasArt && PAGE_KINDS.includes(kind) ? artUrl(ref) : null }
      : holding(of)),
    availability: { kind: 'owned' },
    ...(isChannel ? { youtube: true } : {}),
  };
}

/** The same, of a row and the row of what it is in. */
export const rowCard = (row: StoredRow, of: StoredRow | null = null) =>
  indexCard(row, of, channelOfFeed((of ?? row).ids['feed_url'] ?? '') !== null);

/** The album or the podcast an item of the index is in; null for one in neither. */
export const holderOf = (db: Db, row: StoredRow): StoredRow | null =>
  row.parentId === null ? null : (indexedRow(db, row.source, row.parentId) ?? null);

/** What the index holds of the album or the podcast `ref`, as `holding` names it; null for nothing. */
export function heldIn(db: Db, ref: MediaRef): ReturnType<typeof holding> | null {
  const row = indexedRow(db, ref.source, ref.id);
  return row === undefined ? null : holding(row);
}

/** A list's entry for an indexed book, podcast or album, `standing` being how the person stands with it. */
export function entry(
  row: StoredRow,
  kind: LibraryEntryKind,
  standing?: Pick<Standing, 'progress' | 'finished'>,
): LibraryEntry {
  const card = rowCard(row);
  return {
    ...card,
    kind,
    sub: line(card.creators),
    progress: standing?.progress ?? null,
    ...(standing === undefined ? {} : { finished: standing.finished }),
  };
}

/** An album's entry, a set of discs as one. */
export const albumEntry = ({ row, title, cover }: WholeAlbum): LibraryEntry => ({
  ...entry(row, 'album'),
  title,
  art: cover === null ? null : artUrl({ source: cover.source, id: cover.id }),
});

/** An episode that plays from its podcast's feed. That podcast has no page, so `sub` alone names it. */
export function feedCard({ id, title, podcastTitle, artUrl: picture }: FeedEpisode) {
  const ref: MediaRef = { source: 'abs', id };
  return {
    ref,
    kind: 'episode' as const,
    title,
    sub: podcastTitle,
    creators: [],
    parent: null,
    art: picture === null ? null : artUrl(ref),
    availability: { kind: 'owned' as const },
  } satisfies Card & { ref: MediaRef; sub: string };
}

/** A song from outside the library, which plays, with the person's `keep` of it under way, if any. */
export function streamedCard(
  { id, title, artists, artUrl: picture }: StreamedTrack,
  keep?: RequestState,
): Card & { ref: MediaRef } {
  const ref: MediaRef = { source: 'ytmusic', id };
  return {
    ref,
    kind: 'track',
    title,
    creators: artists,
    art: picture === null ? null : artUrl(ref),
    parent: null,
    availability: songStanding(keep),
  };
}

/**
 * A song the library holds, or one that streams, which goes by its own name when it was kept too; null for one
 * never named here. `keeps` are the person's under way (`liveKeeps`).
 */
export function songCard(
  db: Db,
  ref: MediaRef,
  keeps: ReadonlyMap<string, RequestState>,
): (Card & { ref: MediaRef; duration: number | null }) | null {
  const kept = ref.source === 'ytmusic' ? keptTrack(db, ref.id) : ref;
  const row = kept === null ? undefined : indexedRow(db, kept.source, kept.id);
  const held = row?.kind === 'track' ? rowCard(row, holderOf(db, row)) : null;
  if (ref.source !== 'ytmusic') return held && { ...held, duration: row!.duration };
  const song = streamedTrack(db, ref.id);
  if (song === undefined) return null;
  const { duration } = song;
  const card = { ...streamedCard(song, keeps.get(ref.id)), duration };
  if (held === null) return card;
  const { art, parent, availability } = held;
  return { ...card, art, parent, availability };
}

/** Something to ask for, or asked for, `status` and `progress` being where the person's request for it stands. */
export const askedCard = (
  kind: CardKind,
  { title, creators, art }: Pick<Card, 'title' | 'creators' | 'art'>,
  { status, progress }: { status: RequestStatus | null; progress: number | null },
): Card => ({
  kind,
  title,
  creators,
  art,
  parent: null,
  availability: standingIn(status, progress),
});

const REQUESTED: Record<StoredRequest['medium'], CardKind> = {
  book: 'book',
  album: 'album',
  song: 'track',
  podcast: 'podcast',
};

/** What was asked for, its picture that of the item it became. */
export function requestCard(db: Db, { medium, target, state, result }: StoredRequest): Card {
  const { title, creator, ids } = target;
  const creators = creator === null ? [] : [creator];
  const art = result === null ? null : artOf(db, result);
  const progress = state.status === 'downloading' ? state.progress : null;
  return {
    ...askedCard(REQUESTED[medium], { title, creators, art }, { status: state.status, progress }),
    ...(ids.youtubeChannelId === undefined ? {} : { youtube: true }),
  };
}

/** What a list names that is nowhere to be opened or asked for: known by its name alone. */
export const NAMED_ONLY = { kind: 'external', requestable: false } as const satisfies Availability;

/** A song's title, first artist and length in seconds, wherever it is from. */
export function songOf(
  db: Db,
  ref: MediaRef,
): { title: string; artist: string; duration: number | null } | null {
  if (ref.source === 'ytmusic') {
    const song = streamedTrack(db, ref.id);
    return song === undefined
      ? null
      : { title: song.title, artist: song.artists[0] ?? '', duration: song.duration };
  }
  const row = indexedRow(db, ref.source, ref.id);
  if (row === undefined || row.kind !== 'track') return null;
  return { title: row.title, artist: row.creators[0]?.name ?? '', duration: row.duration };
}
