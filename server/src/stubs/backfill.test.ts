/** Filling in what Audiobookshelf does not know of an episode it found as a file, from its feed. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AbsProvisioner,
  type EpisodeFill,
  type HeldEpisode,
} from '../adapters/audiobookshelf/provision.js';
import type { FeedEpisode } from '../adapters/feed/client.js';
import { fillEpisodes, fillsFor } from './backfill.js';
import { episodeFilenames } from './filename.js';
import { adoptFile, XATTR } from './format.js';
import { setxattr } from './libc.js';

const DAY = Date.UTC(2026, 11, 1);
const item = (title: string, more: Partial<FeedEpisode> = {}): FeedEpisode => ({
  title,
  guid: null,
  description: `<p>About ${title}</p>`,
  enclosureUrl: `https://cdn.invalid/${title.length}.mp3?token=secret`,
  enclosureLength: 1000,
  enclosureType: 'audio/mpeg',
  duration: 3600,
  publishedAt: DAY,
  ...more,
});
/** An episode as Audiobookshelf found it: a file, with its tags. */
const found = (filename: string, more: Partial<HeldEpisode> = {}): HeldEpisode => ({
  id: filename,
  title: 'RAW_master_v4',
  tagTitle: 'RAW_master_v4',
  enclosureUrl: null,
  publishedAt: null,
  path: null,
  size: null,
  pubDate: null,
  duration: 3600,
  filename,
  ...more,
});

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'auralis-stubs-fill-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const fills = (held: HeldEpisode[], feed: FeedEpisode[]) =>
  fillsFor(held, feed, folder).map(({ episode, fill }) => [episode.id, fill]);

