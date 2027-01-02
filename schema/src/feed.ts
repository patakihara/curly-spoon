/**
 * Browse's shelves (`GET /api/feed`): Up next, then your second most recent book and show, each
 * a card for a book or episode to play next. Only what you own is served, and music never is.
 */
import { CardFields, StandingFields } from './card.js';
import { MediaRef } from './play.js';
import { z } from './zod.js';

/** The most cards Browse's Up next shelf holds. */
export const UP_NEXT_MAX = 10;

/**
 * `up-next`: what plays next of all you are in the middle of. `second-recent`: the same of the book and the
 * show you played second most recently, as far as Up next lacks them.
 */
export const FeedShelfId = z.enum(['up-next', 'second-recent']).openapi('FeedShelfId');
export type FeedShelfId = z.infer<typeof FeedShelfId>;

/** What the card plays. */
export const FeedCardKind = z.enum(['book', 'episode']).openapi('FeedCardKind');
export type FeedCardKind = z.infer<typeof FeedCardKind>;

/** A book or an episode to play next. */
export const FeedCard = z
  .object({
    ref: MediaRef,
    kind: FeedCardKind,
    ...CardFields,
    ...StandingFields,
    /** A book's `creators`, in one line, or an episode's show; null when nobody is named. */
    sub: z.string().nullable(),
  })
  .openapi('FeedCard');
export type FeedCard = z.infer<typeof FeedCard>;

/** How many of the next episodes `Following` names at most. */
export const FOLLOWING_MAX = 5;

/** What plays by itself after an episode or a book. */
export const Following = z
  .object({
    /** The soonest first, at most 5; empty when nothing follows. */
    items: z.array(FeedCard).max(FOLLOWING_MAX),
  })
  .openapi('Following');
export type Following = z.infer<typeof Following>;

/** For how many days after it came out `NewEpisodes` names an episode, and how many it names at most. */
export const NEWS_DAYS = 7;
export const NEWS_MAX = 50;

/** An episode that came out, and when. */
export const NewEpisode = z
  .object({
    ref: MediaRef,
    kind: FeedCardKind,
    ...CardFields,
    ...StandingFields,
    /** Its podcast; null when that has no name. */
    sub: z.string().nullable(),
    /** Milliseconds since the epoch. */
    publishedAt: z.number().int(),
  })
  .openapi('NewEpisode');
export type NewEpisode = z.infer<typeof NewEpisode>;

/** What came out of the podcasts a person follows. */
export const NewEpisodes = z
  .object({
    /** The newest first, at most 50. */
    items: z.array(NewEpisode).max(NEWS_MAX),
  })
  .openapi('NewEpisodes');
export type NewEpisodes = z.infer<typeof NewEpisodes>;

/** A row of cards. */
export const FeedShelf = z
  .object({
    id: FeedShelfId,
    /** In order, 1 to 10. `second-recent` holds at most one book and one episode. */
    items: z.array(FeedCard).min(1).max(UP_NEXT_MAX),
  })
  .openapi('FeedShelf');
export type FeedShelf = z.infer<typeof FeedShelf>;

/** What to go on with. */
export const Feed = z
  .object({
    /** `up-next`, then `second-recent`; an empty one is left out. */
    shelves: z.array(FeedShelf),
  })
  .superRefine((value, ctx) => {
    const ids = value.shelves.map((s) => s.id);
    const order = FeedShelfId.options.filter((id) => ids.includes(id));
    if (ids.length !== order.length || ids.some((id, i) => id !== order[i])) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['shelves'], message: 'out of order' });
    }
    value.shelves.forEach((shelf, i) => {
      const kinds = shelf.items.map((card) => card.kind);
      if (shelf.id === 'second-recent' && new Set(kinds).size !== kinds.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['shelves', i, 'items'],
          message: 'more than one of a kind',
        });
      }
    });
  })
  .openapi('Feed');
export type Feed = z.infer<typeof Feed>;
