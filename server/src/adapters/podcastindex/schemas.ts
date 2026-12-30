/**
 * Zod schemas for PodcastIndex's search (`GET /api/1.0/search/byterm`), cut to what Search reads. A row
 * that does not parse is left out; the rest still count.
 */
import { z } from 'zod';

const rowSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  url: z.string(),
  author: z.string().nullish(),
  /** The cover it judges best, on whatever host the feed names. */
  artwork: z.string().nullish().catch(null),
  itunesId: z.number().int().nullish(),
  episodeCount: z.number().int().nonnegative().nullish(),
  /** 1 once PodcastIndex has given up on reading the feed. */
  dead: z.number().int().nullish(),
});
/** One podcast as PodcastIndex lists it. */
export type PodcastIndexRow = z.infer<typeof rowSchema>;

export const searchAnswerSchema = z.object({ feeds: z.array(z.unknown()) }).transform(({ feeds }) =>
  feeds.flatMap((row) => {
    const parsed = rowSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  }),
);
