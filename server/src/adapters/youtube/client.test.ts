import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type FetchLike } from '../http/fetch.js';
import { type Recording, recordingSchema } from '../http/recording.js';
import { replayFetch } from '../http/replay.js';
import { RECORDED } from '../record-youtube.js';
import { isChannelAddress, YoutubeBlocked, YoutubeClient } from './client.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'recordings');
const recorded = (call: string): Recording =>
  recordingSchema.parse(JSON.parse(readFileSync(join(dir, `${call}.json`), 'utf8')));
/** The day the answers were recorded, which each request names. */
const DAY = Date.parse('2026-12-24T12:00:00Z');
const client = (from: FetchLike | string) =>
  new YoutubeClient({
    baseUrl: 'https://upstream.invalid',
    fetch: typeof from === 'string' ? replayFetch([recorded(from)]) : from,
    now: () => DAY,
  });
/** Answers everything with `body`. */
const saying =
  (body: unknown, status = 200): FetchLike =>
  () =>
    Promise.resolve(Response.json(body, { status }));

describe('[M3.ytshows] YouTube’s channels, as recorded', () => {
  it('finds channels by name, each with its handle and picture', async () => {
    const [first, ...rest] = await client('search-channels').search(RECORDED.words);
    expect(first).toMatchObject({
      id: RECORDED.channel,
      title: 'Tom Scott',
      handle: '@TomScottGo',
      art: expect.stringMatching(/^https:\/\/yt3\./) as string,
    });
    expect(rest.map(({ title }) => title).filter((t) => t.endsWith(' - Topic'))).toEqual([]);
  });

  it('reads a channel’s page, and answers null for an id no channel has', async () => {
    expect(await client('channel').channel(RECORDED.channel)).toMatchObject({
      id: RECORDED.channel,
      title: 'Tom Scott',
      handle: '@TomScottGo',
    });
    expect(await client('channel-missing').channel(RECORDED.noChannel)).toBeNull();
  });

  it('reads a channel’s uploads with their lengths, newest first', async () => {
    const uploads = await client('uploads').uploads(RECORDED.channel);
    expect(uploads[0]).toEqual({
      id: 'QdPBNbWylK8',
      title: 'The most complicated machine ever sold',
      duration: 1204,
    });
    expect(uploads.every(({ duration }) => duration > 0)).toBe(true);
  });

  it('reads a video’s own details, tells a stream, and answers null for no video', async () => {
    expect(await client('video').video('QdPBNbWylK8')).toMatchObject({
      title: 'The most complicated machine ever sold',
      publishedAt: Date.parse('2026-12-21T16:00:12Z'),
      live: false,
      art: 'https://i.ytimg.com/vi/QdPBNbWylK8/maxresdefault.jpg',
    });
    expect(await client('video-stream').video(RECORDED.stream)).toMatchObject({ live: true });
    expect(await client('video-missing').video(RECORDED.noVideo)).toBeNull();
  });
});

describe('[M3.ytshows] what is not an ordinary answer', () => {
  it('leaves out an upload whose badge is a word and not a length', async () => {
    const row = (id: string, text: string) => ({
      lockupViewModel: {
        contentId: id,
        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
        contentImage: { thumbnailBadgeViewModel: { text } },
        metadata: { lockupMetadataViewModel: { title: { content: id } } },
      },
    });
    const rows = [
      row('aaaaaaaaaa1', 'LIVE'),
      row('aaaaaaaaaa2', '3:10:11'),
      row('aaaaaaaaaa3', 'Upcoming'),
    ];
    expect(await client(saying({ rows })).uploads(RECORDED.channel)).toEqual([
      { id: 'aaaaaaaaaa2', title: 'aaaaaaaaaa2', duration: 11_411 },
    ]);
  });

  it.each([403, 429])('says a %i is YouTube turning the server away', async (status) => {
    await expect(client(saying({}, status)).channel(RECORDED.channel)).rejects.toBeInstanceOf(
      YoutubeBlocked,
    );
  });

  it('tells a channel’s address from words and from other addresses', () => {
    for (const address of [
      'https://www.youtube.com/@TomScottGo',
      'youtube.com/@TomScottGo/videos',
      `https://m.youtube.com/channel/${RECORDED.channel}`,
      'https://www.youtube.com/c/tomscott',
    ])
      expect(isChannelAddress(address), address).toBe(true);
    for (const other of [
      'tom scott',
      'https://www.youtube.com/watch?v=QdPBNbWylK8',
      'https://example.com/@TomScottGo',
      '@TomScottGo',
    ])
      expect(isChannelAddress(other), other).toBe(false);
  });
});
