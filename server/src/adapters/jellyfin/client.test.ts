import { describe, expect, it } from 'vitest';
import { type FetchLike } from '../http/fetch.js';
import { JellyfinClient } from './client.js';

function fake(answer: unknown) {
  const sent: { url: string; headers: Headers }[] = [];
  const fetch: FetchLike = async (url, init) => {
    sent.push({ url, headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(answer), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };
  return { fetch, sent };
}

describe('the Jellyfin client', () => {
  it("an album's tracks are its Audio children in disc and track order", async () => {
    const track = { Id: 't1', Name: 'A Track', Type: 'Audio' };
    const { fetch, sent } = fake({ Items: [track], TotalRecordCount: 1 });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    expect(await jf.getAlbumTracks('a1')).toEqual([track]);
    expect(Object.fromEntries(new URL(sent[0]?.url ?? '').searchParams)).toEqual({
      ParentId: 'a1',
      Recursive: 'true',
      IncludeItemTypes: 'Audio',
      SortBy: 'ParentIndexNumber,IndexNumber,SortName',
      Fields: 'ProviderIds,Genres,Etag,Path',
    });
  });

  it("a track's lyrics are its Lyrics lines, each with its start in ticks where it has one", async () => {
    const answer = {
      Metadata: {},
      Lyrics: [
        { Text: 'first', Start: 24700000, Cues: [] },
        { Text: '', Start: 30000000, Cues: [] },
      ],
    };
    const { fetch, sent } = fake(answer);
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'theirs', fetch });
    expect(await jf.getLyrics('t1')).toEqual({
      Lyrics: [
        { Text: 'first', Start: 24700000 },
        { Text: '', Start: 30000000 },
      ],
    });
    expect(sent[0]?.url).toBe('http://upstream.invalid/Audio/t1/Lyrics');
    expect(sent[0]?.headers.get('authorization')).toContain('Token="theirs"');
  });
});
