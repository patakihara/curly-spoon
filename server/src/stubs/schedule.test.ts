/** When a pass runs, what asks for one, and the settings it reads. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rangeGet } from './rangeGet.js';
import { askForPass, REQUESTS_FOLDER, takeRequests } from './requests.js';
import { LOOK_EVERY_MS, nextHalfPast, schedulePasses } from './schedule.js';
import { stubsSettings } from './settings.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'auralis-stubs-schedule-'));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe('[M3.stubs/b] a pass runs', () => {
  it('[M3.stubs/b] at half past each hour', () => {
    const at = (time: string) => Date.parse(`2026-12-27T${time}Z`);
    expect(nextHalfPast(at('12:20:00'))).toBe(at('12:30:00'));
    expect(nextHalfPast(at('12:30:00'))).toBe(at('13:30:00'));
    expect(nextHalfPast(at('12:59:59'))).toBe(at('13:30:00'));
  });

  it('[M3.stubs/b] within seconds of being asked, for one show or all, one at a time, and hourly', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-27T12:00:00Z') });
    const runs: string[] = [];
    let finish: () => void = () => {};
    const folder = join(dir, REQUESTS_FOLDER);
    const stop = schedulePasses({
      take: () => takeRequests(folder, () => {}),
      run: (item) => {
        runs.push(item ?? 'all');
        return new Promise((done) => (finish = done));
      },
      log: () => {},
    });
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    expect(runs).toEqual([]);

    await askForPass(dir, 'show-1');
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    expect(runs).toEqual(['show-1']);
    expect(readdirSync(folder)).toEqual([]);

    // Asked for while one runs: it waits, and one over every show covers the one by name.
    await askForPass(dir);
    await askForPass(dir, 'show-2');
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS * 3);
    expect(runs).toEqual(['show-1']);
    finish();
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    expect(runs).toEqual(['show-1', 'all']);
    finish();
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(runs).toEqual(['show-1', 'all', 'all']);
    stop();
  });

  it('[M3.stubs/b] for no other file in the folder, nor for one that cannot be taken away', async () => {
    writeFileSync(join(dir, 'notes'), '');
    writeFileSync(join(dir, 'run-item-..'), '');
    mkdirSync(join(dir, 'run-all'));
    expect(takeRequests(dir, () => {})).toEqual({ all: false, items: [] });
    expect(existsSync(join(dir, 'notes'))).toBe(true);
    expect(takeRequests(join(dir, 'missing'), () => {})).toEqual({ all: false, items: [] });
    await expect(askForPass(dir, '../run-all')).rejects.toThrow('not an item id');
  });
});

describe('[M3.stubs/b] the settings', () => {
  it('[M3.stubs/b] name the shows back from Patreon, by day, and refuse what they cannot read', () => {
    const day = Date.UTC(2026, 11, 11);
    const read = (text: string) => stubsSettings({ STUBS_BACK_FROM_PATREON: text }).backFromPatreon;
    expect([...read('a-1=2026-12-11, b=2026-12-11')]).toEqual([
      ['a-1', day],
      ['b', day],
    ]);
    expect(() => read('a-1')).toThrow('STUBS_BACK_FROM_PATREON');
    expect(stubsSettings({ STUBS_DRY_RUN: '0' }).dryRun).toBe(false);
    expect(stubsSettings({ STUBS_DRY_RUN: '1' }).dryRun).toBe(true);
    expect(stubsSettings({ ABS_URL: 'http://abs' }).abs).toBeNull();
  });
});

describe('[M3.stubs/a] the start of an enclosure', () => {
  it('[M3.stubs/a] is read no further than asked, and its length is known, from a host that ignores the range', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (to) => {
        sent += 1000;
        to.enqueue(new Uint8Array(1000));
      },
    });
    const get = rangeGet(
      async () => new Response(endless, { headers: { 'content-length': '5000000' } }),
    );
    const { body, contentRange } = await get('https://cdn.invalid/a.mp3', 4095);
    expect(body.byteLength).toBe(4096);
    expect(contentRange).toBe('bytes 0-4095/5000000');
    expect(sent).toBeLessThan(10_000);
  });
});
