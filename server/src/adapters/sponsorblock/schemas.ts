/** What SponsorBlock answers, only the fields Auralis reads. */
import { z } from 'zod';

const segmentSchema = z.object({
  category: z.string(),
  actionType: z.string(),
  /** Where it starts and ends, in seconds. */
  segment: z.tuple([z.number(), z.number()]),
  /** How long the video was when this was sent in, in seconds; 0 when nobody said. */
  videoDuration: z.number(),
});
export type SponsorSegment = z.infer<typeof segmentSchema>;

export const segmentsSchema = z.array(
  z.object({ videoID: z.string(), segments: z.array(segmentSchema) }),
);
