/** What the job never does to a file that is somebody's: replace it, or tag it as an episode it is not. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HeldEpisode } from '../adapters/audiobookshelf/provision.js';
import type { FeedEpisode } from '../adapters/feed/client.js';
import { DEFAULT_PREFIX, readStubState, writeStub, XATTR } from './format.js';
import { type JobOptions, PROBES_SETTLE_MS, runStubJob } from './job.js';
import { getxattr } from './libc.js';

const DAY = Date.UTC(2026, 11, 1);
const NOW = Date.UTC(2026, 11, 27);
const PUBLIC = 'https://feeds.invalid/show';
const PATREON = 'https://www.patreon.com/rss/show/SECRETTOKEN';
const audio = Buffer.concat([Buffer.from('ID3 Info'), Buffer.alloc(DEFAULT_PREFIX, 1)]);

const item = (title: string, more: Partial<FeedEpisode> = {}): FeedEpisode => ({
  title,
  guid: null,
  description: null,
  enclosureUrl: `https://cdn.invalid/${encodeURIComponent(title)}.mp3`,
  enclosureLength: 5000,
  enclosureType: 'audio/mpeg',
  duration: 3600,
  publishedAt: DAY,
  ...more,
});
const heldAs = (filename: string, more: Partial<HeldEpisode> = {}): HeldEpisode => ({
  id: filename,
  title: filename.replace(/\.mp3$/, ''),
  tagTitle: null,
  enclosureUrl: null,
  publishedAt: null,
  path: null,
  size: null,
  pubDate: null,
  duration: 3600,
  filename,
  ...more,
});

let media: string;
let folder: string;
let marker: string;
let logs: string[];
beforeEach(() => {
  media = mkdtempSync(join(tmpdir(), 'auralis-stubs-own-'));
  folder = join(media, 'Show');
  marker = join(media, 'control', 'pause-hydration');
  mkdirSync(folder);
  logs = [];
});
afterEach(() => rmSync(media, { recursive: true, force: true }));

const own = (name: string, { size = 5000, at = DAY } = {}): string => {
  const path = join(folder, name);
  writeFileSync(path, Buffer.alloc(size, 7));
  utimesSync(path, at / 1000, at / 1000);
  return path;
};

const run = (
  episodes: FeedEpisode[],
  {
    feedUrl = PUBLIC,
    held = [] as HeldEpisode[],
    ...more
  }: Partial<JobOptions> & {
    feedUrl?: string;
    held?: HeldEpisode[];
  } = {},
) =>
  runStubJob({
    abs: {
      podcastShows: async () => [{ id: 'show', title: 'Show', path: '/data/Show', feedUrl }],
      showEpisodes: async () => held,
      scanItem: async () => {},
    },
    readFeed: async () => ({ title: 'Show', order: null, episodes }),
    rangeGet: async () => ({ status: 206, contentRange: 'bytes 0-1/900000', body: audio }),
    absRoot: '/data',
    mediaRoot: media,
    pauseMarker: marker,
    log: (line) => logs.push(line),
    sleep: async () => {},
    now: () => NOW,
    ...more,
  });

describe('[M3.stubs/a] a file that is already somebody’s', () => {
  it('and comes while the enclosure is read is never replaced, and nothing is left beside it', async () => {
    const result = await run([item('One')], {
      rangeGet: async () => {
        own('One.mp3');
        return { status: 206, contentRange: 'bytes 0-1/900000', body: audio };
      },
    });
    expect(result.written).toBe(0);
    expect(readFileSync(join(folder, 'One.mp3'))).toEqual(Buffer.alloc(5000, 7));
    expect(readdirSync(folder)).toEqual(['One.mp3']);
    expect(logs.join('\n')).toContain('came as a file meanwhile');
  });

  it('is left alone while it may still be coming in, then adopted', async () => {
    const path = own('One.mp3', { at: NOW - 60_000 });
    expect((await run([item('One')])).adopted).toBe(0);
    expect(readStubState(path).kind).toBe('plain');
    expect((await run([item('One')], { now: () => NOW + 3600_000 })).adopted).toBe(1);
    expect(getxattr(path, XATTR.keep)).toBeNull();
  });

  it.each([
    ['back from Patreon', PUBLIC, new Map([['show', DAY]])],
    ['on a Patreon feed', PATREON, undefined],
  ])('is kept whole for good when its show is %s', async (_, feedUrl, backFromPatreon) => {
    const path = own('One.mp3');
    const result = await run([item('One')], {
      feedUrl,
      ...(backFromPatreon ? { backFromPatreon } : {}),
    });
    expect(result.adopted).toBe(1);
    expect(getxattr(path, XATTR.keep)).toBe('1');
  });

  it('is not adopted when two items share its name, whichever it is', async () => {
    const path = own('Q&A.mp3');
    const two = [item('Q&A'), item('Q&A', { enclosureUrl: 'https://cdn.invalid/2.mp3' })];
    expect((await run(two)).adopted).toBe(0);
    expect(readStubState(path).kind).toBe('plain');
  });

  it('is not adopted as a newer episode of its title, by its length, date or address', async () => {
    const path = own('Q&A.mp3', { size: 7000 });
    const newer = [item('Q&A')];
    for (const known of [
      { duration: 1800 },
      { duration: null },
      { pubDate: '2019' },
      { enclosureUrl: 'https://cdn.invalid/old.mp3' },
    ]) {
      expect((await run(newer, { held: [heldAs('Q&A.mp3', known)] })).adopted, `${known}`).toBe(0);
    }
    // Audiobookshelf can find an old file's new address and date by its title alone.
    const { enclosureUrl } = newer[0]!;
    const byTitle = { enclosureUrl, pubDate: new Date(DAY).toUTCString(), duration: 1800 };
    expect((await run(newer, { held: [heldAs('Q&A.mp3', byTitle)] })).adopted).toBe(0);
    const older = { enclosureUrl, pubDate: '2019' };
    expect((await run(newer, { held: [heldAs('Q&A.mp3', older)] })).adopted).toBe(0);
    expect(readStubState(path).kind).toBe('plain');
    const same = [heldAs('Q&A.mp3', { enclosureUrl: newer[0]!.enclosureUrl })];
    expect((await run(newer, { held: same })).adopted).toBe(1);
  });
});

describe('[M3.stubs/a] a show back from Patreon', () => {
  it('gets the public copy of an episode held only as a stub of Patreon’s, and not of one held whole', async () => {
    for (const title of ['Erie (AD-FREE)', 'Lochner (AD-FREE)']) {
      await writeStub({
        path: join(folder, `${title}.mp3`),
        url: title.startsWith('Erie')
          ? 'https://www.patreon.com/media-u/token/1.mp3'
          : 'https://cdn.invalid/lochner.mp3',
        declaredLength: null,
        rangeGet: async () => ({ status: 206, contentRange: 'bytes 0-1/900000', body: audio }),
      });
    }
    const result = await run([item('Erie'), item('Lochner')], {
      backFromPatreon: new Map([['show', DAY + 1]]),
      held: [heldAs('Erie (AD-FREE).mp3'), heldAs('Lochner (AD-FREE).mp3')],
    });
    expect(result).toMatchObject({ written: 1, skippedDuplicate: 1 });
    expect(existsSync(join(folder, 'Erie.mp3'))).toBe(true);
  });
});

describe('[M3.stubs/a] a dead stub with the public file’s own name', () => {
  const dead = async () => {
    const path = join(folder, 'Erie.mp3');
    await writeStub({
      path,
      url: 'https://www.patreon.com/media-u/token/1.mp3',
      declaredLength: null,
      rangeGet: async () => ({ status: 206, contentRange: 'bytes 0-1/900000', body: audio }),
    });
    return path;
  };
  const back = { backFromPatreon: new Map([['show', DAY - 1]]), held: [heldAs('Erie.mp3')] };

  it('gives way to the public copy in place, and only on a show back from Patreon', async () => {
    const path = await dead();
    expect((await run([item('Erie')], { held: back.held })).written).toBe(0);
    expect((await run([item('Erie')], back)).written).toBe(1);
    expect(readStubState(path)).toMatchObject({ url: item('Erie').enclosureUrl });
    expect(readdirSync(folder)).toEqual(['Erie.mp3']);
  });

  it('does not give way to a preview, nor when the public copy cannot be read', async () => {
    const path = await dead();
    expect((await run([item('Erie', { duration: 300 })], back)).written).toBe(0);
    const failing = { ...back, rangeGet: async () => Promise.reject(new Error('gone')) };
    expect((await run([item('Erie')], failing)).written).toBe(0);
    expect(readStubState(path)).toMatchObject({ url: expect.stringContaining('patreon.com') });
  });
});

describe('[M3.stubs/a] the pause marker', () => {
  it('stands for a minute after the last scan was asked for', async () => {
    const events: string[] = [];
    const isUp = () => (existsSync(marker) ? 'up' : 'down');
    await run([item('One')], {
      abs: {
        podcastShows: async () => [
          { id: 'show', title: 'Show', path: '/data/Show', feedUrl: PUBLIC },
        ],
        showEpisodes: async () => [],
        scanItem: async () => void events.push(`scan ${isUp()}`),
      },
      sleep: async (ms) => void events.push(`wait ${ms} ${isUp()}`),
    });
    expect(events.slice(-2)).toEqual(['scan up', `wait ${PROBES_SETTLE_MS} up`]);
    expect(isUp()).toBe('down');
  });
});

describe('[M3.stubs/a] a stub', () => {
  it.each([
    ['a page', Buffer.from('\n<!DOCTYPE html><p>Gone</p>')],
    ['nothing', Buffer.alloc(0)],
  ])('is not written from an enclosure answering %s', async (_, body) => {
    const result = await run([item('One')], {
      rangeGet: async () => ({ status: 200, contentRange: null, body }),
    });
    expect(result.written).toBe(0);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('leaves no part of an address but its host in a log, a token in the path included', async () => {
    await run([item('One', { enclosureUrl: 'https://cdn.invalid/a/SECRETTOKEN' })], {
      rangeGet: async (url) => {
        throw new Error(`GET ${url} refused`);
      },
    });
    await run([], {
      readFeed: async () => {
        throw new Error(`GET ${PATREON} answered 403`);
      },
    });
    expect(logs.join('\n')).toContain('https://www.patreon.com');
    expect(logs.join('\n')).not.toContain('SECRETTOKEN');
  });
});
