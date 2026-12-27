/** A whole pass over files on disk, with a stand-in Audiobookshelf that remembers what it is told. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HeldEpisode, ListenerProgress } from '../adapters/audiobookshelf/provision.js';
import type { FeedEpisode } from '../adapters/feed/client.js';
import { RESCAN_TIMEOUT_MS } from './drift.js';
import {
  adoptFile,
  DEFAULT_PREFIX,
  dehydrateIfDue,
  isStub,
  readStubState,
  XATTR,
} from './format.js';
import { getxattr, setxattr } from './libc.js';
import { KEEP_FREE_BYTES, type PassOptions, retryAfterMs, runPass } from './pass.js';

const DAY_MS = 24 * 3600 * 1000;
const NOW = Date.UTC(2026, 11, 27);
const SIZE = 300_000;

const held = (n: number, more: Partial<HeldEpisode> = {}): HeldEpisode => ({
  id: `e${n}`,
  title: `Episode ${n}`,
  tagTitle: null,
  enclosureUrl: `https://cdn.invalid/${n}.mp3`,
  pubDate: null,
  publishedAt: NOW - (100 - n) * DAY_MS,
  duration: 3600,
  filename: `Episode ${n}.mp3`,
  path: `/data/Show/Episode ${n}.mp3`,
  size: SIZE,
  ...more,
});
const played = (n: number, more: Partial<ListenerProgress> = {}): ListenerProgress => ({
  userId: 'sofia',
  episodeId: `e${n}`,
  isFinished: true,
  currentTime: 3600,
  updatedAt: NOW - DAY_MS,
  ...more,
});

const item = (title: string): FeedEpisode => ({
  title,
  guid: null,
  description: 'About it',
  enclosureUrl: 'https://cdn.invalid/fresh.mp3',
  enclosureLength: SIZE,
  enclosureType: 'audio/mpeg',
  duration: 3600,
  publishedAt: NOW,
});

let media: string;
let folder: string;
let control: string;
let logs: string[];
let told: string[];
beforeEach(() => {
  media = mkdtempSync(join(tmpdir(), 'auralis-stubs-pass-'));
  folder = join(media, 'Show');
  control = join(media, 'control');
  mkdirSync(folder);
  mkdirSync(control);
  logs = [];
  told = [];
});
afterEach(() => rmSync(media, { recursive: true, force: true }));

const file = (n: number) => join(folder, `Episode ${n}.mp3`);
/** An episode whole on disk for so many days. */
const whole = (n: number, days = 8): string => {
  writeFileSync(file(n), Buffer.alloc(SIZE, 7));
  const at = (NOW - days * DAY_MS) / 1000;
  utimesSync(file(n), at, at);
  adoptFile(file(n), `https://cdn.invalid/${n}.mp3`, { now: at * 1000 });
  return file(n);
};
const stub = (n: number): string => {
  writeFileSync(file(n), Buffer.alloc(DEFAULT_PREFIX, 7));
  truncateSync(file(n), SIZE);
  setxattr(file(n), XATTR.url, `https://cdn.invalid/${n}.mp3`);
  setxattr(file(n), XATTR.length, String(SIZE));
  return file(n);
};

const options = ({
  episodes = [] as HeldEpisode[],
  feed = [] as FeedEpisode[],
  progress = async (): Promise<ListenerProgress[]> => [],
  ...more
}: Partial<PassOptions> & {
  episodes?: HeldEpisode[];
  feed?: FeedEpisode[];
  progress?: () => Promise<ListenerProgress[]>;
} = {}): PassOptions => ({
  abs: {
    podcastShows: async () => [
      { id: 'show', title: 'Show', path: '/data/Show', feedUrl: 'https://feeds.invalid/show' },
    ],
    showEpisodes: async () => episodes,
    scanItem: async (id) => void told.push(`scan ${id}`),
    fillEpisode: async (_, id) => void told.push(`fill ${id}`),
    listenerProgress: progress,
  },
  readFeed: async () => ({ title: 'Show', order: null, episodes: feed }),
  rangeGet: async () => ({
    status: 206,
    contentRange: `bytes 0-1/${SIZE}`,
    body: Buffer.concat([Buffer.from('ID3 Info'), Buffer.alloc(1000, 1)]),
  }),
  absRoot: '/data',
  mediaRoot: media,
  pauseMarker: join(control, 'pause-hydration'),
  stuckFile: join(control, 'drift-stuck.json'),
  failedFile: join(control, 'prefetch-failed.json'),
  freeSpace: () => 100 * 1024 ** 3,
  dehydrate: ({ path, progress: rows }) => dehydrateIfDue(path, { now: NOW, progress: rows }),
  // As the sidecar answers the read of a stub: once it is whole.
  readFirst: async (path) => {
    told.push(`read ${path.slice(folder.length + 1)}`);
    setxattr(path, XATTR.url, '');
    rmSync(path);
    writeFileSync(path, Buffer.alloc(SIZE, 7));
  },
  log: (line) => logs.push(line),
  sleep: async () => {},
  now: () => NOW,
  ...more,
});

