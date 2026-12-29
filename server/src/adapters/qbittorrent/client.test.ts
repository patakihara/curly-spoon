import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type FetchLike } from '../http/fetch.js';
import { type Recording, recordingSchema } from '../../../record/http/recording.js';
import { replayFetch } from '../../../record/http/replay.js';
import { QbittorrentClient } from './client.js';

const here = dirname(fileURLToPath(import.meta.url));
const recorded = (call: string): Recording =>
  recordingSchema.parse(JSON.parse(readFileSync(join(here, 'recordings', `${call}.json`), 'utf8')));

const client = (fetch: FetchLike, apiKey = '<token>') =>
  new QbittorrentClient({ baseUrl: 'http://upstream.invalid', apiKey, fetch });

describe('the qBittorrent client', () => {
  it('a row by another category or without the tag is not ours, whatever was asked', async () => {
    const one = recorded('info-by-tag');
    const rows = (one.response.body as { json: Record<string, unknown>[] }).json;
    const altered = rows.map((row, at) =>
      at === 0 ? { ...row, category: 'a-household-category' } : { ...row, tags: 'another-tag' },
    );
    const fetch = replayFetch([{ ...one, response: { ...one.response, body: { json: altered } } }]);
    expect(await client(fetch).withTag('auralis-record', 'auralis-books')).toEqual([]);
  });
});
