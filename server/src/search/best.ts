/**
 * A search's rows of every kind as one ranking. Each source has put its own rows in order, but says
 * nothing of another's, so what decides between them is how well a row's own words match what was
 * searched, then what is known of it: a channel's subscribers, an artist whose songs the search found,
 * an item the household holds. A second row of the same kind and name comes well after the first. Rows
 * with none of the words come last, and lead only where no row has them, as for a misspelt search,
 * which the sources see through.
 */
import type {
  SearchAlbum,
  SearchArtist,
  SearchBest,
  SearchBook,
  SearchResult,
  SearchPodcast,
  SearchSong,
} from '@auralis/schema';
import { searchTokens } from '../text/fold.js';

/** How many rows the ranking holds at most. */
export const MOST_BEST = 60;
/** How many of the first songs say whose they are. */
const FIRST_SONGS = 5;

export interface Found {
  results: readonly SearchResult[];
  books: readonly SearchBook[];
  albums: readonly SearchAlbum[];
  podcasts: readonly SearchPodcast[];
  songs: readonly SearchSong[];
  artists: readonly SearchArtist[];
}

/**
 * What a match is worth: a title of the same words, made by someone of that name, a title that starts
 * with the words, one that holds them all, or one that does with its maker's name.
 */
const SAME = 100;
const BY = 75;
const STARTS = 70;
const HOLDS = 50;
const WITH_MAKER = 45;
/** Being first in its own source's order, less for each after it. */
const FIRST = 10;
/** Being in the household's library. */
const HELD = 12;
/** An artist every one of the first songs is by. */
const SUNG = 25;
/** A tenfold of subscribers. */
const TENFOLD = 3;
/** What another of the same kind and name loses. */
const AGAIN = 45;

/** The words, without the article a name is often searched for without. */
const wordsOf = (text: string) => {
  const words = searchTokens(text);
  return words.length > 1 && words[0] === 'the' ? words.slice(1) : words;
};

/** How well the words searched match a title, or the title with who made it; 0 when some are in neither. */
function matched(asked: readonly string[], title: string, makers: readonly string[]): number {
  if (asked.length === 0) return 0;
  const words = wordsOf(title);
  const same = (all: readonly string[]) =>
    all.length === asked.length && all.every((word, n) => word === asked[n]);
  if (same(words)) return SAME;
  if (makers.some((maker) => same(wordsOf(maker)))) return BY;
  if (asked.every((word, n) => words[n]?.startsWith(word))) return STARTS;
  const within = (all: readonly string[]) =>
    asked.every((word) => all.some((one) => one.startsWith(word)));
  if (within(words)) return HOLDS;
  return within([...words, ...makers.flatMap(searchTokens)]) ? WITH_MAKER : 0;
}

export function bestOf(q: string, found: Found): SearchBest[] {
  const asked = wordsOf(q);
  const all: { row: SearchBest; score: number }[] = [];
  const seen = new Set<string>();
  const add = <T>(
    rows: readonly T[],
    say: (row: T) => {
      row: SearchBest;
      /** What it is, as far as two rows can be the same thing: an album, whoever found it. */
      kind: string;
      title: string;
      makers: readonly (string | null)[];
      more?: number;
    },
  ) =>
    rows.forEach((one, place) => {
      const { row, kind, title, makers, more = 0 } = say(one);
      const by = makers.filter((maker): maker is string => maker !== null);
      const name = `${kind} ${searchTokens(title).join(' ')}`;
      const again = seen.has(name) ? AGAIN : 0;
      seen.add(name);
      const score = matched(asked, title, by) + FIRST / (place + 1) + more - again;
      all.push({ row, score });
    });

  const sung = found.songs.slice(0, FIRST_SONGS);
  const singing = (name: string) => {
    const key = searchTokens(name).join(' ');
    const by = sung.filter(({ artists }) => artists.some((a) => searchTokens(a).join(' ') === key));
    return sung.length === 0 ? 0 : (SUNG * by.length) / sung.length;
  };

  add(found.results, (result) => ({
    row: { kind: 'result', result },
    kind: result.kind,
    title: result.title,
    makers: [...result.creators, result.parent?.title ?? null],
    more: HELD + (result.kind === 'artist' ? singing(result.title) : 0),
  }));
  add(found.artists, (artist) => ({
    row: { kind: 'artist', artist },
    kind: 'artist',
    title: artist.name,
    makers: [],
    more: singing(artist.name),
  }));
  add(found.podcasts, (podcast) => ({
    row: { kind: 'podcast', podcast },
    kind: 'podcast',
    title: podcast.title,
    makers: [podcast.host],
    more: TENFOLD * Math.log10(Math.max(podcast.subscribers ?? 1, 1)),
  }));
  add(found.albums, (album) => ({
    row: { kind: 'album', album },
    kind: 'album',
    title: album.title,
    makers: [album.artist],
  }));
  add(found.songs, (song) => ({
    row: { kind: 'song', song },
    kind: 'track',
    title: song.title,
    makers: song.artists,
  }));
  add(found.books, (book) => ({
    row: { kind: 'book', book },
    kind: 'book',
    title: book.title,
    makers: [book.author],
  }));

  // The sort keeps the order above between equals.
  return all
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_BEST)
    .map(({ row }) => row);
}
