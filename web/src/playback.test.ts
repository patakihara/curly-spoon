import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from './api/client';
import { type MediaLike, type PlaybackPlan, HLS_MIME, createPlayer } from './playback';

/** An audio element stand-in: the test moves its clock and fires what a browser would. */
class FakeAudio implements MediaLike {
  src = '';
  preload = '';
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  loads = 0;
  native = '';
  playbackRate = 1;
  defaultPlaybackRate = 1;
  preservesPitch = false;
  private listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  /** How many listeners the engine still holds on this element. */
  listening() {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
  canPlayType(type: string) {
    return type === this.native ? 'maybe' : '';
  }
  /** A new source plays at the normal rate again, as a browser's may. */
  load() {
    this.loads++;
    this.playbackRate = 1;
  }
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }
  async play() {
    this.paused = false;
    this.fire('playing');
  }
  pause() {
    this.paused = true;
  }
  /** The file's length once its metadata is in. */
  loaded(duration: number) {
    this.duration = duration;
    this.fire('loadedmetadata');
  }
  /** Plays on to `time` seconds into its file. */
  at(time: number) {
    this.currentTime = time;
    this.fire('timeupdate');
  }
  finish() {
    this.currentTime = this.duration;
    this.paused = true;
    this.fire('ended');
  }
}

const meta: PlaybackPlan['meta'] = { title: 'A book', sub: null, art: null, variant: 'spoken' };

const book: PlaybackPlan = {
  meta,
  tracks: [
    { url: '/api/media/abs:b/tracks/0', mime: 'audio/mpeg', duration: 21, offset: 0 },
    { url: '/api/media/abs:b/tracks/1', mime: 'audio/mpeg', duration: 62, offset: 21 },
    { url: '/api/media/abs:b/tracks/2', mime: 'audio/mpeg', duration: 41, offset: 83 },
  ],
  chapters: [],
  startAt: 0,
  progressTarget: { playId: 'p0' },
};

function rig(plan: PlaybackPlan, options: { native?: string; hlsArrives?: Promise<void> } = {}) {
  const audios: FakeAudio[] = [];
  const positions: number[] = [];
  const hls: { source?: string; media?: MediaLike; destroyed: boolean }[] = [];
  const requests: string[] = [];
  const bodies: unknown[] = [];
  let ended = 0;
  let stops = 0;
  let failures = 0;
  let playings = 0;
  const player = createPlayer(plan, {
    api: createApiClient({
      baseUrl: 'http://auralis.test',
      fetch: async (request) => {
        requests.push(`${request.method} ${new URL(request.url).pathname}`);
        const text = await request.text();
        if (text !== '') bodies.push(JSON.parse(text));
        return Response.json({ ok: true });
      },
    }),
    createAudio: () => {
      const audio = new FakeAudio();
      audio.native = options.native ?? '';
      audios.push(audio);
      return audio;
    },
    loadHls: async () => {
      await options.hlsArrives;
      return class {
        state: (typeof hls)[number] = { destroyed: false };
        constructor() {
          hls.push(this.state);
        }
        loadSource(url: string) {
          this.state.source = url;
        }
        attachMedia(media: MediaLike) {
          this.state.media = media;
        }
        destroy() {
          this.state.destroyed = true;
        }
      };
    },
    onPosition: (position) => positions.push(position),
    onEnded: () => ended++,
    onStop: () => stops++,
    onFailed: () => failures++,
    onPlaying: () => playings++,
  });
  const playing = () => audios.find((a) => !a.paused);
  return {
    player,
    audios,
    positions,
    hls,
    requests,
    bodies,
    playing,
    ended: () => ended,
    stops: () => stops,
    failures: () => failures,
    playings: () => playings,
  };
}

