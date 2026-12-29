/**
 * Requests: getting a book, album, song or podcast onto the household's servers. One status
 * vocabulary covers every medium, so a library card and a Requests row say the same thing. Each
 * medium passes only the statuses its route has (the server's request machine holds the routes).
 */
import { ArtUrl, MediaRef } from './play.js';
import { z } from './zod.js';

/** What is asked for. A song is kept from YouTube Music, with `POST /api/keep`. */
export const RequestMedium = z.enum(['book', 'album', 'song', 'podcast']).openapi('RequestMedium');
export type RequestMedium = z.infer<typeof RequestMedium>;

/**
 * Where a request stands. Each kind of thing passes only the ones it needs.
 *
 * - `requested`: made, and waiting its turn.
 * - `searching`: looking for a release.
 * - `needsChoice`: the person is to choose one of the `candidates`.
 * - `queued`: waiting to download.
 * - `downloading`: `progress` says how far.
 * - `importing`: being put in the library.
 * - `inLibrary`: done; it plays.
 * - `failed`: `reason` says why.
 */
export const RequestStatus = z
  .enum([
    'requested',
    'searching',
    'needsChoice',
    'queued',
    'downloading',
    'importing',
    'inLibrary',
    'failed',
  ])
  .openapi('RequestStatus');
export type RequestStatus = z.infer<typeof RequestStatus>;

/**
 * Why a request failed.
 *
 * - `noRelease`: nothing to download was found.
 * - `searchFailed`: the search itself failed.
 * - `downloadFailed`: the download failed.
 * - `downloadStalled`: the download got no further.
 * - `importFailed`: the files could not be put in the library.
 * - `notIndexed`: the files are in place, and the library does not show the item.
 * - `cancelledUpstream`: somebody removed the download outside Auralis.
 * - `wrongRelease`: the files are not what was asked for.
 * - `privateAddress`: the feed's address leads off the public internet, and was not read.
 * - `noPodcastLibrary`: Audiobookshelf has no library for podcasts.
 * - `feedUnreachable`: the feed's address cannot be read.
 */
export const RequestFailure = z
  .enum([
    'noRelease',
    'searchFailed',
    'downloadFailed',
    'downloadStalled',
    'importFailed',
    'notIndexed',
    'cancelledUpstream',
    'wrongRelease',
    'privateAddress',
    'noPodcastLibrary',
    'feedUnreachable',
  ])
  .openapi('RequestFailure');
export type RequestFailure = z.infer<typeof RequestFailure>;

/** An album's page on YouTube Music, `MPREb_…`. */
export const YoutubeAlbumId = z.string().regex(/^MPREb_[\w-]{5,40}$/);

/** A book's id at Audible: 10 letters and digits. */
export const Asin = z.string().regex(/^[A-Z0-9]{10}$/);

/**
 * The ids that name what is asked for. A book needs `asin` or `isbn`; an album `mbid` or `youtubeAlbumId`; a
 * song `youtubeMusicId`; a podcast `feedUrl` or `youtubeChannelId`. Send what a search row's `ref` has.
 */
export const RequestIds = z
  .object({
    asin: Asin,
    /** An ISBN-10 or ISBN-13, without dashes. */
    isbn: z.string().regex(/^(?:\d{9}[\dX]|\d{13})$/),
    /** A MusicBrainz release group: an album, whichever its edition. */
    mbid: z.string().uuid(),
    /** The address of a podcast's feed, with no user name or password in it. */
    feedUrl: z
      .string()
      .url()
      .max(2048)
      .regex(/^https?:\/\//)
      .refine((value) => {
        const { username, password } = new URL(value);
        return username === '' && password === '';
      }, 'a feed address carries no credentials'),
    /** A YouTube channel, followed as a podcast. */
    youtubeChannelId: z.string().regex(/^UC[\w-]{22}$/),
    youtubeAlbumId: YoutubeAlbumId,
    /** A song at YouTube Music. */
    youtubeMusicId: z.string().regex(/^[\w-]{1,64}$/),
    /** A podcast's id at iTunes, beside its `feedUrl`. */
    itunesId: z.string().regex(/^\d{1,20}$/),
  })
  .partial()
  .strict()
  .openapi('RequestIds');
export type RequestIds = z.infer<typeof RequestIds>;

/** What is asked for. */
export const RequestTarget = z
  .object({
    /** 1 to 300 characters. */
    title: z.string().trim().min(1).max(300),
    /** Its author, artist or host, at most 300 characters; null when nobody is named. */
    creator: z.string().trim().min(1).max(300).nullable(),
    /** At least one that names this medium. */
    ids: RequestIds,
  })
  .strict()
  .openapi('RequestTarget');
export type RequestTarget = z.infer<typeof RequestTarget>;

/** The catalogue ids that name each medium's target, any one of which will do. */
export const REQUEST_ID_KEYS = {
  book: ['asin', 'isbn'],
  album: ['mbid', 'youtubeAlbumId'],
  song: ['youtubeMusicId'],
  podcast: ['feedUrl', 'youtubeChannelId'],
} as const satisfies Record<RequestMedium, readonly (keyof RequestIds)[]>;

/** What can be asked for. Every row of a search from outside the library has one, to send as it is. */
export const RequestRef = z
  .object({ medium: RequestMedium, target: RequestTarget })
  .strict()
  .superRefine((value, ctx) => {
    const keys: readonly (keyof RequestIds)[] = REQUEST_ID_KEYS[value.medium];
    if (!keys.some((key) => value.target.ids[key] !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['target', 'ids'],
        message: `a ${value.medium} needs one of ${keys.join(', ')}`,
      });
    }
  })
  .openapi('RequestRef');
