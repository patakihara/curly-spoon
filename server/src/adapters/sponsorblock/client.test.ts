import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type FetchLike } from '../http/fetch.js';
import { recordingSchema } from '../http/recording.js';
import { replayFetch } from '../http/replay.js';
import { RECORDED_NONE, RECORDED_VIDEO } from '../record-sponsorblock.js';
import { SPONSORBLOCK_MAX_BYTES, SponsorblockClient } from './client.js';

const recorded = (call: string) =>
  recordingSchema.parse(
    JSON.parse(
      readFileSync(fileURLToPath(new URL(`./recordings/${call}.json`, import.meta.url)), 'utf8'),
    ),
  );
const baseUrl = 'http://upstream.invalid';
const JSON_TYPE = { 'content-type': 'application/json' };
const answering = (status: number, body: string) =>
  new SponsorblockClient({
    baseUrl,
    fetch: async () => new Response(body, { status, headers: JSON_TYPE }),
  });

describe('[M3.ytshows] the SponsorBlock client, on recorded answers', () => {
  const calls = [recorded('segments'), recorded('segments-none')];
  const client = new SponsorblockClient({ baseUrl, fetch: replayFetch(calls) });

  it('answers the marked parts of the one video meant, of all whose hash begins the same', async () => {
    expect((calls[0]!.response.body as { json: unknown[] }).json).toHaveLength(2);
    expect(await client.segments(RECORDED_VIDEO)).toEqual([
      expect.objectContaining({ category: 'selfpromo', segment: [208.634, 211.833] }),
    ]);
  });

  it('answers none for a video nobody marked', async () => {
    expect(await client.segments(RECORDED_NONE)).toEqual([]);
  });

  it('never names the video it asks about', async () => {
    const sent: string[] = [];
    const fetch: FetchLike = async (url) => {
      sent.push(url);
      return new Response('[]', { headers: JSON_TYPE });
    };
    await new SponsorblockClient({ baseUrl, fetch }).segments(RECORDED_VIDEO);
    expect(sent[0]).toMatch(/\/api\/skipSegments\/[0-9a-f]{4}\?/);
    expect(sent[0]).not.toContain(RECORDED_VIDEO);
  });
});

describe('the SponsorBlock client', () => {
  it('answers none on a 404, and fails on any other refusal or an answer it cannot read', async () => {
    expect(await answering(404, 'Not Found').segments('x')).toEqual([]);
    await expect(answering(500, '').segments('x')).rejects.toMatchObject({ status: 500 });
    await expect(answering(200, '{}').segments('x')).rejects.toMatchObject({ kind: 'parse' });
    const huge = JSON.stringify([' '.repeat(SPONSORBLOCK_MAX_BYTES)]);
    await expect(answering(200, huge).segments('x')).rejects.toMatchObject({ kind: 'parse' });
  });
});
