/** When a pass runs, what asks for one, and the settings it reads. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEW_EPISODES_FILE, tellStubs } from '../youtube/index.js';
import { processIn, takeTurn } from './oneAtATime.js';
import { startPass } from './passProcess.js';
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

  it('[M3.stubs/b] for each show asked for, though one before it fails', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-27T12:00:00Z') });
    const runs: (string | undefined)[] = [];
    const logs: string[] = [];
    const stop = schedulePasses({
      take: () => ({ all: false, items: runs.length === 0 ? ['a', 'b', 'c'] : [] }),
      run: async (item) => {
        runs.push(item);
        if (item === 'a') throw new Error('the pass ended with 1');
      },
      log: (line) => logs.push(line),
    });
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS * 2);
    stop();
    expect(runs).toEqual(['a', 'b', 'c']);
    expect(logs).toEqual(['stubs: a pass failed: Error: the pass ended with 1']);
  });

  it('[M3.stubs/b] once another, started by hand, has ended, and never waits for one that was killed', async () => {
    const lock = join(dir, 'pass.pid');
    let running = true;
    writeFileSync(lock, '4242\n');
    const waits: number[] = [];
    const giveUp = await takeTurn(lock, {
      isRunning: (pid) => pid === 4242 && running,
      sleep: async (ms) => {
        waits.push(ms);
        running = waits.length < 3;
      },
      log: () => {},
    });
    expect(waits).toHaveLength(3);
    expect(processIn(lock)).toBe(process.pid);
    giveUp();
    expect(existsSync(lock)).toBe(false);
  });

  it('[M3.stubs/b] when a followed channel lists new episodes', async () => {
    await tellStubs(dir);
    expect(takeRequests(join(dir, REQUESTS_FOLDER), () => {})).toEqual({ all: true, items: [] });
    // The host's own stubs watch this one until Auralis's take over.
    expect(existsSync(join(dir, NEW_EPISODES_FILE))).toBe(true);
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

describe('[M3.stubs/b] a pass in its own process', () => {
  it('[M3.stubs/b] is told of a file that could not be freed, and the sidecar goes on', async () => {
    const script = join(dir, 'pass.mjs');
    writeFileSync(
      script,
      `process.on('message', ({ n, error }) => process.exit(n === 7 && /gone/.test(error) ? 0 : 3));
       process.send({ n: 7, file: { path: '/gone.mp3', progress: [] } });`,
    );
    const { ended } = startPass(script, () => {
      throw new Error('it is gone');
    });
    await expect(ended).resolves.toBeUndefined();
  });

  it('[M3.stubs/b] that fails says so', async () => {
    const script = join(dir, 'pass.mjs');
    writeFileSync(script, 'process.exit(1);');
    const { ended } = startPass(script, async () => 'dehydrated');
    await expect(ended).rejects.toThrow('the pass ended with 1');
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