export type RequestRef = z.infer<typeof RequestRef>;

/** What to ask for. */
export const CreateRequestBody = z
  .object({
    /** A search row's `ref`, as it is. Of a song, `POST /api/keep` takes its place. */
    ref: RequestRef,
  })
  .strict()
  .openapi('CreateRequestBody');
export type CreateRequestBody = z.infer<typeof CreateRequestBody>;

/** A song to keep. */
export const KeepBody = z.object({ ref: MediaRef }).strict().openapi('KeepBody');
export type KeepBody = z.infer<typeof KeepBody>;

/** One request. */
export const RequestParams = z.object({
  /** A request's `id`, as `GET /api/requests` gives it. */
  id: z.string().min(1),
});
export type RequestParams = z.infer<typeof RequestParams>;

/** A choice of release. */
export const ChooseReleaseBody = z
  .object({
    /** The `id` of one of the request's `candidates`. */
    candidate: z.string().min(1),
  })
  .strict()
  .openapi('ChooseReleaseBody');
export type ChooseReleaseBody = z.infer<typeof ChooseReleaseBody>;

/**
 * What the person can do to a request now: `retry` and `cancel` are routes of those names. `choose` takes one
 * of the candidates while a choice is waited for, and `pickAnother` drops the release that failed and takes
 * another; `POST /api/requests/{id}/choose` does both.
 */
export const RequestVerb = z
  .enum(['retry', 'cancel', 'choose', 'pickAnother'])
  .openapi('RequestVerb');
export type RequestVerb = z.infer<typeof RequestVerb>;

/** A release to choose from. */
export const RequestCandidate = z
  .object({
    id: z.string(),
    title: z.string(),
    /** Where it was found. */
    source: z.string(),
    /** In bytes; null when it is not known. */
    size: z.number().int().nonnegative().nullable(),
  })
  .openapi('RequestCandidate');
export type RequestCandidate = z.infer<typeof RequestCandidate>;

/** `youtube`: YouTube turned the server away for a while. */
export const RequestWait = z.enum(['youtube']).openapi('RequestWait');
export type RequestWait = z.infer<typeof RequestWait>;

/** A request, as the person sees it. */
export const RequestView = z
  .object({
    id: z.string(),
    medium: RequestMedium,
    /** What was asked for, as Search's rows name it. */
    ref: RequestRef,
    /** What it became; null until it is on the household's servers. */
    item: MediaRef.nullable(),
    title: z.string(),
    /** Its author, artist or host; null when nobody is named. */
    creator: z.string().nullable(),
    /**
     * The path of the item's picture on this server; null until the library shows the item, and when it has
     * none.
     */
    art: ArtUrl.nullable(),
    /** Where its release was found; null while it has none. */
    source: z.string().nullable(),
    /** Its release's, in bytes; null while it has none, or when it is not known. */
    size: z.number().int().nonnegative().nullable(),
    status: RequestStatus,
    /** How much is downloaded, from 0 to 1; null unless `status` is `downloading`. */
    progress: z.number().nullable(),
    /** Why it failed; null unless `status` is `failed`. */
    reason: RequestFailure.nullable(),
    /** What can be done to it now. */
    verbs: z.array(RequestVerb),
    /** What `choose` or `pickAnother` can take; empty when neither can be done. */
    candidates: z.array(RequestCandidate),
    /** What holds it up, when something does. It goes on by itself. */
    waiting: RequestWait.optional(),
  })
  .openapi('RequestView');
export type RequestView = z.infer<typeof RequestView>;

/** A person's requests under way. */
export const RequestList = z
  .object({
    /** Those that go on by themselves, and those that failed. */
    inFlight: z.array(RequestView),
    /** Those that wait for the person to choose a release. */
    needsChoice: z.array(RequestView),
    /**
     * The shows they have asked to follow and are not following yet, which are in neither of the others. Left
     * out by an older server.
     */
    subscribing: z.array(RequestView).optional(),
  })
  .openapi('RequestList');
export type RequestList = z.infer<typeof RequestList>;
