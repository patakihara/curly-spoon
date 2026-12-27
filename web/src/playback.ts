/**
 * The web player engine: it plays a whole PlaybackPlan from code, with no UI of its own. Two audio
 * elements take turns: the one playing a file, and the one holding the next file, preloaded a
 * little before the end, so the next file starts the moment the last one ends. The position it
 * reports is on the whole item's timeline (the file's offset plus its own time, no further than
 * its planned end), so chapters and progress work across files. A transcode's one HLS track plays
 * through hls.js, loaded only then, or through the browser's own HLS where it has one. It plays at
 * the rate it is given, its pitch kept, and stops where it is told to, never starting a file past
 * that point. It says when the file playing begins to be heard, and when that file fails for good:
 * the element's `error` event, so a stall the browser recovers from says nothing, and nor does the
 * file preloaded next. A player can load its first file ahead, to follow another player without a
 * break, and go on in a fuller plan of what it plays. It counts the time its audio really played, which
 * stands still while a file loads. Its plan's playback session, when it has one, is
 * closed when the player is destroyed.
 */
import { type ApiClient, createApiClient, reached } from './api/client';
import { type components } from './generated/api/schema';

export type PlaybackPlan = components['schemas']['PlaybackPlan'];
export type ProgressReport = components['schemas']['ProgressReport'];
type Track = PlaybackPlan['tracks'][number];

/** A transcode's one track: an HLS playlist. Typed by the generated `HlsMime`, so it cannot drift. */
export const HLS_MIME: components['schemas']['HlsMime'] = 'application/vnd.apple.mpegurl';

/** How long before a file ends the next one loads: 20 s, or half a file shorter than 40 s. */
export const PRELOAD_LEAD_S = 20;

/** How long the server has to close a play before the player goes on without it. */
const CLOSE_WITHIN_MS = 10_000;

/** The part of an audio element the engine drives. */
export interface MediaLike {
  src: string;
  preload: string;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  playbackRate: number;
  /** The rate a newly loaded source plays at. */
  defaultPlaybackRate: number;
  preservesPitch: boolean;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  canPlayType(type: string): string;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  /** Takes the element out of the document, where the default one lives. */
  remove?(): void;
}

/** The part of hls.js the engine uses. */
export interface HlsLike {
  loadSource(url: string): void;
  attachMedia(media: MediaLike): void;
  destroy(): void;
}

export interface PlayerOptions {
  /** The API, for closing a transcode's session; same origin by default. */
  api?: ApiClient;
  /**
   * Makes one audio element. By default a hidden `<audio>` in the document, so the page can tell
   * audio plays (the update watch waits for it to stop).
   */
  createAudio?: () => MediaLike;
  /** Loads hls.js; a lazy import by default. */
  loadHls?: () => Promise<new () => HlsLike>;
  /** Each new position, in seconds from the item's start. */
  onPosition?: (position: number) => void;
  /** The last file has ended. */
  onEnded?: () => void;
  /** It paused at the stop `stopAt` set, or was asked to play at or past it. */
  onStop?: () => void;
  /** The file playing begins to be heard, each time it does. */
  onPlaying?: () => void;
  /** The file playing failed for good. */
  onFailed?: () => void;
}

export interface Player {
  /** Loads the file it starts in, ready to play the moment it is asked. */
  preload(): void;
  /**
   * Goes on in `plan`, which plays the same item from the same files: what is heard plays on, and
   * the plan's files follow it, its playback session closed with the player. False, with nothing
   * changed, when the file playing is not in it.
   */
  adopt(plan: PlaybackPlan): boolean;
  /** Plays from where it is: the plan's `startAt` at first. */
  play(): Promise<void>;
  pause(): void;
  /** Moves to `position` seconds from the item's start, in whichever file holds it. */
  seek(position: number): Promise<void>;
  /** Seconds from the item's start. */
  readonly position: number;
  /** Seconds of listening so far: how long its audio went on, not the time it waited to load. */
  readonly listened: number;
  /** Plays at `rate` times normal speed, its pitch kept, on this file and every one after. */
  setRate(rate: number): void;
  /**
   * Pauses at `position` seconds from the item's start and never starts a file after it; at or
   * past it already, it pauses at once. Each stop says so through `onStop`. Null plays on.
   */
  stopAt(position: number | null): void;
  /** Stops, lets go of both elements and takes them out of the document. */
  drop(): void;
  /**
   * Drops the player and closes its plan's open playback session, when it has one, with `report` as
   * its last report when given.
   */
  destroy(report?: ProgressReport): Promise<void>;
}

const audioInDocument = (): MediaLike => {
  const audio = new Audio();
  audio.hidden = true;
  document.body.append(audio);
  return audio;
};

