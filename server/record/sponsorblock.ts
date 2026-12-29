/**
 * Record mode's `sponsorblock` part: what SponsorBlock answers about one public video with a marked part
 * (`segments`), and about a hash no video has (`segments-none`), for M3.ytshows. Both reads, with no key.
 * An answer names every video whose hash begins as asked, so it is cut to the one meant and the first
 * other, says so in a `trimmed` key of its first row, and is scanned before it is written.
 */
import { join } from 'node:path';
import { type FetchLike } from '../src/adapters/http/fetch.js';
import { createRecorder } from './http/record.js';
import { scanRecording } from './http/scan.js';
import { type RawExchange } from './http/scrub.js';
import { SponsorblockClient } from '../src/adapters/sponsorblock/client.js';

/** A video with a marked part, and an id of the right form that names nothing. */
export const RECORDED_VIDEO = '7DKv5H5Frt0';
export const RECORDED_NONE = 'zZzZzZzZzZ0';
export const SPONSORBLOCK_TRIMMED =
  'Trimmed by the recorder: of the videos answered, two at most are kept.';

export function trimSponsorblockExchange(raw: RawExchange): RawExchange {
  const body = raw.response.body;
  if (body === null || !('json' in body) || !Array.isArray(body.json)) return raw;
  const rows = body.json as { videoID: string }[];
  const kept = [
    ...rows.filter(({ videoID }) => videoID === RECORDED_VIDEO),
    ...rows.filter(({ videoID }) => videoID !== RECORDED_VIDEO).slice(0, 1),
  ].map((row, n) => (n === 0 ? { ...row, trimmed: SPONSORBLOCK_TRIMMED } : row));
  return { ...raw, response: { ...raw.response, body: { json: kept } } };
}

export async function recordSponsorblock(input: {
  fetch: FetchLike;
  out: (line: string) => void;
  root: string;
  baseUrl: string;
}): Promise<{ written: string[] }> {
  const { baseUrl, out } = input;
  const dir = join(input.root, 'sponsorblock', 'recordings');
  const recorder = createRecorder({
    fetch: input.fetch,
    dir,
    upstream: 'sponsorblock',
    upstreamVersion: 'unversioned',
    secrets: [],
    baseUrl,
    prepare: trimSponsorblockExchange,
  });
  const client = new SponsorblockClient({ baseUrl, fetch: recorder.fetch });
  const written: string[] = [];
  for (const [call, video, some] of [
    ['segments', RECORDED_VIDEO, true],
    ['segments-none', RECORDED_NONE, false],
  ] as const) {
    await recorder.capture(call, () => client.segments(video), {
      verify: (segments, recording) => {
        if (segments.length > 0 !== some) throw new Error(`${call}: ${segments.length} parts`);
        const [finding] = scanRecording(recording);
        if (finding !== undefined) {
          throw new Error(`${call}: ${finding.kind} at ${finding.path}; not written`);
        }
      },
    });
    written.push(join(dir, `${call}.json`));
    out(`recorded ${call}`);
  }
  return { written };
}
