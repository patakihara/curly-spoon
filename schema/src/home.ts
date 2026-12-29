/**
 * The top of Home (`GET /api/feed/home`), from what the person played: a few things to go back to at once,
 * and what they once played and left. Each is an album, a book or a podcast, never a song or an episode.
 */
import { Fraction } from './library.js';
import { ArtUrl, MediaRef } from './play.js';
import { z } from './zod.js';

/** The most cards `quick` holds: two of each kind. */
export const HOME_QUICK_MAX = 6;
/** The most cards `forgotten` holds. */
export const HOME_FORGOTTEN_MAX = 15;

/** What the card is of. */
export const HomeCardKind = z.enum(['album', 'book', 'show']).openapi('HomeCardKind');
export type HomeCardKind = z.infer<typeof HomeCardKind>;

/** An album, a book or a podcast to go back to; never a song or an episode. */
export const HomeCard = z
  .object({
    /** Null for an album the library lacks, which cannot be opened. */
    ref: MediaRef.nullable(),
    kind: HomeCardKind,
    title: z.string(),
    /** An album's artist, or a book's authors, in one line; null on a podcast, and when nobody is named. */
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    /** How far through a book you are, from 0 to 1; null when not begun, and on anything else. */
    progress: Fraction.nullable(),
  })
  .openapi('HomeCard');
export type HomeCard = z.infer<typeof HomeCard>;

/** What to go back to. Nothing is in both lists. */
export const Home = z
  .object({
    /** Of each kind, the one played last and the one played most in the last month: at most 6. */
    quick: z.array(HomeCard).max(HOME_QUICK_MAX),
    /** What was once played much or begun, and since left: at most 15. */
    forgotten: z.array(HomeCard).max(HOME_FORGOTTEN_MAX),
  })
  .openapi('Home');
export type Home = z.infer<typeof Home>;