describe('[M3.stubs/b] a pass returns a played file to a stub after 7 days', () => {
  it('[M3.stubs/b] frees one whole 8 days, and leaves one whole 6, one kept and one somebody is in', async () => {
    whole(1);
    whole(2, 6);
    setxattr(whole(3), XATTR.keep, '1');
    whole(4);
    const result = await runPass(
      options({
        // Two episodes of one file: progress on either counts.
        episodes: [
          held(1),
          held(2),
          held(3),
          held(4),
          held(5, { path: '/data/Show/Episode 4.mp3' }),
        ],
        progress: async () => [
          played(1),
          played(5, { isFinished: false, currentTime: 60, userId: 'other' }),
        ],
      }),
    );
    expect(result.dehydrated).toBe(1);
    expect([1, 2, 3, 4].map((n) => isStub(file(n)))).toEqual([true, false, false, false]);
    expect(statSync(file(1)).blocks * 512).toBeLessThan(SIZE);
  });

  it('[M3.stubs/b] leaves whole one no episode names, and finds one whose name is written another way', async () => {
    const accented = join(folder, 'Café.mp3'.normalize('NFD'));
    whole(1);
    whole(2);
    renameSync(file(2), accented);
    const listened = { ...held(2), path: '/data/Show/Café.mp3'.normalize('NFC') };
    const run = (rows: ListenerProgress[]) =>
      runPass(
        options({ episodes: [held(1, { path: null }), listened], progress: async () => rows }),
      );
    expect((await run([played(2, { isFinished: false, currentTime: 60 })])).dehydrated).toBe(0);
    expect((await run([])).dehydrated).toBe(1);
    expect(isStub(accented)).toBe(true);
    expect(isStub(file(1))).toBe(false);
  });

  it('[M3.stubs/b] leaves whole one that is next for somebody, and all of them while hydration is off', async () => {
    for (const n of [1, 2, 9]) whole(n);
    const all = {
      episodes: [held(1), held(2), held(9)],
      progress: async () => [played(1), played(9)],
    };
    const off = await runPass(options({ ...all, passive: true }));
    expect(off).toMatchObject({ dehydrated: 0, prefetched: 0 });
    // 1 and 9 are finished; 2 comes after 1, and is the newest unfinished.
    await runPass(options(all));
    expect([1, 2, 9].map((n) => isStub(file(n)))).toEqual([true, false, true]);
    expect(told).toEqual([]);
  });

  it('[M3.stubs/b] counts the 7 days of a file it adopts from then, however old the file is', async () => {
    writeFileSync(file(1), Buffer.alloc(SIZE, 7));
    utimesSync(file(1), 1_600_000_000, 1_600_000_000);
    const url = held(1).enclosureUrl!;
    const feed = [{ ...item('Episode 1'), enclosureUrl: url }];
    const pass = (now: number) =>
      runPass(options({ episodes: [held(1)], feed, now: () => now, dehydrate: at(now) }));
    const at =
      (now: number): PassOptions['dehydrate'] =>
      ({ path, progress }) =>
        dehydrateIfDue(path, { now, progress });
    expect(await pass(NOW)).toMatchObject({ job: { adopted: 1 }, dehydrated: 0 });
    expect((await pass(NOW + 6 * DAY_MS)).dehydrated).toBe(0);
    expect((await pass(NOW + 7 * DAY_MS)).dehydrated).toBe(1);
  });

  it('[M3.stubs/b] frees and reads ahead nothing when progress cannot be read', async () => {
    whole(1);
    stub(2);
    const result = await runPass(
      options({
        episodes: [held(1), held(2)],
        progress: async () => {
          throw new Error('GET api/users answered 500');
        },
      }),
    );
    expect(result).toMatchObject({ dehydrated: 0, prefetched: 0 });
    expect(isStub(file(1))).toBe(false);
    expect(told).toEqual([]);
  });
});

describe('[M3.stubs/b] a pass fills what people are about to reach', () => {
  it('[M3.stubs/b] the next ones from the last played, and the newest, for whoever listened within 14 days', async () => {
    const all = Array.from({ length: 10 }, (_, i) => i + 1);
    for (const n of all) stub(n);
    await runPass(
      options({
        episodes: all.map((n) => held(n)),
        progress: async () => [
          played(2, { updatedAt: NOW - 3 * DAY_MS }),
          played(3),
          played(5),
          played(8, { userId: 'lapsed', updatedAt: NOW - 15 * DAY_MS }),
        ],
      }),
    );
    // From 3 or 5, whichever is met first of the two played last: unfinished alone.
    expect(told).toEqual(['4', '6', '7', '8', '10'].map((n) => `read Episode ${n}.mp3`));
  });
});

