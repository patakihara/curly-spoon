import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Recording, recordingSchema } from '../../../record/http/recording.js';
import { replayFetch } from '../../../record/http/replay.js';
import { YtMusicClient } from './client.js';

const here = dirname(fileURLToPath(import.meta.url));
const recording = (call: string) =>
  recordingSchema.parse(JSON.parse(readFileSync(join(here, 'recordings', `${call}.json`), 'utf8')));

const searchSongs = recording('search-songs');
const SEED = 'lYBUbBu4W08';
const NOW = Date.UTC(2026, 10, 7, 12);

type Json = Record<string, never>;
const client = (recordings: Recording[], onBad?: (what: string) => void) =>
  new YtMusicClient({
    baseUrl: 'http://upstream.invalid',
    fetch: replayFetch(recordings),
    now: () => NOW,
    onBad,
  });

/** A recording with its JSON answer changed by `edit`: the only change, named by each test. */
function edited(r: Recording, edit: (json: Json) => void): Recording {
  const copy = structuredClone(r);
  edit((copy.response.body as { json: Json }).json);
  return copy;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- each test reaches one field of a recording */
const shelfRows = (json: any): any[] =>
  json.contents.tabbedSearchResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents.find(
    (c: any) => c.musicShelfRenderer,
  ).musicShelfRenderer.contents;
/* eslint-enable @typescript-eslint/no-explicit-any */

describe('searching YouTube Music, on recordings', () => {
  it("a search's first row gives its title, artists, album, length, art and id", async () => {
    const [first] = await client([searchSongs]).search('Never Gonna Give You Up');
    expect(first).toEqual({
      id: SEED,
      title: 'Never Gonna Give You Up',
      artists: ['Rick Astley'],
      album: 'Whenever You Need Somebody',
      duration: 214,
      artUrl: expect.stringMatching(/^https:\/\/[\w.]+\.googleusercontent\.com\/\S+=w\d+-h\d+/),
      type: 'ATV',
    });
  });

  it('a malformed row is dropped alone and told of', async () => {
    const bad: string[] = [];
    const broken = edited(searchSongs, (json) => {
      delete shelfRows(json)[2].musicResponsiveListItemRenderer.flexColumns;
    });
    const all = await client([searchSongs]).search('q');
    const songs = await client([broken], (what) => bad.push(what)).search('q');
    expect(songs.map((s) => s.id)).toEqual(all.filter((_, n) => n !== 2).map((s) => s.id));
    expect(bad).toHaveLength(1);
  });
});
