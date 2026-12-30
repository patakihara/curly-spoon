// Every refusal the API has. The server refuses by these alone, and the document describes them from here.
import { z } from './zod.js';

/** Each code: the one status it comes with, and what it means. */
export const ERRORS = {
  bad_request: { status: 400, means: 'The body, the query or the path does not parse.' },
  ambiguous_credentials: {
    status: 400,
    means: 'Both a session cookie and a bearer token were sent; send one.',
  },
  bad_range: {
    status: 400,
    means: '`Range` is not one plain range of bytes, such as `bytes=0-` or `bytes=100-199`.',
  },
  code_challenge_required: {
    status: 400,
    means: 'An app started signing in without a `code_challenge`.',
  },
  bad_state: {
    status: 400,
    means: 'This sign-in was not started here, was started too long ago, or is finished already.',
  },
  sign_on_refused: { status: 400, means: 'The household sign-on did not let the person in.' },
  bad_token: {
    status: 400,
    means: 'What the household sign-on said of the person does not verify.',
  },
  bad_code: {
    status: 400,
    means: 'The one-time code is unknown, used or too old, or `codeVerifier` is not its own.',
  },
  no_bookmarks: {
    status: 400,
    means: 'Only an item of Audiobookshelf (`source` `abs`) can have bookmarks.',
  },
  use_keep: { status: 400, means: 'A song is asked for with `POST /api/keep`.' },
  one_address: {
    status: 400,
    means: 'Name the podcast by exactly one of `feedUrl` and `youtubeChannelId`.',
  },
  not_an_address: { status: 400, means: '`feedUrl` is not the address of a feed.' },
  wrong_kind: {
    status: 400,
    means:
      'This kind of list does not take that kind of entry, or has no podcasts or order to set.',
  },
  fixed_list: {
    status: 400,
    means:
      'Auralis keeps this list itself (The Digest, In Progress), so that of it cannot be changed.',
  },
  list_full: {
    status: 400,
    means: 'The list would hold more than the most it can, 1,000 entries.',
  },
  not_a_spotify_playlist: { status: 400, means: '`from` is not the link of a Spotify playlist.' },
  unauthenticated: { status: 401, means: 'Nobody is signed in, or the sign-in has run out.' },
  forbidden: { status: 403, means: 'Only an admin may do this.' },
  cross_origin: {
    status: 403,
    means:
      "A write with the session cookie came from another site: its `Origin`, or else its `Referer`, must be this server's own.",
  },
  wrong_code: { status: 403, means: 'The one-time setup code is missing or wrong.' },
  not_household: { status: 403, means: 'The person is signed on, but is not of this household.' },
  bad_username: { status: 403, means: "Auralis cannot take the person's username at the sign-on." },
  username_taken: {
    status: 403,
    means: "The username is another person's here.",
  },
  not_found: {
    status: 404,
    means: "It is not there, or is not the person's to open; the answer does not say which.",
  },
  no_such_route: {
    status: 404,
    means: 'This server has no such route, as one older than the route does not.',
  },
  sign_on_off: {
    status: 404,
    means: 'The server has no household sign-on, so nobody can sign in.',
  },
  youtube_gone: { status: 404, means: 'YouTube no longer has the video this episode plays from.' },
  playlist_not_found: { status: 404, means: 'The Spotify playlist is gone, or is private.' },
  song_live: { status: 404, means: 'The song is a live stream, which cannot play.' },
  song_premiere: { status: 404, means: 'The song has not premiered yet.' },
  song_no_length: { status: 404, means: 'The song has no set length, so it cannot play.' },
  song_region_blocked: { status: 404, means: "The song is not available in the server's country." },
  song_members_only: { status: 404, means: "The song is for its channel's members only." },
  request_timeout: { status: 408, means: 'The request took too long to arrive.' },
  not_linked: {
    status: 409,
    means:
      'It plays from a service the person has no account on, which `links` of `GET /api/auth/me` says, or that is not set up here, as YouTube Music may not be.',
  },
  stale_revision: {
    status: 409,
    means:
      'The session has changed since the `rev` that was sent. Nothing was applied: read it again, and send what still makes sense of it.',
  },
  other_person: {
    status: 409,
    means:
      'The commands are of another person than who is signed in now. Nothing was applied, nor ever will be while they are: throw them away.',
  },
  medium_unavailable: {
    status: 409,
    means: 'Things of this kind cannot be fetched here now: what does it is off, or not set up.',
  },
  not_failed: { status: 409, means: 'Only a failed request can be retried.' },
  in_library: { status: 409, means: 'The request is done: what it asked for is in the library.' },
  past_cancel: {
    status: 409,
    means: 'The song is being put in the library already, so it is too late to cancel.',
  },
  not_offered: { status: 409, means: 'The request does not offer this candidate, or no longer.' },
  importing: { status: 409, means: "The list's import is running; wait until it is done." },
  imported_from_file: {
    status: 409,
    means: 'The list came from a file, whole, so there is nothing newer to import.',
  },
  payload_too_large: {
    status: 413,
    means: 'The body is over 1 MiB, or over 8 MiB for a file from Spotify.',
  },
  unsupported_media_type: { status: 415, means: 'The body is not `application/json`.' },
  range_not_satisfiable: {
    status: 416,
    means:
      'The range starts past the end of the file; `Content-Range` says how long that is, when known.',
  },
  unsupported_format: {
    status: 422,
    means: 'The file is of a type players do not take, or is a song longer than Auralis plays.',
  },
  album_unknown: {
    status: 422,
    means: 'MusicBrainz cannot tell for certain which album this is, so it cannot be fetched.',
  },
  no_youtube_cookies: { status: 422, means: 'The text holds no sign-in to YouTube.' },
  youtube_signed_out: { status: 422, means: 'YouTube no longer takes this sign-in.' },
  too_many_attempts: {
    status: 429,
    means:
      'Too many tries at signing in from one address; `Retry-After` says in how many seconds to try again.',
  },
  too_many_requests: {
    status: 429,
    means: 'The person has as many requests under way as one may; wait until some are done.',
  },
  request_header_fields_too_large: { status: 431, means: 'The headers are too long.' },
  internal: { status: 500, means: 'The server failed. Its log says how.' },
  upstream_failed: {
    status: 502,
    means:
      'The service this comes from (Audiobookshelf, Jellyfin, YouTube, a feed) failed or did not answer.',
  },
  upstream_unavailable: {
    status: 502,
    means: 'The catalogue this comes from failed or did not answer. Try again later.',
  },
  sign_on_unavailable: { status: 502, means: 'The household sign-on failed or did not answer.' },
  streaming_unavailable: {
    status: 503,
    means:
      'Nothing from outside the library can play now: streaming is off here, or does not work.',
  },
  youtube_resting: {
    status: 503,
    means:
      'YouTube turned the server away for a while; `Retry-After`, where it is sent, says in how many seconds to try again.',
  },
  catalogue_busy: { status: 503, means: 'MusicBrainz is busy or did not answer. Try again soon.' },
  spotify_unavailable: { status: 503, means: 'Spotify keeps refusing, or did not answer.' },
} as const satisfies Record<string, { status: number; means: string }>;

export type ErrorCode = keyof typeof ERRORS;

/**
 * Why a request was refused, each with the one status it comes with. More codes are added in time, so take one you do
 * not know by its status alone, and never fail to read an answer over it.
 */
export const ErrorCode = z
  .enum(Object.keys(ERRORS) as [ErrorCode, ...ErrorCode[]])
  .openapi('ErrorCode');

/** How everything but a success is answered. */
export const ErrorResponse = z
  .object({
    /** An `ErrorCode`, or one newer than this description. */
    error: z.string(),
  })
  .openapi('ErrorResponse');
export type ErrorResponse = z.infer<typeof ErrorResponse>;
