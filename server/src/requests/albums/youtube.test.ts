/**
 * An album taken from YouTube Music: its page as a release, which edition its songs are, and its
 * download, over stand-in streams of the synthesized Opus clip, as the recorded host cannot be made to
 * break off or refuse a song on cue.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { YtSong } from '../../adapters/ytmusic/client.js';
import { StreamingUnavailable, TrackRefused } from '../../music/index.js';
import { RangeRefused, type StreamAnswer } from '../../music/streamCache.js';
import type { StoredRequest } from '../../store/requests.js';
import type { SongStream } from '../songs/download.js';
import { type DownloadHandle, type DownloadSteps, StepUnavailable } from '../steps.js';
import type { Edition } from './editions.js';
import {
  ALBUM_STAGING,
  eitherDownload,
  youtubeDownload,
  youtubeEdition,
  youtubeRelease,
} from './youtube.js';

const clip = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../adapters/googlevideo/recordings/opus-clip.webm',
  ),
);
const song = (id: string, title: string, duration = 200): YtSong => ({
  id,
  title,
  artists: ['Amor Electro'],
  album: 'Revolução',
  duration,
  artUrl: null,
  type: 'MUSIC_VIDEO_TYPE_ATV' as YtSong['type'],
});
const PAGE = {
  album: {
    id: 'MPREb_revolucao',
    title: 'Revolução',
    artist: 'Amor Electro',
    year: 2013,
    type: 'album' as const,
    artUrl: null,
  },
  songs: [song('one', 'A Nossa Casa'), song('two', 'Flor Azul'), song('three', 'Amor Maior')],
};
const RELEASE = youtubeRelease(PAGE)!;
const REQUEST = {} as StoredRequest;
const KEY = 'key-1';

describe('[M3.albums/d] an album’s page on YouTube Music', () => {
  it('[M3.albums/d] is a release holding every song in order; a page with no songs is none', () => {
    expect(RELEASE).toMatchObject({
      id: 'MPREb_revolucao',
      title: 'Amor Electro - Revolução',
      source: 'YouTube Music',
    });
    expect(youtubeRelease({ ...PAGE, songs: [] })).toBeNull();
  });

  it('[M3.albums/d] is the edition of as many songs, by their titles and lengths', () => {
    const edition = (...tracks: [string, number | null][]): Edition => ({
      tracks: tracks.map(([title, length], i) => ({ recordingId: `r${i}`, title, length })),
      releases: [],
    });
    const four = edition(
      ['A Nossa Casa', 1],
      ['Flor Azul', 1],
      ['Amor Maior', 1],
      ['Mar Salgado', 1],
    );
    const same = edition(['A nossa casa', 200_000], ['Flor Azul', null], ['Amor Maior', 230_000]);
    const other = edition(['Um', 200_000], ['Dois', 200_000], ['Três', 200_000]);
    expect(youtubeEdition(PAGE.songs, [four, other, same])).toBe(same);
    expect(youtubeEdition(PAGE.songs, [four, other])).toBeNull();
  });
});

describe('[M3.albums/d] an album’s download from YouTube Music', () => {
  let media: string;
  beforeEach(() => {
    media = mkdtempSync(join(tmpdir(), 'auralis-album-youtube-'));
  });
  afterEach(() => rmSync(media, { recursive: true, force: true }));

  const folder = () => join(media, ALBUM_STAGING, KEY);
  const download = (stream: SongStream) =>
    youtubeDownload({ stream, mediaDir: media, log: { error: () => undefined } });
  /** The clip from the byte asked, cut off after `most` bytes. */
  const answer = (range: string | undefined, most = Infinity): StreamAnswer => {
    const from = Number(/^bytes=(\d+)-$/.exec(range ?? '')![1]);
    if (from >= clip.byteLength) throw new RangeRefused(clip.byteLength);
    return {
      status: 206,
      headers: {
        'content-range': `bytes ${from}-${clip.byteLength - 1}/${clip.byteLength}`,
      },
      body: (async function* () {
        yield clip.subarray(from, Math.min(clip.byteLength, from + most));
      })(),
    } as unknown as StreamAnswer;
  };
  const settled = async (steps: DownloadSteps, handle: DownloadHandle) => {
    for (;;) {
      const polled = await steps.poll(handle);
      if (polled.kind !== 'downloading') return polled;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };

  it('[M3.albums/d] stages every song’s stream unchanged, one at a time', async () => {
    const asked: string[] = [];
    const steps = download({
      open: async (id, range) => {
        asked.push(id);
        return answer(range);
      },
    });
    const handle = await steps.start(REQUEST, RELEASE, KEY);
    expect(await settled(steps, handle)).toEqual({ kind: 'done' });
    expect(asked).toEqual(['one', 'two', 'three']);
    expect(readdirSync(folder()).sort()).toEqual(['one.webm', 'three.webm', 'two.webm']);
    expect(readFileSync(join(folder(), 'two.webm')).equals(clip)).toBe(true);
  });

  it('[M3.albums/d] goes on from the bytes there after a stream breaks off, and after a restart', async () => {
    const ranges: string[] = [];
    let most = 1000;
    const stream: SongStream = {
      open: async (id, range) => {
        ranges.push(`${id} ${range}`);
        return answer(range, most);
      },
    };
    const before = download(stream);
    const handle = await before.start(REQUEST, RELEASE, KEY);
    await expect(settled(before, handle)).rejects.toBeInstanceOf(StepUnavailable);
    most = Infinity;
    const after = download(stream);
    expect(await settled(after, handle)).toEqual({ kind: 'done' });
    expect(ranges.slice(0, 2)).toEqual(['one bytes=0-', 'one bytes=1000-']);
    expect(readFileSync(join(folder(), 'one.webm')).equals(clip)).toBe(true);
  });

  it('[M3.albums/d] fails on a song YouTube refuses, and is held while streaming is away', async () => {
    const refusing = download({
      open: async (id, range) => {
        if (id === 'two') throw new TrackRefused('unavailable' as never);
        return answer(range);
      },
    });
    const handle = await refusing.start(REQUEST, RELEASE, KEY);
    expect(await settled(refusing, handle)).toEqual({ kind: 'failed', reason: 'downloadFailed' });
    const away = download({
      open: async () => {
        throw new StreamingUnavailable();
      },
    });
    await expect(settled(away, handle)).rejects.toBeInstanceOf(StepUnavailable);
  });

  it('[M3.albums/d] a cancel stops the read and takes its folder away; a torrent’s goes to the torrents', async () => {
    const youtube = download({ open: async (_id, range) => answer(range) });
    const torrent = {
      start: vi.fn(async () => ({ hash: 'h' })),
      poll: vi.fn(async () => ({ kind: 'queued' as const })),
      cancel: vi.fn(async () => undefined),
    };
    const either = eitherDownload(torrent, youtube);
    const handle = await either.start(REQUEST, RELEASE, KEY);
    expect(torrent.start).not.toHaveBeenCalled();
    await either.cancel({ handle });
    expect(existsSync(folder())).toBe(false);
    await either.start(REQUEST, RELEASE, KEY);
    await either.cancel({ key: KEY, release: RELEASE });
    expect(existsSync(folder())).toBe(false);
    expect(torrent.cancel).not.toHaveBeenCalled();

    const plain = await either.start(REQUEST, { ...RELEASE, details: { pack: true } }, KEY);
    expect(await either.poll(plain)).toEqual({ kind: 'queued' });
    await either.cancel({ handle: plain });
    expect(torrent.cancel).toHaveBeenCalledOnce();
  });
});