describe('[M3.stubs/b] an episode Audiobookshelf found as a file', () => {
  it('gets its title, notes, date and address from the feed item its file is named after', () => {
    const video = item('What is a Cat? | Explained', {
      enclosureUrl: 'http://auralis:8788/feeds/youtube/UCaaaaaaaaaaaaaaaaaaaaaa/video000001.webm',
      enclosureType: 'audio/webm',
    });
    expect(fills([found('What is a Cat Explained.webm')], [item('Other'), video])).toEqual([
      [
        'What is a Cat Explained.webm',
        {
          title: 'What is a Cat? | Explained',
          description: '<p>About What is a Cat? | Explained</p>',
          pubDate: 'Tue, 01 Dec 2026 00:00:00 GMT',
          publishedAt: DAY,
          enclosure: { url: video.enclosureUrl, type: 'audio/webm', length: 1000 },
        },
      ],
    ]);
  });

  it('gets its title back when the file’s tag was written over it, and is else left alone', () => {
    const matched = { enclosureUrl: 'https://cdn.invalid/one.mp3' };
    const feed = [item('One', matched), item('Two'), item('Four')];
    const held = [
      found('One.mp3', matched),
      found('Two.mp3', { ...matched, title: 'Named by hand' }),
      found('Four.mp3', { ...matched, title: 'Four', tagTitle: 'Four' }),
      found('Nowhere.mp3'),
    ];
    expect(fills(held, feed).map(([id]) => id)).toEqual(['One.mp3']);
  });

  it('is told from another of the same file name by the address its file came from', () => {
    const first = item('Update', { enclosureUrl: 'https://cdn.invalid/a.mp3?t=1' });
    const second = item('Update', { enclosureUrl: 'https://cdn.invalid/b.mp3?t=1' });
    expect(fills([found('Update.mp3')], [first, second])).toEqual([]);
    writeFileSync(join(folder, 'Update.mp3'), 'whole');
    adoptFile(join(folder, 'Update.mp3'), 'https://cdn.invalid/b.mp3?t=2');
    expect(fills([found('Update.mp3')], [first, second])).toMatchObject([
      ['Update.mp3', { enclosure: { url: second.enclosureUrl } }],
    ]);
  });

  it('from the show’s feed before Patreon gets its title alone, without the mark, unless it is a preview', () => {
    const feed = [item('Roe v. Wade [AD-FREE]'), item('Lochner [SUBSCRIBER-ONLY]')];
    const held = [found('Roe v. Wade.mp3'), found('Lochner.mp3', { duration: 300 })];
    expect(fills(held, feed)).toEqual([['Roe v. Wade.mp3', { title: 'Roe v. Wade' }]]);
  });

  it('is not taken for a newer episode of its title when the feed has dropped its own', () => {
    const newer = item('Q&A', { enclosureUrl: 'https://cdn.invalid/qa-9.mp3', duration: 1800 });
    const name = 'Q&A.mp3';
    // By its length, by its date, then by the address its file came from.
    expect(fills([found(name)], [newer])).toEqual([]);
    expect(fills([found(name, { duration: 1800, pubDate: '2019' })], [newer])).toEqual([]);
    writeFileSync(join(folder, name), 'whole');
    adoptFile(join(folder, name), 'https://cdn.invalid/qa-1.mp3');
    expect(fills([found(name, { duration: 1800 })], [newer])).toEqual([]);
  });

  it('is known by its date and length once its show has moved to another host', () => {
    const moved = item('One', { enclosureUrl: 'https://new.invalid/1.mp3' });
    writeFileSync(join(folder, 'One.mp3'), 'whole');
    adoptFile(join(folder, 'One.mp3'), 'https://old.invalid/one.mp3');
    const day = new Date(DAY).toUTCString();
    const near = { pubDate: day, duration: 3620 };
    expect(fills([found('One.mp3', near)], [moved])).toHaveLength(1);
    expect(fills([found('One.mp3', { ...near, duration: 3000 })], [moved])).toEqual([]);
    expect(fills([found('One.mp3', { ...near, pubDate: null })], [moved])).toEqual([]);
  });

  it('keeps a title edited by hand, and is given the rest', () => {
    const [[, fill] = []] = fills([found('One.mp3', { title: 'My name for it' })], [item('One')]);
    expect(fill).toMatchObject({ description: '<p>About One</p>', publishedAt: DAY });
    expect(fill).not.toHaveProperty('title');
    const marked = [item('Roe v. Wade [AD-FREE]')];
    expect(fills([found('Roe v. Wade.mp3', { title: 'My name for it' })], marked)).toEqual([]);
  });

  it('is matched in any alphabet, and never on a title of signs alone', () => {
    const feed = [item('Привет [AD-FREE]'), item('??? [AD-FREE]')];
    const held = [found('Привет.mp3'), found('Пока.mp3'), found('!!!.mp3')];
    expect(fills(held, feed)).toEqual([['Привет.mp3', { title: 'Привет' }]]);
  });

  it('is not taken for another whose address differs only in its query', () => {
    const at = (id: number) => `https://cdn.invalid/play?id=${id}`;
    const feed = [
      item('Update', { enclosureUrl: at(2) }),
      item('Update', { enclosureUrl: at(3), description: 'third' }),
    ];
    const [name] = episodeFilenames('Update', at(2));
    const path = join(folder, name!);
    writeFileSync(path, 'whole');
    adoptFile(path, at(1));
    expect(fills([found(name!)], feed)).toEqual([]);
    setxattr(path, XATTR.origUrl, at(3));
    expect(fills([found(name!)], feed)).toMatchObject([[name, { description: 'third' }]]);
  });

  it('is written with one PATCH of that episode of that show', async () => {
    const asked: [string, RequestInit | undefined][] = [];
    const abs = new AbsProvisioner({
      baseUrl: 'http://abs.invalid:80',
      provisionKey: 'key',
      fetch: async (url, init) => {
        asked.push([String(url), init]);
        return new Response('{}', { headers: { 'content-type': 'application/json' } });
      },
    });
    await abs.fillEpisode('a show', 'one', { title: 'One', publishedAt: DAY });
    expect(asked.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [
        'http://abs.invalid/api/podcasts/a%20show/episode/one',
        'PATCH',
        JSON.stringify({ title: 'One', publishedAt: DAY }),
      ],
    ]);
  });

  it('is filled in show by show, one refusal stopping nothing and no log line holding a query', async () => {
    const logs: string[] = [];
    const written: [string, string, EpisodeFill][] = [];
    const show = { id: 'show', title: 'Cats', path: '/data/Cats', feedUrl: 'https://a.invalid' };
    const read = { show, folder, episodes: [item('One'), item('Three')] };
    const filled = await fillEpisodes([{ ...read, show: { ...show, id: 'gone' } }, read], {
      log: (line) => logs.push(line),
      abs: {
        showEpisodes: async (id) => {
          if (id === 'gone') throw new Error('GET https://a.invalid/x?token=secret answered 404');
          return [found('One.mp3'), found('Three.mp3')];
        },
        fillEpisode: async (showId, id, fill) => {
          if (id === 'One.mp3') throw new Error('PATCH https://a.invalid/x?token=secret failed');
          written.push([showId, id, fill]);
        },
      },
    });
    expect(filled).toBe(1);
    expect(written).toMatchObject([['show', 'Three.mp3', { title: 'Three' }]]);
    expect(logs.join('\n')).not.toContain('secret');
  });
});