describe('the web player', () => {
  it('reports a file that runs past its planned length as at its end, so the position never goes back', async () => {
    const { player, playing, positions } = rig(book);
    await player.play();
    playing()!.loaded(21.0001);
    playing()!.at(21.0001);
    expect(player.position).toBe(21);
    expect(positions.at(-1)).toBe(21);
  });

  it('[M1.play/c] starts the file that holds the plan’s start, at that point in the file', async () => {
    const { player, playing } = rig({ ...book, startAt: 30 });
    await player.play();
    expect(playing()?.src).toBe('/api/media/abs:b/tracks/1');
    expect(playing()?.currentTime).toBe(9);
    expect(player.position).toBe(30);
  });

  it('[M1.play/c] reports the position in the whole item: the file’s offset plus its own time', async () => {
    const { player, playing, positions } = rig({ ...book, startAt: 21 });
    await player.play();
    playing()!.at(12.5);
    expect(player.position).toBe(33.5);
    expect(positions.at(-1)).toBe(33.5);
  });

  it('[M1.play/c] preloads the next file 20 seconds before the end of a long one, not sooner', async () => {
    const { player, audios, playing } = rig({ ...book, startAt: 21 });
    await player.play();
    const current = playing()!;
    current.loaded(62);
    current.at(41.5);
    const other = audios.find((a) => a !== current);
    expect(other?.src ?? '').toBe('');
    current.at(42);
    const next = audios.find((a) => a !== current)!;
    expect(next.src).toBe('/api/media/abs:b/tracks/2');
    expect(next.preload).toBe('auto');
    expect(next.loads).toBe(1);
    expect(next.paused).toBe(true);
  });

  it('[M1.play/c] preloads a short file’s successor halfway through it', async () => {
    const { player, audios, playing } = rig(book);
    await player.play();
    const current = playing()!;
    current.loaded(5);
    current.at(2.4);
    expect(audios.filter((a) => a.src !== '')).toHaveLength(1);
    current.at(2.5);
    expect(audios.map((a) => a.src)).toContain('/api/media/abs:b/tracks/1');
  });

  it('[M1.play/c] starts the preloaded next file the moment one ends, and the position runs on from its offset', async () => {
    const { player, audios, playing, positions } = rig(book);
    await player.play();
    const first = playing()!;
    first.loaded(21);
    first.at(10);
    const second = audios.find((a) => a !== first)!;
    first.at(20.9);
    first.finish();
    expect(playing()).toBe(second);
    expect(second.src).toBe('/api/media/abs:b/tracks/1');
    expect(second.loads).toBe(1);
    second.at(0.5);
    expect(player.position).toBe(21.5);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('[M1.play/c] plays on from the second element into the third file with the first element again', async () => {
    const { player, playing } = rig(book);
    await player.play();
    const first = playing()!;
    first.loaded(21);
    first.at(20);
    first.finish();
    const second = playing()!;
    second.loaded(62);
    second.at(61);
    second.finish();
    expect(playing()).toBe(first);
    expect(first.src).toBe('/api/media/abs:b/tracks/2');
    expect(first.currentTime).toBe(0);
    first.at(1);
    expect(player.position).toBe(84);
  });

  it('[M1.play/c] loads the next file at the end when it was never preloaded', async () => {
    const { player, playing } = rig(book);
    await player.play();
    const first = playing()!;
    first.finish();
    await new Promise((resolve) => setTimeout(resolve));
    expect(playing()?.src).toBe('/api/media/abs:b/tracks/1');
  });

  it('[M1.play/c] stops after the last file and says so', async () => {
    const { player, playing, ended } = rig({ ...book, startAt: 90 });
    await player.play();
    playing()!.finish();
    expect(playing()).toBeUndefined();
    expect(ended()).toBe(1);
  });

  it('[M1.play/c] seeks into another file by loading it where the seek lands', async () => {
    const { player, playing } = rig(book);
    await player.play();
    await player.seek(100);
    expect(playing()?.src).toBe('/api/media/abs:b/tracks/2');
    expect(playing()?.currentTime).toBe(17);
    expect(player.position).toBe(100);
  });

  it('[M1.play/c] seeks within the playing file without reloading it', async () => {
    const { player, playing } = rig(book);
    await player.play();
    const first = playing()!;
    await player.seek(7);
    expect(playing()).toBe(first);
    expect(first.loads).toBe(1);
    expect(first.currentTime).toBe(7);
  });

  it('[M1.play/c] pauses the playing file and resumes it where it was', async () => {
    const { player, audios, playing } = rig(book);
    await player.play();
    const first = playing()!;
    first.at(4);
    player.pause();
    expect(audios.every((a) => a.paused)).toBe(true);
    await player.play();
    expect(playing()).toBe(first);
    expect(player.position).toBe(4);
  });

  it('[M1.shell] plays at the rate asked on both elements, its pitch kept', async () => {
    const { player, audios } = rig(book);
    await player.play();
    player.setRate(1.5);
    for (const audio of audios) {
      expect(audio.playbackRate).toBe(1.5);
      expect(audio.defaultPlaybackRate).toBe(1.5);
      expect(audio.preservesPitch).toBe(true);
    }
  });

  it('[M1.shell] keeps its rate on the next file, though a new source resets an element’s rate', async () => {
    const { player, playing } = rig(book);
    player.setRate(1.25);
    await player.play();
    expect(playing()!.playbackRate).toBe(1.25);
    playing()!.loaded(21);
    playing()!.at(20);
    playing()!.finish();
    expect(playing()!.src).toBe('/api/media/abs:b/tracks/1');
    expect(playing()!.playbackRate).toBe(1.25);
    await player.seek(100);
    expect(playing()!.playbackRate).toBe(1.25);
  });

  it('[M1.shell] pauses at a stop within a file, there, and says so', async () => {
    const { player, audios, playing, stops } = rig(book);
    await player.play();
    player.stopAt(12);
    playing()!.at(11.8);
    expect(stops()).toBe(0);
    playing()!.at(12.2);
    expect(audios.every((a) => a.paused)).toBe(true);
    expect(player.position).toBe(12);
    expect(stops()).toBe(1);
  });

  it('[M1.shell] never starts the next file when the stop is where one file ends', async () => {
    const { player, audios, playing, stops, ended } = rig(book);
    await player.play();
    player.stopAt(21);
    const first = playing()!;
    first.loaded(21);
    first.at(20.9);
    first.finish();
    await new Promise((resolve) => setTimeout(resolve));
    expect(audios.every((a) => a.paused)).toBe(true);
    expect(player.position).toBe(21);
    expect(stops()).toBe(1);
    expect(ended()).toBe(0);
  });

  it('[M1.shell] stops at once when the stop is at or before where it is', async () => {
    const { player, audios, playing, stops } = rig(book);
    await player.play();
    playing()!.at(15);
    player.stopAt(15);
    expect(audios.every((a) => a.paused)).toBe(true);
    expect(stops()).toBe(1);
  });

  it('[M1.shell] starts nothing when asked to play at its stop, and says so again', async () => {
    const { player, audios, stops } = rig({ ...book, startAt: 30 });
    player.stopAt(30);
    await player.play();
    expect(audios.every((a) => a.paused)).toBe(true);
    expect(stops()).toBe(1);
  });

  it('[M1.shell] plays on past a stop taken back', async () => {
    const { player, playing, stops } = rig(book);
    await player.play();
    player.stopAt(12);
    player.stopAt(null);
    playing()!.at(13);
    expect(playing()).toBeDefined();
    expect(stops()).toBe(0);
  });

  it('[M1.shell] closes its playback session with the last report when given one', async () => {
    const { player, requests, bodies } = rig(book);
    await player.play();
    await player.destroy({ seq: 3, position: 9, listened: 4, paused: true });
    expect(requests).toEqual(['POST /api/play/p0/close']);
    expect(bodies).toEqual([{ seq: 3, position: 9, listened: 4, paused: true }]);
  });

  const transcode: PlaybackPlan = {
    meta,
    tracks: [
      { url: '/api/media/abs:b/hls/p1/output.m3u8', mime: HLS_MIME, duration: 168, offset: 0 },
    ],
    chapters: [],
    startAt: 0,
    progressTarget: { playId: 'p1' },
  };

  it('[M1.play/c] plays a transcode through hls.js where the browser has no HLS of its own', async () => {
    const { player, playing, hls } = rig(transcode);
    await player.play();
    expect(hls).toHaveLength(1);
    expect(hls[0]!.source).toBe('/api/media/abs:b/hls/p1/output.m3u8');
    expect(hls[0]!.media).toBe(playing());
    player.destroy();
    expect(hls[0]!.destroyed).toBe(true);
  });

  it('[M1.play/c] gives a transcode to the browser directly where it plays HLS itself', async () => {
    const { player, playing, hls } = rig(transcode, { native: HLS_MIME });
    await player.play();
    expect(hls).toHaveLength(0);
    expect(playing()?.src).toBe('/api/media/abs:b/hls/p1/output.m3u8');
  });

  it('[M1.play/c] closes a transcode’s playback session when done with it, ending the transcode', async () => {
    const { player, requests } = rig(transcode);
    await player.play();
    expect(requests).toEqual([]);
    await player.destroy();
    expect(requests).toEqual(['POST /api/play/p1/close']);
  });

  it('[M1.play/c] lets go of both files when destroyed, and closes a direct play’s session too', async () => {
    const { player, audios, playing, requests } = rig(book);
    await player.play();
    playing()!.loaded(21);
    playing()!.at(19);
    await player.destroy();
    expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
    expect(requests).toEqual(['POST /api/play/p0/close']);
  });

  it('[M1.play/c] does nothing with hls.js that arrives after the player is destroyed', async () => {
    let arrive!: () => void;
    const hlsArrives = new Promise<void>((resolve) => (arrive = resolve));
    const { player, audios, hls } = rig(transcode, { hlsArrives });
    const playing = player.play();
    await player.destroy();
    arrive();
    await playing;
    expect(hls).toHaveLength(0);
    expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
  });

  it('[M1.play/c] never starts a next file that was still loading when the player was destroyed', async () => {
    const { player, audios, playing } = rig(book);
    await player.play();
    playing()!.finish();
    await player.destroy();
    await new Promise((resolve) => setTimeout(resolve));
    expect(audios.every((a) => a.paused)).toBe(true);
  });

  it('[M1.play/c] stops listening to both elements once destroyed', async () => {
    const { player, audios, positions } = rig(book);
    await player.play();
    await player.destroy();
    expect(audios.map((a) => a.listening())).toEqual([0, 0]);
    audios[0]!.at(3);
    expect(positions).toEqual([]);
  });

  it('[M1.play/c] closes the transcode’s session once, however often it is destroyed', async () => {
    const { player, requests } = rig(transcode);
    await player.play();
    await Promise.all([player.destroy(), player.destroy()]);
    await player.destroy();
    expect(requests).toEqual(['POST /api/play/p1/close']);
  });

  it('[M1.play/c] plays nothing when asked to after being destroyed', async () => {
    const { player, audios } = rig(book);
    await player.destroy();
    await player.play();
    expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
  });

  it('[M1.play/c] moves nowhere when asked to seek after being destroyed', async () => {
    const { player, audios } = rig(book);
    await player.play();
    await player.destroy();
    await player.seek(100);
    expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
  });

  describe('[M3.ytmusic] when a file fails', () => {
    it('[M3.ytmusic] says so when the file playing fails for good', async () => {
      const { player, playing, failures } = rig(book);
      await player.play();
      playing()!.fire('error');
      expect(failures()).toBe(1);
    });

    it.each(['stalled', 'waiting', 'seeking', 'suspend', 'abort', 'emptied'])(
      '[M3.ytmusic] leaves a %s to the browser, which recovers from it itself',
      async (event) => {
        const { player, playing, failures } = rig(book);
        await player.play();
        playing()!.fire(event);
        expect(failures()).toBe(0);
      },
    );

    it('[M3.ytmusic] plays on when only the file preloaded next fails', async () => {
      const { player, audios, playing, failures } = rig(book);
      await player.play();
      const current = playing()!;
      current.loaded(21);
      current.at(11);
      audios.find((a) => a !== current)!.fire('error');
      expect(failures()).toBe(0);
      expect(playing()).toBe(current);
    });

    it('[M3.ytmusic] hears nothing of an element once it is closed', async () => {
      const { player, audios, failures } = rig(book);
      await player.play();
      await player.destroy();
      audios.forEach((audio) => audio.fire('error'));
      expect(failures()).toBe(0);
    });

    it('[M3.ytmusic] says the file playing began to play, never the one preloaded next', async () => {
      const { player, audios, playing, playings } = rig(book);
      await player.play();
      expect(playings()).toBe(1);
      const current = playing()!;
      current.loaded(21);
      current.at(11);
      audios.find((a) => a !== current)!.fire('playing');
      expect(playings()).toBe(1);
    });
  });

  describe('[M1.queue/e] following another player without a break', () => {
    const own: PlaybackPlan = {
      ...book,
      tracks: [book.tracks[0]!],
      progressTarget: { playId: '' },
    };

    it('loads its first file ahead, silent, and starts it with no second load', async () => {
      const { player, audios, playing } = rig(book);
      player.preload();
      expect(audios[0]).toMatchObject({ src: book.tracks[0]!.url, paused: true, loads: 1 });
      await player.play();
      expect(playing()).toBe(audios[0]);
      expect(audios[0]!.loads).toBe(1);
    });

    it('goes on in a fuller plan of what it plays, into the files that follow there', async () => {
      const { player, audios, playing, requests, ended } = rig(own);
      await player.play();
      playing()!.loaded(21);
      playing()!.at(5);
      expect(player.adopt(book)).toBe(true);
      expect(audios[0]).toMatchObject({ paused: false, currentTime: 5, loads: 1 });
      playing()!.finish();
      await vi.waitFor(() => expect(playing()?.src).toBe(book.tracks[1]!.url));
      expect(ended()).toBe(0);
      expect(player.position).toBe(21);
      await player.destroy();
      expect(requests).toEqual(['POST /api/play/p0/close']);
    });

    it('stays as it is when the plan does not hold the file it plays', async () => {
      const { player, playing } = rig(own);
      await player.play();
      expect(player.adopt({ ...book, tracks: [book.tracks[1]!] })).toBe(false);
      expect(playing()!.src).toBe(book.tracks[0]!.url);
    });

    it('has no session to close while its plan has no play', async () => {
      const { player, audios, requests } = rig(own);
      await player.play();
      await player.destroy();
      expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
      expect(requests).toEqual([]);
    });

    it('lets go of its files when dropped, leaving its session open', async () => {
      const { player, audios, requests } = rig(book);
      await player.play();
      player.drop();
      expect(audios.every((a) => a.paused && a.src === '' && a.listening() === 0)).toBe(true);
      expect(requests).toEqual([]);
    });

    it('asks again for a file that would not load ahead only once it is to play', async () => {
      const { player, audios, playing } = rig(book);
      await player.play();
      const current = playing()!;
      current.loaded(21);
      current.at(11);
      const spare = audios.find((a) => a !== current)!;
      spare.fire('error');
      const { loads } = spare;
      current.at(12);
      expect(spare.loads).toBe(loads);
      current.finish();
      await vi.waitFor(() => expect(playing()?.src).toBe(book.tracks[1]!.url));
    });
  });

  describe('its own audio elements', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('[M0.staging/c] keeps its two elements in the document, hidden, so the page knows audio plays, and takes them out when destroyed', async () => {
      const body: unknown[] = [];
      class Audio extends FakeAudio {
        hidden = false;
        remove() {
          body.splice(body.indexOf(this), 1);
        }
      }
      vi.stubGlobal('Audio', Audio);
      vi.stubGlobal('document', { body: { append: (el: unknown) => body.push(el) } });
      const player = createPlayer(book, {
        api: createApiClient({
          baseUrl: 'http://auralis.test',
          fetch: async () => Response.json({ ok: true }),
        }),
      });
      expect(body).toHaveLength(2);
      expect(body.every((el) => el instanceof Audio && el.hidden)).toBe(true);
      await player.destroy();
      expect(body).toEqual([]);
    });
  });
});

describe('[M1.queue/e] the listening a player counts', () => {
  it('is how long its audio went on, across files, none of it while a file loads', async () => {
    const { player, audios } = rig(book);
    await player.play();
    expect(player.listened).toBe(0);
    audios[0]!.loaded(21);
    audios[0]!.at(4);
    // It has run dry: time passes, its audio does not.
    expect(player.listened).toBe(4);
    expect(player.listened).toBe(4);
    audios[0]!.at(20);
    audios[0]!.finish();
    audios[1]!.at(3);
    expect(player.listened).toBe(24);
  });

  it('leaves out what a seek passed over, within a file and into another', async () => {
    const { player, audios } = rig(book);
    await player.play();
    audios[0]!.at(2);
    await player.seek(15);
    audios[0]!.at(16);
    await player.seek(100);
    audios.find((a) => a.src.endsWith('/2'))!.at(20);
    await player.seek(83);
    expect(player.listened).toBe(6);
  });

  it('is time as it passed for the listener, whatever the rate', async () => {
    const { player, audios } = rig(book);
    await player.play();
    audios[0]!.at(2);
    player.setRate(2);
    audios[0]!.at(12);
    expect(player.listened).toBe(7);
  });
});
