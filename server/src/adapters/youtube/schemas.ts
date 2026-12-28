/**
 * What YouTube's web client is answered about channels, cut to what a channel's feed and its row in
 * Search need. The pages nest their rows many levels deep in wrappers that change often, so each
 * reader collects the one kind of object it wants wherever it sits, and zod reads each of those.
 */
import { z } from 'zod';

/** A channel's id: `UC` and 22 more characters. */
export const CHANNEL_ID = /^UC[\w-]{22}$/;

/** YouTube's hosts for channel pictures and video thumbnails, the only ones a picture is fetched from. */
export const isYoutubeArtHost = (host: string): boolean =>
  /^(?:yt3\.ggpht\.com|yt3\.googleusercontent\.com|i\d?\.ytimg\.com)$/.test(host);

export interface YtChannel {
  id: string;
  title: string;
  /** `@name`, when the row names one. */
  handle: string | null;
  description: string | null;
  /** The channel's picture, https, on one of YouTube's picture hosts. */
  art: string | null;
  /** About how many subscribe to it, when a search row says so. */
  subscribers?: number;
}

export interface YtUpload {
  id: string;
  title: string;
  /** Seconds. */
  duration: number;
}

export interface YtVideo {
  id: string;
  title: string;
  description: string;
  /** Milliseconds since the epoch. */
  publishedAt: number;
  /** Live now, a stream that ended, or not out yet: none of them is an ordinary video. */
  live: boolean;
  art: string | null;
}

/** How far a person is in a video. */
export interface YtPlace {
  /** Seconds from the video's start; 0 once finished. */
  position: number;
  finished: boolean;
}

/** A place as the watch history names it. */
export interface YtHistoryPlace extends YtPlace {
  /** The percent watched, where the row names no second and `position` is only worked out from it. */
  share?: number;
}

/** Every value under `key`, anywhere in `value`, in page order. */
export function collect(value: unknown, key: string, found: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    for (const one of value) collect(one, key, found);
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, inner] of Object.entries(value)) {
      if (name === key) found.push(inner);
      else collect(inner, key, found);
    }
  }
  return found;
}

/** The values of `found` that `schema` reads, in order. */
export function read<T extends z.ZodTypeAny>(found: readonly unknown[], schema: T): z.output<T>[] {
  return found.flatMap((one) => {
    const parsed = schema.safeParse(one);
    return parsed.success ? [parsed.data as z.output<T>] : [];
  });
}

