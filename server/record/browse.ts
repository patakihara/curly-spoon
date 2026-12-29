/**
 * Record mode's `browse` part, for M4.providers: the lists of things people also liked that Browse
 * starts from, all public and keyless, 3 s apart. Audible's list for a book (`similar-hail-mary`)
 * and its search for one that names no Audible id (`search-unmarked`),
 * Apple Podcasts' page of a show cut to its "You Might Also Like" shelf's ids (`also-like`), and
 * iTunes' lookup of the first of those (`lookup`). YouTube Music's radio is recorded already
 * (`next-radio`). Each answer is cut to the fields the client reads, and scanned before it is written.
 */
import { join } from 'node:path';
import { APPLE_PODCASTS_URL, ApplePodcastsClient } from '../src/adapters/applepodcasts/client.js';
import { ALSO_LIKE, alsoLikeSchema } from '../src/adapters/applepodcasts/schemas.js';
import { AUDIBLE_URL, AudibleClient } from '../src/adapters/audible/client.js';
import type { FetchLike } from '../src/adapters/http/fetch.js';
import { createRecorder } from './http/record.js';
import type { Recording } from './http/recording.js';
import { scanRecording } from './http/scan.js';
import type { RawExchange } from './http/scrub.js';
import { ITUNES_URL, ItunesClient } from '../src/adapters/itunes/client.js';
import { cutProduct } from './books.js';
import { rowsCut } from './podcasts.js';

/** Project Hail Mary, whose list holds a book by another author. */
export const SIMILAR_TO = 'B08G9PRS1K';
/** A recorded library book without an Audible id, as Browse's job searches for it. */
export const UNMARKED = 'You Just Need to Lose Weight Aubrey Gordon';
/** Maintenance Phase. */
export const LIKED_SHOW = '1535408667';
/** How many shows are looked up. */
export const LOOKED_UP = 2;
const GAP_MS = 3_000;

function cutPage(raw: RawExchange): RawExchange {
  const { body } = raw.response;
  if (body === null || !('text' in body)) return raw;
  const items = alsoLikeSchema.parse(body.text).map((adamId) => ({ adamId }));
  const data = { data: [{ data: { shelves: [{ title: ALSO_LIKE, items }] } }] };
  const text = `<script type="application/json" id="serialized-server-data">${JSON.stringify(data)}</script>`;
  return { ...raw, response: { ...raw.response, body: { text } } };
}

export async function recordBrowse(input: {
  fetch: FetchLike;
  out: (line: string) => void;
  root: string;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ written: string[] }> {
  const sleep = input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const written: string[] = [];
  const recorder = (
    upstream: string,
    upstreamVersion: string,
    baseUrl: string,
    prepare: (raw: RawExchange) => RawExchange,
  ) => {
    const dir = join(input.root, upstream, 'recordings');
    const rec = createRecorder({
      fetch: input.fetch,
      dir,
      upstream,
      upstreamVersion,
      secrets: [],
      baseUrl,
      prepare,
    });
    return {
      fetch: rec.fetch,
      async capture<T>(call: string, ask: () => Promise<T[]>): Promise<T[]> {
        const found = await rec.capture(call, ask, {
          verify: (rows, recording: Recording) => {
            if (rows.length === 0) throw new Error(`${call}: nothing was found`);
            const findings = scanRecording(recording);
            if (findings.length > 0) throw new Error(`${call}: ${findings[0]!.kind}; not written`);
          },
        });
        written.push(join(dir, `${call}.json`));
        input.out(`${call}: ${found.length} found`);
        await sleep(GAP_MS);
        return found;
      },
    };
  };

  const audible = recorder('audible', 'Audible catalogue API 1.0', AUDIBLE_URL, cutProduct);
  const books = new AudibleClient({ baseUrl: AUDIBLE_URL, fetch: audible.fetch });
  await audible.capture('similar-hail-mary', () => books.similar(SIMILAR_TO));
  await audible.capture('search-unmarked', () => books.search(UNMARKED));

  const apple = recorder(
    'applepodcasts',
    'Apple Podcasts show page, unversioned',
    APPLE_PODCASTS_URL,
    cutPage,
  );
  const pages = new ApplePodcastsClient({ baseUrl: APPLE_PODCASTS_URL, fetch: apple.fetch });
  const ids = await apple.capture('also-like', () => pages.alsoLike(LIKED_SHOW));

  const itunes = recorder('itunes', 'iTunes lookup, entity=podcast', ITUNES_URL, rowsCut);
  const shows = new ItunesClient({ baseUrl: ITUNES_URL, fetch: itunes.fetch });
  await itunes.capture('lookup', () => shows.lookup(ids.slice(0, LOOKED_UP)));
  return { written };
}
