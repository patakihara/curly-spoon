import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AdapterError, type FetchLike } from '../http/fetch.js';
import { recordingSchema } from '../http/recording.js';
import { replayFetch } from '../http/replay.js';
import { JELLYFIN_LYRICS_MAX_BYTES, JellyfinClient } from './client.js';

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

const album = { Id: 'a1', Name: 'An Album', Type: 'MusicAlbum' };
const recorded = (call: string) =>
  recordingSchema.parse(
    JSON.parse(readFileSync(new URL(`./recordings/${call}.json`, import.meta.url), 'utf8')),
  );

describe('the Jellyfin client', () => {
  it('[M3.requests/d] reads a track by id with the API key, which has no user, on the recording', async () => {
    const track = recordingSchema.parse(
      JSON.parse(
        readFileSync(new URL('./recordings/jf-household-track.json', import.meta.url), 'utf8'),
      ),
    );
    const id = track.request.query.Ids!;
    const jf = new JellyfinClient({
      baseUrl: 'http://upstream.invalid',
      token: '<token>',
      fetch: replayFetch([track]),
      serverKey: true,
    });

    expect(await jf.getPlayable(id)).toMatchObject({ Id: id, Type: 'Audio', Container: 'flac' });
  });

  it('[M3.requests/d] says 404 when the API key finds no such id', async () => {
    const empty = recordingSchema.parse(
      JSON.parse(
        readFileSync(new URL('./recordings/jf-household-track.json', import.meta.url), 'utf8'),
      ),
    );
    (empty.response.body as { json: { Items: unknown[] } }).json.Items = [];
    const jf = new JellyfinClient({
      baseUrl: 'http://upstream.invalid',
      token: '<token>',
      fetch: replayFetch([empty]),
      serverKey: true,
    });

    await expect(jf.getPlayable(empty.request.query.Ids!)).rejects.toMatchObject({ status: 404 });
  });

  it('reads a page of what the person played, as tracks and their albums, on the recording', async () => {
    const played = recordingSchema.parse(
      JSON.parse(
        readFileSync(new URL('./recordings/jf-played-tracks.json', import.meta.url), 'utf8'),
      ),
    );
    const jf = new JellyfinClient({
      baseUrl: 'http://upstream.invalid',
      token: '<token>',
      fetch: replayFetch([played]),
    });
    expect(await jf.getPlayedTracks({ limit: 3, startIndex: 0 })).toEqual({
      tracks: [
        {
          id: '7c8b8e35e6ec0f40736aadee1f8979bb',
          albumId: '65de8562c54b89ceef199f91bacd8709',
          plays: 1,
          playedAt: Date.parse('2026-11-04T01:45:43.462Z'),
        },
      ],
      total: 1,
    });
  });

  it('every call sends the MediaBrowser header with the key as Token', async () => {
    const { fetch, sent } = fake({ Items: [album], TotalRecordCount: 1, ...album });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'the-key', fetch });
    await jf.getLibraries();
    await jf.getAlbums({ limit: 1, startIndex: 0 });
    await jf.getItem('a1');
    expect(sent.map((s) => new URL(s.url).pathname)).toEqual([
      '/Library/MediaFolders',
      '/Items',
      '/Items/a1',
    ]);
    for (const req of sent) {
      expect(req.headers.get('authorization')).toMatch(
        /^MediaBrowser Client="Auralis", .*Token="the-key"$/,
      );
      expect(req.headers.get('accept')).toBe('application/json');
    }
  });

  it('a page of albums is recursive, oldest added first, with the fields the index reads', async () => {
    const { fetch, sent } = fake({ Items: [album], TotalRecordCount: 38 });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    expect(await jf.getAlbums({ limit: 2, startIndex: 8 })).toEqual({
      Items: [album],
      TotalRecordCount: 38,
    });
    expect(Object.fromEntries(new URL(sent[0]?.url ?? '').searchParams)).toEqual({
      IncludeItemTypes: 'MusicAlbum',
      Recursive: 'true',
      SortBy: 'DateCreated,SortName',
      SortOrder: 'Ascending',
      StartIndex: '8',
      Limit: '2',
      Fields: 'ProviderIds,Genres,Etag',
    });
  });

  it("a page of albums can be one library's, named by its id", async () => {
    const { fetch, sent } = fake({ Items: [album], TotalRecordCount: 38 });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    await jf.getAlbums({ limit: 2, startIndex: 8, parentId: 'music' });
    expect(new URL(sent[0]?.url ?? '').searchParams.get('ParentId')).toBe('music');
  });

  it("the person's libraries are their views, hidden ones too, asked with their own token", async () => {
    const view = { Id: 'music', Name: 'Music', Type: 'CollectionFolder', CollectionType: 'music' };
    const { fetch, sent } = fake({ Items: [view], TotalRecordCount: 1 });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'theirs', fetch });
    expect(await jf.getUserViews()).toEqual([view]);
    expect(new URL(sent[0]?.url ?? '').pathname).toBe('/UserViews');
    expect(new URL(sent[0]?.url ?? '').search).toBe('?includeHidden=true');
    expect(sent[0]?.headers.get('authorization')).toContain('Token="theirs"');
  });

  it("an item's primary image opens as an image stream, scaled down to a width when asked, and anything else is refused", async () => {
    const sent: string[] = [];
    let type = 'image/jpeg';
    const fetch: FetchLike = async (url) => {
      sent.push(url);
      return new Response(new Uint8Array([0xff, 0xd8]), {
        status: 200,
        headers: { 'content-type': type, 'content-length': '2', 'last-modified': 'x' },
      });
    };
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    const image = await jf.openImage('a1');
    expect(sent[0]).toBe('http://upstream.invalid/Items/a1/Images/Primary');
    expect(image.status).toBe(200);
    expect(image.headers).toEqual({
      'content-type': 'image/jpeg',
      'content-length': '2',
      'last-modified': 'x',
    });
    await image.body.cancel();
    await (await jf.openImage('a1', 512)).body.cancel();
    expect(sent[1]).toBe('http://upstream.invalid/Items/a1/Images/Primary?maxWidth=512');
    type = 'text/html';
    const failure = (await jf.openImage('a1').catch((e: unknown) => e)) as AdapterError;
    expect(failure.kind).toBe('parse');
    expect(failure.message).toContain('GET /Items/a1/Images/Primary');
  });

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

  it('an item asked for with the API key names a user, since the key has none of its own', async () => {
    const { fetch, sent } = fake(album);
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    await jf.getItem('a1', 'u1');
    await jf.getItem('a1');
    expect(sent.map((s) => new URL(s.url).search)).toEqual(['?userId=u1', '']);
  });

  it('the administrator found is the first user whose policy says administrator', async () => {
    const { fetch, sent } = fake([
      { Id: 'u1', Name: 'x', Policy: { IsAdministrator: false } },
      { Id: 'u2', Name: 'y', Policy: { IsAdministrator: true } },
      { Id: 'u3', Name: 'z', Policy: { IsAdministrator: true } },
    ]);
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    expect(await jf.findAdministratorId()).toBe('u2');
    expect(new URL(sent[0]?.url ?? '').pathname).toBe('/Users');
  });

  it('[M3.albums/c] every user’s id, on the recorded user list', async () => {
    const users = recorded('users-list');
    const jf = new JellyfinClient({
      baseUrl: 'http://upstream.invalid',
      token: '<token>',
      fetch: replayFetch([users]),
    });
    const ids = await jf.userIds();
    expect(ids).toEqual((users.response.body as { json: { Id: string }[] }).json.map((u) => u.Id));
    expect(ids.length).toBeGreaterThan(1);
  });

  it('[M3.albums/c] a deleted kept file is reported as a live replacement reported it, as Deleted', async () => {
    const deleted = recorded('media-updated-deleted');
    const live = deleted.request.body as { json: { Updates: { Path: string }[] } };
    const paths = live.json.Updates.map((update) => update.Path);
    const bodies: unknown[] = [];
    const replay = replayFetch([deleted]);
    const jf = new JellyfinClient({
      baseUrl: 'http://upstream.invalid',
      token: '<token>',
      fetch: async (url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return replay(url, init);
      },
    });
    await jf.reportDeleted(paths);
    expect(paths).toEqual([
      '/data/media/Music/Nine Inch Nails/2008 - The Slip/04 - Discipline.opus',
    ]);
    expect(bodies).toEqual([live.json]);
    expect(deleted.response.status).toBe(204);
  });

  it('[M3.albums/c] a person’s state is set with the body a live replacement sent, and its answer parsed', async () => {
    const post = recorded('user-data-post');
    const sent = post.request.body as { json: Record<string, unknown> };
    const answer = post.response.body as { json: Record<string, unknown> };
    const jf = new JellyfinClient({
      baseUrl: 'http://upstream.invalid',
      token: '<token>',
      fetch: replayFetch([post]),
    });
    const itemId = post.request.path.split('/')[2]!;
    const saved = await jf.setUserData(itemId, {
      PlaybackPositionTicks: 0,
      PlayCount: 0,
      Played: false,
      IsFavorite: true,
    });
    expect(sent.json).toEqual({
      PlaybackPositionTicks: 0,
      PlayCount: 0,
      Played: false,
      IsFavorite: true,
    });
    expect(saved.ItemId).toBe(answer.json.ItemId);
    expect(saved.IsFavorite).toBe(true);
  });

  it('[M3.albums/c] the kept track’s and the new track’s state read as a live replacement read them', async () => {
    for (const call of ['user-data-get-kept', 'user-data-get-new']) {
      const get = recorded(call);
      const jf = new JellyfinClient({
        baseUrl: 'http://upstream.invalid',
        token: '<token>',
        fetch: replayFetch([get]),
      });
      const data = await jf.getUserData(get.request.path.split('/')[2]!);
      expect(data.IsFavorite).toBe(call === 'user-data-get-kept');
    }
  });

  it('the server version is read without the key', async () => {
    const { fetch, sent } = fake({ Version: '10.11.11', ServerName: 'x' });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'the-key', fetch });
    expect(await jf.getServerVersion()).toBe('10.11.11');
    expect(sent[0]?.headers.get('authorization')).not.toContain('Token=');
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

  it('a track Jellyfin has no lyrics for answers null; any other refusal fails as its status', async () => {
    let status = 404;
    const fetch: FetchLike = async () =>
      new Response(JSON.stringify({ title: 'Not Found', status }), {
        status,
        headers: { 'content-type': 'application/problem+json; charset=utf-8' },
      });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    expect(await jf.getLyrics('t1')).toBeNull();
    for (status of [400, 401, 500, 503]) {
      const failure = (await jf.getLyrics('t1').catch((e: unknown) => e)) as AdapterError;
      expect(failure).toBeInstanceOf(AdapterError);
      expect([failure.kind, failure.status]).toEqual(['status', status]);
      expect(failure.message).toContain('GET /Audio/t1/Lyrics');
    }
  });

  it('refuses a lyrics answer larger than the lyrics cap instead of reading it whole', async () => {
    const huge = { Lyrics: [{ Text: 'x'.repeat(JELLYFIN_LYRICS_MAX_BYTES), Start: 0 }] };
    const { fetch } = fake(huge);
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    const failure = (await jf.getLyrics('t1').catch((e: unknown) => e)) as AdapterError;
    expect(failure).toBeInstanceOf(AdapterError);
    expect(failure.kind).toBe('parse');
    expect(failure.message).toMatch(/larger than/);
  });

  it('a response that does not match the schema fails as a parse error naming the call', async () => {
    const { fetch } = fake({ Items: 'nope' });
    const jf = new JellyfinClient({ baseUrl: 'http://upstream.invalid', token: 'k', fetch });
    const failure = (await jf.getLibraries().catch((e: unknown) => e)) as AdapterError;
    expect(failure).toBeInstanceOf(AdapterError);
    expect(failure.kind).toBe('parse');
    expect(failure.message).toContain('GET /Library/MediaFolders');
  });
});