describe('[M3.stubs/b] reading ahead', () => {
  const next = (more: Partial<PassOptions> = {}) =>
    runPass(options({ episodes: [held(1), held(2)], progress: async () => [played(1)], ...more }));

  it('[M3.stubs/b] waits longer after each failure, a week at most, and forgets them once it works', async () => {
    whole(1, 1);
    stub(2);
    let clock = NOW;
    let tries = 0;
    const failing = { now: () => clock, readFirst: async () => void (tries += 1) };
    const triedAt: number[] = [];
    for (let hour = 0; hour < 24; hour += 1) {
      const before = tries;
      await next(failing);
      if (tries > before) triedAt.push(hour);
      clock += 3600_000;
    }
    expect(triedAt).toEqual([0, 2, 6, 14]);
    expect(retryAfterMs(50)).toBe(7 * DAY_MS);
    clock += 7 * DAY_MS;
    expect((await next({ now: () => clock })).prefetched).toBe(1);
    expect(JSON.parse(readFileSync(join(control, 'prefetch-failed.json'), 'utf8'))).toEqual({});
  });

  it('[M3.stubs/b] stops before the media disk is full', async () => {
    whole(1, 1);
    stub(2);
    expect((await next({ freeSpace: () => KEEP_FREE_BYTES + SIZE - 1 })).prefetched).toBe(0);
    expect((await next({ freeSpace: () => KEEP_FREE_BYTES + SIZE })).prefetched).toBe(1);
  });
});

describe('[M3.stubs/b] a file that changed size since it was probed', () => {
  it('[M3.stubs/b] has its show scanned once, hydration held back until Audiobookshelf knows it', async () => {
    whole(1, 1);
    const episodes = [held(1, { size: 99 })];
    const marker = join(control, 'pause-hydration');
    const waits: boolean[] = [];
    const result = await runPass(
      options({
        episodes,
        sleep: async () => {
          waits.push(existsSync(marker));
          episodes[0] = held(1);
        },
      }),
    );
    expect(result.drifted).toBe(1);
    expect(told).toEqual(['scan show']);
    expect(waits.length).toBeGreaterThan(1);
    expect(waits.every(Boolean)).toBe(true);
    expect(existsSync(marker)).toBe(false);
    expect(readdirSync(control)).toEqual([]);
  });

  it('[M3.stubs/b] is left alone after 15 minutes unprobed, until its size changes', async () => {
    whole(1, 1);
    let clock = NOW;
    const again = () =>
      runPass(
        options({
          episodes: [held(1, { size: 99 })],
          now: () => clock,
          sleep: async (ms) => void (clock += ms),
        }),
      );
    await again();
    expect(clock - NOW).toBeGreaterThan(RESCAN_TIMEOUT_MS);
    expect(JSON.parse(readFileSync(join(control, 'drift-stuck.json'), 'utf8'))).toEqual({
      [file(1)]: SIZE,
    });
    await again();
    expect(told).toEqual(['scan show']);
    truncateSync(file(1), SIZE + 5);
    await again();
    expect(told).toEqual(['scan show', 'scan show']);
  });
});

describe('[M3.stubs/b] a pass', () => {
  const fresh = item('Fresh');
  const everything = () => ({
    feed: [fresh, { ...fresh, title: 'Named', enclosureUrl: 'https://cdn.invalid/3.mp3' }],
    episodes: [
      held(1),
      held(2, { size: 99 }),
      held(3, {
        filename: 'Named.mp3',
        path: null,
        title: 'RAW',
        tagTitle: 'RAW',
        enclosureUrl: null,
      }),
      held(4),
    ],
    progress: async () => [played(1)],
  });
  const prepare = () => {
    whole(1);
    whole(2, 1);
    stub(4);
    writeFileSync(join(folder, 'Named.mp3'), Buffer.alloc(SIZE, 7));
    utimesSync(join(folder, 'Named.mp3'), 1_700_000_000, 1_700_000_000);
  };

  it('[M3.stubs/b] run dry says what it would do, and changes nothing', async () => {
    prepare();
    const state = () =>
      readdirSync(folder).map((name) => {
        const st = statSync(join(folder, name), { bigint: true });
        return [name, st.size, st.mtimeNs, st.ctimeNs, st.blocks];
      });
    const before = state();
    const result = await runPass(options({ ...everything(), dryRun: true }));
    expect(state()).toEqual(before);
    expect(told).toEqual([]);
    expect(readdirSync(control)).toEqual([]);
    expect(result).toMatchObject({
      job: { written: 1, adopted: 1 },
      drifted: 1,
      filled: 1,
      dehydrated: 1,
      prefetched: 1,
    });
  });

  it('[M3.stubs/b] for one new show stubs and fills in, and leaves the rest to the hour', async () => {
    prepare();
    await runPass(options(everything()), { onlyItem: 'show' });
    expect(isStub(join(folder, 'Fresh.mp3'))).toBe(true);
    expect(told).toEqual(['scan show', 'fill e3']);
    expect(readStubState(file(1)).kind).toBe('hydrated');
    expect(getxattr(file(4), XATTR.url)).not.toBeNull();
  });
});
