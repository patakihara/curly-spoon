/** : history exports of the shape Spotify and YouTube give, every play in them invented. */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { readSpotify, readYoutube, UnknownExport } from './exports.js';

describe('history exports', () => {
  it('an export that does not mark private sessions is refused', () => {
    const year = [{ endTime: '2026-08-01 10:00', artistName: 'A', trackName: 'B', msPlayed: 1 }];
    expect(() => readSpotify(JSON.stringify(year))).toThrow(UnknownExport);
    expect(() => readSpotify('no json')).toThrow(UnknownExport);
    expect(() => readYoutube('<html></html>')).toThrow(UnknownExport);
  });

  it('no export is in the repo, and none can be added', () => {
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
