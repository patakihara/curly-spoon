/**
 * The top of Home (`GET /api/feed/home`), from what the person played: a few things to go back to at once,
 * and what they once played and left. Each is an album, a book or a podcast, never a song or an episode.
 */
import { Availability, CardFields, StandingFields } from './card.js';
import { MediaRef } from './play.js';
import { z } from './zod.js';

/** The most cards `quick` holds: two of each kind. */
export const HOME_QUICK_MAX = 6;
/** The most cards `forgotten` holds. */
export const HOME_FORGOTTEN_MAX = 15;

/** What the card is of. */
export const HomeCardKind = z.enum(['album', 'book', 'podcast']).openapi('HomeCardKind');
export type HomeCardKind = z.infer<typeof HomeCardKind>;

/** An album, a book or a podcast to go back to; never a song or an episode. */
export const HomeCard = z
  .object({
    /** Null for an album the library lacks, which cannot be opened. */
    ref: MediaRef.nullable(),
    kind: HomeCardKind,
    ...CardFields,
    ...StandingFields,
    /**
     * An album the library lacks is `external`, and not `requestable`, as nothing here says what to ask for: a
     * search finds that.
     */
    availability: Availability,
    /** The `creators` in one line; null when nobody is named. */
    sub: z.string().nullable(),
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
