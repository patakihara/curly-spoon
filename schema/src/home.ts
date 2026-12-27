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

export const HomeCardKind = z.enum(['album', 'book', 'show']).openapi('HomeCardKind');
export type HomeCardKind = z.infer<typeof HomeCardKind>;

/**
 * One card: an album with its artist, a book with its authors, or a podcast. `ref` is null for an album
 * the library lacks. `progress` is how far through a book the person is.
 */
export const HomeCard = z
  .object({
    ref: MediaRef.nullable(),
    kind: HomeCardKind,
    title: z.string(),
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    progress: Fraction.nullable(),
  })
  .openapi('HomeCard');
export type HomeCard = z.infer<typeof HomeCard>;

/** Both lists. Nothing is in the two. */
export const Home = z
  .object({
    quick: z.array(HomeCard).max(HOME_QUICK_MAX),
    forgotten: z.array(HomeCard).max(HOME_FORGOTTEN_MAX),
  })
  .openapi('Home');
export type Home = z.infer<typeof Home>;
