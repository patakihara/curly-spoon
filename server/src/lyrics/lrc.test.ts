import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recordingSchema } from '../../record/http/recording.js';
import { lrclibRecordSchema } from '../adapters/lrclib/schemas.js';
import { parseLrc } from './lrc.js';

function recordedLrclib(call: string) {
  const file = fileURLToPath(
    new URL(`../adapters/lrclib/recordings/${call}.json`, import.meta.url),
  );
  const body = recordingSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).response.body;
  if (body === null || !('json' in body)) throw new Error(call);
  return lrclibRecordSchema.parse(body.json);
}

describe('reading LRC', () => {
  it("gives LRCLIB's recorded synced lyrics as lines timed in seconds, in order", () => {
    const { syncedLyrics } = recordedLrclib('lrclib-get-synced');
    expect(parseLrc(syncedLyrics!)).toEqual([
      { start: 32.19, text: 'Like the legend of the phoenix, huh' },
      { start: 36.22, text: 'Our ends were beginnings' },
      { start: 40.43, text: 'What keeps the planet spinning? Ah' },
      { start: 44.68, text: 'The force from the beginning' },
    ]);
  });

  it('sings a line with several time tags at each of them, by start', () => {
    expect(parseLrc('[00:10.00][00:30.00] chorus\n[00:20.00] verse')).toEqual([
      { start: 10, text: 'chorus' },
      { start: 20, text: 'verse' },
      { start: 30, text: 'chorus' },
    ]);
  });

  it('drops metadata and untimed lines, and keeps an empty timed line as a break', () => {
    const lrc =
      '[ar:Someone]\n[length:03:20]\n[00:01.00] sung\n[00:05.00]\nstray text\n[00:09.00] again';
    expect(parseLrc(lrc)).toEqual([
      { start: 1, text: 'sung' },
      { start: 5, text: '' },
      { start: 9, text: 'again' },
    ]);
  });

  it('makes every line earlier by a positive offset in milliseconds, never before 0', () => {
    expect(parseLrc('[offset:+1500]\n[00:01.00] a\n[00:03.00] b')).toEqual([
      { start: 0, text: 'a' },
      { start: 1.5, text: 'b' },
    ]);
    expect(parseLrc('[offset:-250]\n[00:01.00] a')).toEqual([{ start: 1.25, text: 'a' }]);
  });
});
