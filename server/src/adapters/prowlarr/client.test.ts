import { describe, expect, it } from 'vitest';
import { StepUnavailable } from '../../requests/steps.js';
import { type FetchLike } from '../http/fetch.js';
import { ProwlarrClient } from './client.js';

/** Where a book is searched: Newznab's audiobook category. */
const AUDIOBOOKS = { categories: [3030] };
const KEY = '<token>';
const client = (fetch: FetchLike, apiKey = KEY) =>
  new ProwlarrClient({ baseUrl: 'http://upstream.invalid', apiKey, fetch });

describe('searching Prowlarr', () => {
  it('skips a malformed row and logs it, never its contents, and keeps the rest', async () => {
    const good = {
      title: 'A Book',
      protocol: 'torrent',
      guid: 'MAGNET:?XT=urn:BTIH:' + 'a'.repeat(40),
    };
    const bad = { title: 7, protocol: 'torrent', downloadUrl: 'http://x.invalid/?apikey=sekrit' };
    const logged: unknown[] = [];
    const rows = await new ProwlarrClient({
      baseUrl: 'http://upstream.invalid',
      apiKey: KEY,
      fetch: () => Promise.resolve(Response.json([bad, good, 'not a row'])),
      log: { error: (details) => logged.push(details) },
    }).search('a book', AUDIOBOOKS);
    expect(rows.map((row) => row.title)).toEqual(['A Book']);
    expect(rows[0]?.details.magnet).toBe(good.guid);
    expect(logged).toEqual([
      { row: 0, fields: ['title'] },
      { row: 2, fields: [''] },
    ]);
    expect(JSON.stringify(logged)).not.toContain('sekrit');
  });
});

describe("resolving a release through Prowlarr's link", () => {
  it('never names the link or the key when it fails', async () => {
    const down: FetchLike = () => Promise.reject(new Error('connect ECONNREFUSED'));
    const failure = await client(down, 'the-real-key')
      .resolve({ link: '/2/download?link=secret-link' })
      .catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(StepUnavailable);
    expect(String(failure)).not.toMatch(/the-real-key|secret-link/);
  });
});