/** `20:04` or `3:10:32` in seconds; null for `LIVE`, `Upcoming` and anything else. */
export function clockSeconds(text: string): number | null {
  if (!/^\d+(?::\d{2}){1,2}$/.test(text)) return null;
  return text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

const text = z
  .union([
    z.object({ simpleText: z.string() }).transform((v) => v.simpleText),
    z
      .object({ runs: z.array(z.object({ text: z.string() })) })
      .transform((v) => v.runs.map((run) => run.text).join('')),
  ])
  .transform((v) => v.trim());

const pictures = z
  .object({ thumbnails: z.array(z.object({ url: z.string(), width: z.number().optional() })) })
  .transform(({ thumbnails }): string | null => {
    const [largest] = [...thumbnails].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    if (largest === undefined) return null;
    const url = largest.url.startsWith('//') ? `https:${largest.url}` : largest.url;
    if (!URL.canParse(url)) return null;
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && isYoutubeArtHost(hostname) ? url : null;
  });

const HANDLE = /^@[^\s/]+$/;

/** `386K subscribers` as about how many; undefined for anything else. */
export function subscriberCount(text: string | undefined): number | undefined {
  const [, digits, unit] = /^([\d.,]+)([KMB]?) subscribers?$/i.exec(text ?? '') ?? [];
  if (digits === undefined) return undefined;
  const size = { '': 1, K: 1e3, M: 1e6, B: 1e9 }[(unit ?? '').toUpperCase()] ?? 1;
  const count = Math.round(Number(digits.replaceAll(',', '')) * size);
  return Number.isFinite(count) ? count : undefined;
}

/**
 * A channel in a search. Its handle sits under `subscriberCountText`, and how many subscribe under
 * `videoCountText`, as YouTube sends them.
 */
export const channelRowSchema = z
  .object({
    channelId: z.string().regex(CHANNEL_ID),
    title: text,
    subscriberCountText: text.optional().catch(undefined),
    videoCountText: text.optional().catch(undefined),
    descriptionSnippet: text.optional().catch(undefined),
    thumbnail: pictures.optional().catch(undefined),
  })
  .transform((row): YtChannel => {
    const subscribers = subscriberCount(row.videoCountText);
    return {
      id: row.channelId,
      title: row.title,
      handle:
        row.subscriberCountText !== undefined && HANDLE.test(row.subscriberCountText)
          ? row.subscriberCountText
          : null,
      description: row.descriptionSnippet ?? null,
      art: row.thumbnail ?? null,
      ...(subscribers === undefined ? {} : { subscribers }),
    };
  })
  .refine((channel) => channel.title !== '');

/** A channel's own page. */
export const channelPageSchema = z
  .object({
    externalId: z.string().regex(CHANNEL_ID),
    title: z.string().trim().min(1),
    description: z.string().optional(),
    vanityChannelUrl: z.string().optional(),
    avatar: pictures.optional().catch(undefined),
  })
  .transform((page): YtChannel => {
    const handle = page.vanityChannelUrl?.split('/').at(-1);
    return {
      id: page.externalId,
      title: page.title,
      handle: handle !== undefined && HANDLE.test(handle) ? handle : null,
      description: page.description?.trim() || null,
      art: page.avatar ?? null,
    };
  });

/**
 * A row of a channel's uploads. Only an ordinary video names its length; a stream or a premiere has a word
 * there and is left out until it does.
 */
export const uploadRowSchema = z
  .object({
    contentId: z.string().regex(/^[\w-]{11}$/),
    contentType: z.literal('LOCKUP_CONTENT_TYPE_VIDEO'),
    contentImage: z.unknown(),
    metadata: z.object({
      lockupMetadataViewModel: z.object({ title: z.object({ content: z.string() }) }),
    }),
  })
  .transform((row, ctx): YtUpload => {
    const badges = read(
      collect(row.contentImage, 'thumbnailBadgeViewModel'),
      z.object({ text: z.string() }),
    );
    const duration = badges.map((badge) => clockSeconds(badge.text)).find((v) => v !== null);
    const title = row.metadata.lockupMetadataViewModel.title.content.trim();
    if (duration === undefined || duration === null || duration === 0 || title === '') {
      ctx.addIssue({ code: 'custom', message: 'not an ordinary video' });
      return z.NEVER;
    }
    return { id: row.contentId, title, duration };
  });

/** What the web player says of a video, whether or not it would play it for this client. */
export const videoSchema = z
  .object({
    playabilityStatus: z.object({ status: z.string() }),
    videoDetails: z.object({
      videoId: z.string(),
      title: z.string(),
      shortDescription: z.string().optional(),
      isLiveContent: z.boolean().optional(),
      isUpcoming: z.boolean().optional(),
    }),
    microformat: z.object({
      playerMicroformatRenderer: z.object({
        publishDate: z.string().datetime({ offset: true }),
        thumbnail: pictures.optional().catch(undefined),
      }),
    }),
  })
  .transform(({ videoDetails: video, microformat }): YtVideo => ({
    id: video.videoId,
    title: video.title,
    description: video.shortDescription ?? '',
    publishedAt: Date.parse(microformat.playerMicroformatRenderer.publishDate),
    live: video.isLiveContent === true || video.isUpcoming === true,
    art: microformat.playerMicroformatRenderer.thumbnail ?? null,
  }));

/** Whether an answer was made to somebody signed in, among the parameters it lists of itself. */
export const signedInSchema = z
  .array(z.object({ key: z.string().optional(), value: z.string().optional() }).passthrough())
  .transform((params, ctx): boolean => {
    const said = params.find(({ key }) => key === 'logged_in')?.value;
    if (said !== '0' && said !== '1') {
      ctx.addIssue({ code: 'custom', message: 'says nothing of who asked' });
      return z.NEVER;
    }
    return said === '1';
  });

/**
 * A row of a person's watch history. It names the second they are at, and the share watched, whole
 * percents, which is all there is of a finished one and of some begun a little. YouTube shows no share
 * below 10, so a 10 with no second says no more than that. One with neither says no place and is left out.
 */
export const historyRowSchema = z
  .object({
    contentId: z.string().regex(/^[\w-]{11}$/),
    contentType: z.literal('LOCKUP_CONTENT_TYPE_VIDEO'),
    contentImage: z.unknown(),
  })
  .passthrough()
  .transform((row, ctx): { id: string; place: YtHistoryPlace } => {
    const id = row.contentId;
    const [start] = read(
      collect(row, 'watchEndpoint'),
      z.object({ videoId: z.literal(id), startTimeSeconds: z.number().nonnegative() }),
    );
    if (start !== undefined) {
      return { id, place: { position: start.startTimeSeconds, finished: false } };
    }
    const [percent] = read(collect(row.contentImage, 'startPercent'), z.number().min(0).max(100));
    const badges = read(
      collect(row.contentImage, 'thumbnailBadgeViewModel'),
      z.object({ text: z.string() }),
    );
    const length = badges.map((badge) => clockSeconds(badge.text)).find((v) => v !== null);
    if (percent === 100) return { id, place: { position: 0, finished: true } };
    if (percent === undefined || length === undefined || length === null) {
      ctx.addIssue({ code: 'custom', message: 'no place' });
      return z.NEVER;
    }
    return { id, place: { position: (length * percent) / 100, finished: false, share: percent } };
  });

/** What a signed-in watch page's player needs to say a place. */
export const watchPlayerSchema = z.object({
  videoDetails: z.object({ lengthSeconds: z.coerce.number().positive() }),
  playbackTracking: z.object({
    videostatsPlaybackUrl: z.object({ baseUrl: z.string().url() }),
    videostatsWatchtimeUrl: z.object({ baseUrl: z.string().url() }),
  }),
});
export type WatchPlayer = z.infer<typeof watchPlayerSchema>;
