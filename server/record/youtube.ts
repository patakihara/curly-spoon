/**
 * Record mode's `youtube` part: what YouTube's web client is answered about one public channel, for
 * M3.ytshows. All reads, with no key, cookie or account.
 *
 * - `search-channels`, channels by name.
 * - `channel`, that channel's page; `channel-missing`, an id no channel has.
 * - `uploads`, its newest ordinary videos, without Shorts and streams.
 * - `video`, the newest of them; `video-stream`, a stream that ended; `video-missing`, no video.
 *
 * Each answer is cut to the objects the client reads and their first rows, says so in a top-level
 * `trimmed` key, and is scanned before it is written.
 */
import { join } from 'node:path';
import { type FetchLike } from '../src/adapters/http/fetch.js';
import { createRecorder } from './http/record.js';
import { type Recording } from './http/recording.js';
import { scanRecording } from './http/scan.js';
import { type RawExchange } from './http/scrub.js';
import { YoutubeClient } from '../src/adapters/youtube/client.js';
import { collect } from '../src/adapters/youtube/schemas.js';

export const YOUTUBE_VERSION = 'InnerTube WEB, unversioned';
export const YOUTUBE_KEPT_ROWS = 5;
export const YOUTUBE_TRIMMED =
  'Trimmed by the recorder: only the objects and fields Auralis reads are kept, and of rows the first few.';

/** The channel recorded, a stream that ended, and ids of the right form that name nothing. */
export const RECORDED = {
  words: 'tom scott',
  channel: 'UCBa659QWEk1AI4Tg--mrJ2A',
  stream: 'jfKfPfyJRdk',
  noChannel: 'UCaaaaaaaaaaaaaaaaaaaaaa',
  noVideo: 'aaaaaaaaaaa',
} as const;

type Json = Record<string, unknown>;

const pick = (from: unknown, keys: readonly string[]): Json =>
  Object.fromEntries(Object.entries((from ?? {}) as Json).filter(([key]) => keys.includes(key)));

/** A description's opening, before the links and addresses people put further down. */
const opening = (text: unknown): string => (typeof text === 'string' ? text.slice(0, 60) : '');

/** The kinds of object the client collects, and the fields it reads of each. */
const KEPT: Record<string, readonly string[]> = {
  channelRenderer: ['channelId', 'title', 'subscriberCountText', 'descriptionSnippet', 'thumbnail'],
  channelMetadataRenderer: ['externalId', 'title', 'description', 'vanityChannelUrl', 'avatar'],
};

function cutUpload(row: unknown): Json {
  const { contentImage, metadata, ...rest } = row as Json;
  const title = (metadata as { lockupMetadataViewModel?: { title?: unknown } } | undefined)
    ?.lockupMetadataViewModel?.title;
  return {
    ...pick(rest, ['contentId', 'contentType']),
    contentImage: collect(contentImage, 'thumbnailBadgeViewModel').map((badge) => ({
      thumbnailBadgeViewModel: pick(badge, ['text']),
    })),
    metadata: { lockupMetadataViewModel: { title: pick(title, ['content']) } },
  };
}

function cut(whole: Json): Json {
  if ('playabilityStatus' in whole) {
    const page = (whole.microformat as { playerMicroformatRenderer?: unknown } | undefined)
      ?.playerMicroformatRenderer;
    return {
      playabilityStatus: pick(whole.playabilityStatus, ['status', 'reason']),
      ...('videoDetails' in whole
        ? {
            videoDetails: {
              ...pick(whole.videoDetails, ['videoId', 'title', 'isLiveContent', 'isUpcoming']),
              shortDescription: opening((whole.videoDetails as Json).shortDescription),
            },
          }
        : {}),
      ...(page === undefined
        ? {}
        : {
            microformat: {
              playerMicroformatRenderer: pick(page, ['publishDate', 'thumbnail']),
            },
          }),
    };
  }
  const rows = Object.entries(KEPT).flatMap(([kind, fields]) =>
    collect(whole, kind)
      .slice(0, YOUTUBE_KEPT_ROWS)
      .map((row) => {
        const kept = pick(row, fields);
        const said = 'description' in kept ? { description: opening(kept.description) } : {};
        return { [kind]: { ...kept, ...said } };
      }),
  );
  const uploads = collect(whole, 'lockupViewModel')
    .slice(0, YOUTUBE_KEPT_ROWS)
    .map((row) => ({ lockupViewModel: cutUpload(row) }));
  const endpoint = 'endpoint' in whole ? collect(whole.endpoint, 'browseId').slice(0, 1) : [];
  return {
    contents: [...rows, ...uploads],
    ...(endpoint.length === 0 ? {} : { endpoint: { browseEndpoint: { browseId: endpoint[0] } } }),
  };
}

/** The recorder's hook: cuts a JSON answer down to what the client reads. */
export function trimYoutubeExchange(raw: RawExchange): RawExchange {
  const body = raw.response.body;
  if (body === null || !('json' in body)) return raw;
  const json = { ...cut(body.json as Json), trimmed: YOUTUBE_TRIMMED };
  return { ...raw, response: { ...raw.response, body: { json } } };
}

export interface YoutubeRecordInput {
  fetch: FetchLike;
  out: (line: string) => void;
  root: string;
  baseUrl: string;
  now: () => number;
}

export async function recordYoutube(input: YoutubeRecordInput): Promise<{ written: string[] }> {
  const { baseUrl, now, out } = input;
  const dir = join(input.root, 'youtube', 'recordings');
  const recorder = createRecorder({
    fetch: input.fetch,
    dir,
    upstream: 'youtube',
    upstreamVersion: YOUTUBE_VERSION,
    secrets: [],
    baseUrl,
    prepare: trimYoutubeExchange,
  });
  const client = new YoutubeClient({ baseUrl, fetch: recorder.fetch, now });
  const written: string[] = [];
  const record = async <T>(call: string, ask: () => Promise<T>, wanted: (answer: T) => boolean) => {
    const answer = await recorder.capture(call, ask, {
      verify: (got: T, recording: Recording) => {
        if (!wanted(got)) throw new Error(`${call} did not answer what it was asked for`);
        const [finding] = scanRecording(recording);
        if (finding !== undefined) {
          throw new Error(`${call}: ${finding.kind} at ${finding.path}; not written`);
        }
      },
    });
    written.push(join(dir, `${call}.json`));
    out(`recorded ${call}`);
    return answer;
  };

  await record(
    'search-channels',
    () => client.search(RECORDED.words),
    (rows) => rows.some(({ id }) => id === RECORDED.channel),
  );
  await record(
    'channel',
    () => client.channel(RECORDED.channel),
    (page) => page?.id === RECORDED.channel,
  );
  await record(
    'channel-missing',
    () => client.channel(RECORDED.noChannel),
    (page) => page === null,
  );
  const uploads = await record(
    'uploads',
    () => client.uploads(RECORDED.channel),
    (rows) => rows.length > 0,
  );
  await record(
    'video',
    () => client.video(uploads[0]!.id),
    (video) => video !== null && !video.live,
  );
  await record(
    'video-stream',
    () => client.video(RECORDED.stream),
    (video) => video?.live === true,
  );
  await record(
    'video-missing',
    () => client.video(RECORDED.noVideo),
    (video) => video === null,
  );
  return { written };
}