const loadHlsJs = async () => {
  const { default: Hls } = await import('hls.js');
  return Hls as unknown as new () => HlsLike;
};

/** One of the two elements, and the file it holds. */
interface Slot {
  audio: MediaLike;
  track: number | null;
  hls: HlsLike | null;
}

export function createPlayer(plan: PlaybackPlan, options: PlayerOptions = {}): Player {
  const createAudio = options.createAudio ?? audioInDocument;
  const loadHls = options.loadHls ?? loadHlsJs;
  let { tracks } = plan;
  let { playId } = plan.progressTarget;
  const slots: [Slot, Slot] = [
    { audio: createAudio(), track: null, hls: null },
    { audio: createAudio(), track: null, hls: null },
  ];
  let current = 0;
  let started = false;
  let startAt = plan.startAt;
  let rate = 1;
  /** Where to stop, from the item's start; null plays on. */
  let cut: number | null = null;
  /** The file that failed to load ahead: it is tried again only once it is to play. */
  let missed: number | null = null;
  /** Dropped: nothing loads or plays after it. */
  let destroyed = false;
  /** The one closing of the plan's session. */
  let closing: Promise<void> | null = null;
  const unlisten: (() => void)[] = [];
  /** The listening counted, and where in the file playing it was counted to; seeks move only that. */
  let listened = 0;
  let countedTo = 0;
  const now = () => slots[current]!;
  const spare = () => slots[1 - current]!;

  const trackAt = (position: number) => {
    let index = 0;
    for (let i = 0; i < tracks.length; i++) if (tracks[i]!.offset <= position) index = i;
    return index;
  };

  const countListened = () => {
    const at = now().track === null ? 0 : now().audio.currentTime;
    listened += Math.max(0, at - countedTo) / rate;
    countedTo = at;
  };
  /** Puts `slot` at `time` in its file, which is no listening. */
  const place = (slot: Slot, time: number) => {
    if (slot === now()) countListened();
    slot.audio.currentTime = time;
    if (slot === now()) countedTo = time;
  };
  /** Makes `slot` the one playing. */
  const turnTo = (slot: Slot) => {
    countListened();
    current = slots.indexOf(slot);
    countedTo = slot.audio.currentTime;
  };

  /** A new source can reset an element's rate, so it is set again after every load. */
  const applyRate = (audio: MediaLike) => {
    audio.preservesPitch = true;
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
  };

  const release = (slot: Slot) => {
    slot.hls?.destroy();
    slot.hls = null;
    slot.track = null;
    slot.audio.pause();
    slot.audio.removeAttribute('src');
    slot.audio.load();
  };

  /** Puts track `index` into `slot`, loading it, `time` seconds in. */
  const put = async (slot: Slot, index: number, time: number) => {
    if (destroyed) return;
    // The new file's time starts over.
    if (slot === now()) countListened();
    const track: Track = tracks[index]!;
    slot.hls?.destroy();
    slot.hls = null;
    slot.track = index;
    slot.audio.preload = 'auto';
    if (track.mime === HLS_MIME && slot.audio.canPlayType(HLS_MIME) === '') {
      const Hls = await loadHls();
      if (destroyed) return;
      const hls = new Hls();
      slot.hls = hls;
      hls.loadSource(track.url);
      hls.attachMedia(slot.audio);
    } else {
      slot.audio.src = track.url;
      slot.audio.load();
    }
    applyRate(slot.audio);
    if (slot === now()) countedTo = time;
    slot.audio.currentTime = time;
  };

  const position = () => {
    const slot = now();
    if (slot.track === null) return startAt;
    // A file that runs a hair past its planned length is at its end, where the next one starts.
    const track = tracks[slot.track]!;
    return track.offset + Math.min(slot.audio.currentTime, track.duration);
  };

  /** Pauses at the stop, moving back to it from a little past, and says so. */
  const halt = () => {
    const slot = now();
    slot.audio.pause();
    if (cut !== null && slot.track !== null) {
      const track = tracks[slot.track]!;
      const within = cut - track.offset;
      if (within >= 0 && within < slot.audio.currentTime) {
        place(slot, within);
      }
    }
    options.onStop?.();
  };

  const atCut = () => cut !== null && position() >= cut;

  const preloadNext = () => {
    const slot = now();
    if (slot.track === null || slot.track + 1 >= tracks.length) return;
    if (spare().track === slot.track + 1 || missed === slot.track + 1) return;
    const known = slot.audio.duration;
    const length = Number.isFinite(known) ? known : tracks[slot.track]!.duration;
    const lead = Math.min(PRELOAD_LEAD_S, length / 2);
    if (length - slot.audio.currentTime <= lead) void put(spare(), slot.track + 1, 0);
  };

  const listen = (slot: Slot) => {
    const mine = () => slot === now();
    const on = (type: string, listener: () => void) => {
      slot.audio.addEventListener(type, listener);
      unlisten.push(() => slot.audio.removeEventListener(type, listener));
    };
    on('playing', () => {
      if (mine()) options.onPlaying?.();
    });
    on('error', () => {
      if (mine()) options.onFailed?.();
      else if (slot.track !== null) {
        missed = slot.track;
        release(slot);
      }
    });
    on('timeupdate', () => {
      if (!mine()) return;
      countListened();
      if (atCut() && !slot.audio.paused) halt();
      options.onPosition?.(position());
      preloadNext();
    });
    on('ended', () => {
      if (!mine() || slot.track === null) return;
      countListened();
      const next = slot.track + 1;
      const end = tracks[slot.track]!.offset + tracks[slot.track]!.duration;
      if (cut !== null && cut <= end) {
        // The stop is where this file ends: the next waits, loaded, at its start.
        if (next < tracks.length) {
          const ready = spare().track === next;
          turnTo(spare());
          if (ready) place(now(), 0);
          else void put(now(), next, 0);
        } else startAt = end;
        options.onPosition?.(Math.min(cut, end));
        options.onStop?.();
        return;
      }
      if (next >= tracks.length) {
        startAt = tracks[slot.track]!.offset + slot.audio.currentTime;
        options.onEnded?.();
        return;
      }
      const ready = spare().track === next;
      turnTo(spare());
      // Straight from the event: a preloaded file starts in the same task the last one ended in.
      // A file that cannot play says so through its `error` event.
      const play = () => (destroyed ? undefined : now().audio.play());
      const playing = ready ? play() : put(now(), next, 0).then(play);
      void playing?.catch(() => undefined);
      options.onPosition?.(tracks[next]!.offset);
    });
  };
  slots.forEach(listen);

  let loading: Promise<void> | null = null;
  /** Loads the file it starts in, once; the element holds it from then on. */
  const load = () => {
    started = true;
    return (loading ??= put(now(), trackAt(startAt), startAt - tracks[trackAt(startAt)]!.offset));
  };

  const drop = () => {
    if (destroyed) return;
    destroyed = true;
    unlisten.splice(0).forEach((stop) => stop());
    slots.forEach(release);
    slots.forEach((slot) => slot.audio.remove?.());
  };

  return {
    preload() {
      if (!destroyed) void load();
    },
    adopt(next) {
      const at = (index: number | null) => {
        const held = index === null ? undefined : tracks[index];
        return held === undefined ? -1 : next.tracks.findIndex((t) => t.url === held.url);
      };
      const playing = at(now().track ?? trackAt(startAt));
      if (destroyed || playing === -1) return false;
      const waiting = at(spare().track);
      if (spare().track !== null && waiting === -1) release(spare());
      ({ tracks } = next);
      ({ playId } = next.progressTarget);
      missed = null;
      if (now().track !== null) now().track = playing;
      if (waiting !== -1) spare().track = waiting;
      return true;
    },
    async play() {
      if (destroyed) return;
      await load();
      if (destroyed) return;
      if (atCut()) {
        halt();
        return;
      }
      await now().audio.play();
    },
    pause() {
      now().audio.pause();
    },
    async seek(to) {
      if (destroyed) return;
      const index = trackAt(to);
      const time = to - tracks[index]!.offset;
      if (!started) {
        startAt = to;
        return;
      }
      if (now().track === index) {
        place(now(), time);
      } else {
        const wasPlaying = !now().audio.paused;
        now().audio.pause();
        const target = spare().track === index ? spare() : now();
        turnTo(target);
        if (target.track === index) place(target, time);
        else await put(target, index, time);
        if (destroyed) return;
        if (wasPlaying) await target.audio.play();
      }
      options.onPosition?.(position());
    },
    get position() {
      return position();
    },
    get listened() {
      countListened();
      return listened;
    },
    setRate(to) {
      countListened();
      rate = to;
      slots.forEach((slot) => applyRate(slot.audio));
    },
    stopAt(to) {
      cut = to;
      if (started && !destroyed && atCut()) halt();
    },
    drop,
    destroy(report) {
      drop();
      closing ??= (async () => {
        if (playId === '') return;
        const api = options.api ?? createApiClient();
        const answered = await api.POST('/api/play/{playId}/close', {
          params: { path: { playId } },
          ...(report === undefined ? {} : { body: report }),
          signal: AbortSignal.timeout(CLOSE_WITHIN_MS),
        });
        if (!reached(answered)) throw new Error('the server could not be reached');
      })();
      return closing;
    },
  };
}
