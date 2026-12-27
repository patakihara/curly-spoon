/** [M4.reco/a]: history exports of the shape Spotify and YouTube give, every play in them invented. */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { type Db, openDatabase } from '../store/connection.js';
import {
  heardBefore,
  importedPlays,
  importedYears,
  importPlays,
  listPlayImports,
  rememberSong,
  removePlayImport,
  songKey,
} from '../store/importedPlays.js';
import { upsertUser } from '../store/users.js';
import { readSpotify, readYoutube, UnknownExport } from './exports.js';

const id = (letter: string) => letter.repeat(22);
const row = (more: Record<string, unknown> = {}) => ({
  ts: '2026-08-01T10:00:00Z',
  platform: 'android',
  ms_played: 200_000,
  master_metadata_track_name: 'Paper Lanterns',
  master_metadata_album_artist_name: 'The Invented',
  master_metadata_album_album_name: 'Made Up',
  spotify_track_uri: `spotify:track:${id('a')}`,
  spotify_episode_uri: null,
  skipped: false,
  incognito_mode: false,
  ...more,
});
const spotify = (...rows: unknown[]) => JSON.stringify(rows);

const cell = (header: string, watched: string) =>
  `<div class="outer-cell mdl-cell"><div class="mdl-grid"><div class="header-cell"><p class="mdl-typography--title">${header}<br></p></div><div class="content-cell">${watched}<br></div></div></div>`;
const song = cell(
  'YouTube Music',
  'Watched <a href="https://music.youtube.com/watch?v=abcdefghijk">Rain &amp; Shine</a><br><a href="https://www.youtube.com/channel/UCx">Nobody Real - Topic</a><br>5 Jul 2020, 13:00:00 EEST',
);
const video = cell(
  'YouTube',
  'Watched <a href="https://www.youtube.com/watch?v=lmnopqrstuv">How to fold a map</a><br><a href="https://www.youtube.com/channel/UCy">Maps</a><br>5 Jul 2020, 14:00:00 EEST',
);

function person(db: Db) {
  return upsertUser(db, { username: 'sam', role: 'member' }).id;
}

describe('[M4.reco] history exports', () => {
  it('[M4.reco/a] every song Spotify played is read, and nothing else', () => {
    const { plays, left } = readSpotify(
      spotify(
        row(),
        row({ ts: '2026-08-01T10:04:00Z', skipped: true }),
        row({ incognito_mode: true }),
        row({ incognito_mode: null }),
        row({ spotify_track_uri: null, master_metadata_track_name: null }),
      ),
    );
    expect(plays).toEqual([
      {
        trackId: id('a'),
        title: 'Paper Lanterns',
        artist: 'The Invented',
        album: 'Made Up',
        at: Date.UTC(2026, 7, 1, 10),
        playedMs: 200_000,
        skipped: false,
      },
      expect.objectContaining({ skipped: true }),
    ]);
    expect(left).toEqual({ private: 2, 'not a song': 1 });
  });

  it('[M4.reco/a] an export that does not mark private sessions is refused', () => {
    const year = [{ endTime: '2026-08-01 10:00', artistName: 'A', trackName: 'B', msPlayed: 1 }];
    expect(() => readSpotify(JSON.stringify(year))).toThrow(UnknownExport);
    expect(() => readSpotify('no json')).toThrow(UnknownExport);
    expect(() => readYoutube('<html></html>')).toThrow(UnknownExport);
  });

  it('[M4.reco/a] YouTube Music’s songs are read with their artist and moment, and no video is', () => {
    expect(readYoutube(`<html><body>${song}${video}</body></html>`)).toEqual({
      plays: [
        {
          trackId: 'abcdefghijk',
          title: 'Rain & Shine',
          artist: 'Nobody Real',
          at: Date.UTC(2020, 6, 5, 10),
          playedMs: null,
          skipped: false,
        },
      ],
      left: { 'a video': 1 },
    });
  });

  it('[M4.reco/a] a second import adds nothing, and an import goes out whole', () => {
    const db = openDatabase(':memory:');
    const userId = person(db);
    const { plays } = readSpotify(spotify(row(), row({ ts: '2025-01-01T00:00:00Z' })));
    const from = { userId, source: 'spotify', label: 'one', at: 5 } as const;
    const first = importPlays(db, from, plays);
    expect(first).toMatchObject({ plays: 2 });
    expect(importPlays(db, from, plays)).toBeNull();
    const youtube = importPlays(db, { ...from, source: 'youtube' }, readYoutube(song).plays);
    expect(listPlayImports(db).map((one) => [one.source, one.plays])).toEqual([
      ['spotify', 2],
      ['youtube', 1],
    ]);
    expect(importedYears(db, userId)).toEqual([
      { source: 'spotify', year: '2025', plays: 1 },
      { source: 'spotify', year: '2026', plays: 1 },
      { source: 'youtube', year: '2020', plays: 1 },
    ]);
    const heard = heardBefore(db, userId);
    expect(heard({ id: 'x', title: 'paper lanterns', artist: 'THE INVENTED' })).toBe(true);
    expect(heard({ id: 'abcdefghijk', title: 'Another name', artist: 'x' })).toBe(true);
    expect(heard({ id: 'x', title: 'Unheard', artist: 'The Invented' })).toBe(false);

    rememberSong(db, songKey('Paper Lanterns', 'The Invented'), null, 0);
    expect(removePlayImport(db, first!.id)).toBe(true);
    expect(db.prepare('SELECT count(*) AS n FROM imported_songs').get()).toEqual({ n: 0 });
    expect(removePlayImport(db, first!.id)).toBe(false);
    expect(importedPlays(db, userId, 0).map(({ source }) => source)).toEqual(['youtube']);
    expect(listPlayImports(db)).toHaveLength(1);
    expect(youtube).not.toBeNull();
  });

  it('[M4.reco/f] no export is in the repo, and none can be added', () => {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
    const root = git('rev-parse', '--show-toplevel').trim();
    const names = ['Streaming_History_Audio_2020.json', 'watch-history.html', 'watch-history.json'];
    const tracked = git('-C', root, 'ls-files').split('\n');
    expect(tracked.filter((path) => /Streaming_History_|watch-history\./.test(path))).toEqual([]);
    expect(
      git('-C', root, 'check-ignore', ...names)
        .trim()
        .split('\n'),
    ).toEqual(names);
  });
});
