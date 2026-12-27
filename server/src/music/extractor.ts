/**
 * Turns a video id into an audio-only stream. When given one, the direct resolve answers first
 * (YouTube's player API, one HTTP call, about 0.1 s, checked live) within three seconds; anything it
 * cannot answer, a live track aside, goes to the extractor (yt-dlp), a process per call. A resolve
 * ahead of a tap asks the direct call alone, never a process, and a tap joins it. No client's text
 * reaches its command line but an id that passed `YT_ID`, and that after `--`. Each child gets a
 * clean environment, no config but what it reads on stdin, no cache and a time limit, and a kill
 * takes its children with it. Tried in order: the default clients with no JS runtime (2.3 s, 56 MiB,
 * checked live), then node as the runtime (6 s, 260 MiB). While a visitor id is held, the first is
 * trimmed: it skips the web page, the `next` call and the HLS manifest, and is handed the id instead
 * (1.2 to 1.4 s on 4 tracks, checked live). Skipping the page met the bot wall only because the page
 * was where the id came from: with no id, or a made-up one, the trimmed run meets it too (checked
 * live), so a bot wall there runs the plain tier untrimmed once. The id goes on the child's stdin as
 * its one config file, never on its command line or in its environment, which other processes can
 * read; yt-dlp prints it nowhere unless asked to be verbose (checked live). At most two plain runs
 * and one node run at once, and one per id. A failure names a reason and nothing of the extractor's
 * output, which can hold a stream's URL. The URL itself stays in memory only, until ten minutes
 * before it expires.
 */
import { type ChildProcess, spawn as nodeSpawn, type SpawnOptions } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import type { DirectResolve } from './direct.js';
import {
  type AudioFormat,
  type AudioInfo,
  InfoRefused,
  parseInfo,
  pickFormat,
  type StreamUrl,
  YT_ID,
} from './schemas.js';

export type ExtractorReason =
  /** The site asks for a sign-in. No update can help. */
  | 'blocked'
  /** This track is gone, or private. Says nothing of the extractor's health. */
  | 'gone'
  /** This track is live now, and a live stream never plays. */
  | 'live'
  /** This track is not out yet. */
  | 'premiere'
  /** This track names no length, which a song always has. */
  | 'noLength'
  /** This track is barred in this country. */
  | 'regionBlocked'
  /** This track needs a membership or a subscription, and no account is used. */
  | 'membersOnly'
  /** It answered, with no audio-only format. */
  | 'noAudio'
  /** The network failed, so nothing is known. */
  | 'unavailable'
  /** Anything else, a time limit among them. */
  | 'extractorError'
  /** The id is not an id; nothing ran. */
  | 'badId';

export class ExtractorFailure extends Error {
  constructor(readonly reason: ExtractorReason) {
    super(`the extractor failed: ${reason}`);
    this.name = 'ExtractorFailure';
  }
}

/** The extractor's two ways of running. */
export type Tier = 'plain' | 'node';

/** What answered a resolve: the direct call, or one of the extractor's tiers. */
export type ResolvedTier = 'direct' | Tier;

/** The direct resolve's whole limit, the visitor id's search included. */
export const DIRECT_LIMIT_MS = 3_000;

/** Asks for a format with no video, so the extractor itself cannot pick a muxed one. */
export const AUDIO_SELECTOR = 'bestaudio[vcodec=none]';

/** A visitor id's form: base64 and its URL escapes, nothing a config line could read otherwise. */
const VISITOR_ID = /^[\w%=-]{8,256}$/;

/**
 * The whole command line, for an id that has passed `YT_ID`. A trimmed plain run also reads its
 * config from stdin, which `trimmedConfig` writes.
 */
export function extractorArgs(id: string, tier: Tier, trimmed = false): string[] {
  return [
    '--no-config',
    '--no-cache-dir',
    '--no-playlist',
    '--dump-json',
    '--format',
    AUDIO_SELECTOR,
    ...(tier === 'node' ? ['--js-runtimes', 'node'] : []),
    ...(tier === 'plain' && trimmed ? ['--config-locations', '-'] : []),
    '--',
    id,
  ];
}

/**
 * What a trimmed run reads on stdin: no web page, `next` call or HLS manifest, and the visitor id
 * the page would have given. Null for anything not shaped like an id.
 */
export function trimmedConfig(visitor: string): string | null {
  if (!VISITOR_ID.test(visitor)) return null;
  return `--extractor-args "youtube:player_skip=webpage,configs,initial_data;visitor_data=${visitor};skip=hls"\n`;
}

const KILL_AFTER_MS = 30_000;
/** An answer is a few hundred KB; past this the child is killed rather than read. */
const MOST_OUTPUT_BYTES = 32 * 1024 * 1024;
/** How long a killed child may take to close its pipes before it is given up on. */
const GIVE_UP_AFTER_KILL_MS = 2_000;
const CHILD_PATH = '/usr/local/bin:/usr/bin:/bin';
const URL_KEPT_UNTIL_BEFORE_EXPIRY_MS = 10 * 60_000;
const MOST_URLS_HELD = 256;

const BOT_WALL = /sign in to confirm|not a bot/i;
const GONE =
  /video (?:is )?unavailable|private video|not available|has been removed|account .*terminated|your age/i;
const NO_FORMAT = /requested format is not available|no video formats found/i;
const REGION =
  /not made this video available in your country|not available in your (?:country|location)/i;
const MEMBERS = /members-only|join this channel|only available to (?:[\w ]+ )?(?:members|premium)/i;
const PREMIERE = /live event will begin|premieres in/i;
/** The site answered, whatever it said, so the network is not at fault. */
const HTTP_ANSWER = /HTTP Error \d{3}/i;
const NETWORK =
  /timed out|connection (?:reset|refused|aborted)|network is unreachable|name resolution|name or service|getaddrinfo|unable to download/i;

/** What a failed run's error lines say of why, warnings aside. The text itself goes no further. */
export function classifyFailure(stderr: string): ExtractorReason {
  const errors = stderr
    .split('\n')
    .filter((line) => line.startsWith('ERROR:'))
    .join('\n');
  if (BOT_WALL.test(errors) && !/your age/i.test(errors)) return 'blocked';
  if (NO_FORMAT.test(errors)) return 'noAudio';
  if (REGION.test(errors)) return 'regionBlocked';
  if (MEMBERS.test(errors)) return 'membersOnly';
  if (PREMIERE.test(errors)) return 'premiere';
  if (GONE.test(errors)) return 'gone';
  if (HTTP_ANSWER.test(errors)) return 'extractorError';
  if (NETWORK.test(errors)) return 'unavailable';
  return 'extractorError';
}

export interface RunResult {
  rc: number | null;
  stdout: string;
  stderr: string;
  /** Killed for its time limit, or for answering too much. */
  killed: boolean;
}

export type SpawnLike = (file: string, args: string[], options: SpawnOptions) => ChildProcess;

/** Kills a process group: a child started `detached` leads its own, with its children in it. */
export const killGroup = (pid: number): void => {
  process.kill(-pid, 'SIGKILL');
};

export interface RunOptions {
  spawn?: SpawnLike;
  kill?: (pid: number) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  /** Written to the child's stdin, which is closed after; with none, stdin is not open at all. */
  stdin?: string;
}

/** One run of a child, to its end or its kill. Never rejects: a child that cannot start has no rc. */
export function runChild(file: string, args: string[], options: RunOptions): Promise<RunResult> {
  const { env, cwd } = options;
  const kill = options.kill ?? killGroup;
  const maxOutput = options.maxOutputBytes ?? MOST_OUTPUT_BYTES;
  return new Promise((resolve) => {
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let total = 0;
    let killed = false;
    let done = false;
    let giveUp: NodeJS.Timeout | undefined;

    const finish = (rc: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(giveUp);
      resolve({
        rc,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        killed,
      });
    };

    let child: ChildProcess;
    try {
      child = (options.spawn ?? nodeSpawn)(file, args, {
        env,
        cwd,
        detached: true,
        stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch {
      finish(null);
      return;
    }
    if (options.stdin !== undefined) {
      // A child that exits without reading closes the pipe; its exit says what happened.
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(options.stdin);
    }

    const stop = () => {
      if (killed || done) return;
      killed = true;
      try {
        if (child.pid !== undefined) kill(child.pid);
      } catch {
        // It has already gone.
      }
      giveUp = setTimeout(() => finish(null), GIVE_UP_AFTER_KILL_MS);
    };
    const timer = setTimeout(stop, options.timeoutMs ?? KILL_AFTER_MS);

    const collect = (into: Buffer[]) => (data: Buffer) => {
      total += data.byteLength;
      if (total > maxOutput) stop();
      else into.push(data);
    };
    child.stdout?.on('data', collect(stdout));
    child.stderr?.on('data', collect(stderr));
    child.on('error', () => finish(null));
    child.on('close', (rc) => finish(rc));
  });
}

/** Runs at most `limit` at once, in the order asked. */
class Gate {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.limit) {
      await new Promise<void>((go) => this.waiting.push(go));
    } else {
      this.running += 1;
    }
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next !== undefined) next();
      else this.running -= 1;
    }
  }
}

/** A stream a play can use. `url` is the only way to it, and it prints as a placeholder. */
export interface ResolvedAudio {
  id: string;
  url: StreamUrl;
  itag: number;
  mime: string;
  /** Bytes, when the extractor named them. */
  size: number | null;
  /** Seconds. */
  duration: number;
  expiresAt: number;
  tier: ResolvedTier;
}

export interface ResolveOptions {
  /** This URL was refused: answer with another, resolving afresh unless one has arrived already. */
  replacing?: StreamUrl;
}

export interface ExtractorOptions {
  /** The binary now in use, read at each run: the daily update moves it. */
  path: () => string;
  /** The child's only home, inside the data folder. */
  home: string;
  now: () => number;
  spawn?: SpawnLike;
  kill?: (pid: number) => void;
  timeoutMs?: number;
  /** Tried first, when given. */
  direct?: DirectResolve;
  /** Told why the direct resolve did not answer: an error's name, never its text. */
  onDirectFailed?: (reason: string) => void;
  /** The visitor id held now, which trims the plain run; null or none runs it untrimmed. */
  visitor?: () => string | null;
  /** Told when a URL is refused before its time, which the visitor id held may be to blame for. */
  onVisitorRefused?: () => void;
}

/** Rejects once `ms` pass; the work itself is left to end on its own, its result unread. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('late')), ms);
  });
  work.catch(() => undefined);
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export class Extractor {
  private readonly plain = new Gate(2);
  private readonly node = new Gate(1);
  /** The resolve running for each id; `ahead` when it asks the direct call alone. */
  private readonly running = new Map<string, { run: Promise<ResolvedAudio>; ahead: boolean }>();
  private readonly urls = new Map<string, ResolvedAudio>();

  constructor(private readonly opts: ExtractorOptions) {}

  /**
   * A stream for `id`: the one in hand while it holds, else a run shared by everyone asking. A run
   * ahead of the tap that is going is joined; if it fails, the extractor answers, once. A URL
   * refused before its time is replaced by the next way of asking, as a second one got the same way
   * is likely refused too: after the direct call the plain tier, untrimmed, since the visitor id held
   * may be what is refused; after the plain tier, node.
   */
  async resolve(id: string, options: ResolveOptions = {}): Promise<ResolvedAudio> {
    const last = this.urls.get(id);
    const refused =
      last !== undefined && last.url === options.replacing && this.opts.now() < last.expiresAt
        ? last.tier
        : null;
    const held = this.held(id, options);
    if (held !== undefined) return held;
    const running = this.running.get(id);
    if (running !== undefined && !running.ahead) return running.run;
    const run =
      running === undefined
        ? this.after(id, refused)
        : running.run.catch((error: unknown) => {
            if (error instanceof ExtractorFailure && error.reason === 'live') throw error;
            return this.extracted(id);
          });
    return this.flight(id, run, false);
  }

  /**
   * A stream for `id` from the direct call alone, before anyone taps it: never a process, so the
   * extractor's gates stay for taps. A held URL or a running resolve answers instead; with no
   * direct call, or when it cannot answer, this throws.
   */
  async resolveAhead(id: string, options: ResolveOptions = {}): Promise<ResolvedAudio> {
    const held = this.held(id, options);
    if (held !== undefined) return held;
    const running = this.running.get(id);
    if (running !== undefined) return running.run;
    const run = this.direct(id).then((audio) => {
      if (audio === null) throw new ExtractorFailure('extractorError');
      this.hold(audio);
      return audio;
    });
    return this.flight(id, run, true);
  }

  /** The URL in hand for `id`, while it holds and was not the one refused. */
  private held(id: string, options: ResolveOptions): ResolvedAudio | undefined {
    if (!YT_ID.test(id)) throw new ExtractorFailure('badId');
    const held = this.urls.get(id);
    if (held === undefined) return undefined;
    const fresh = this.opts.now() < held.expiresAt - URL_KEPT_UNTIL_BEFORE_EXPIRY_MS;
    if (fresh && held.url !== options.replacing) return held;
    this.urls.delete(id);
    return undefined;
  }

  private flight(id: string, work: Promise<ResolvedAudio>, ahead: boolean) {
    const entry = { run: work, ahead };
    entry.run = work.finally(() => {
      if (this.running.get(id) === entry) this.running.delete(id);
    });
    this.running.set(id, entry);
    return entry.run;
  }

  /** A fresh resolve, past the way whose URL was `refused`. */
  private after(id: string, refused: ResolvedTier | null): Promise<ResolvedAudio> {
    if (refused === null) return this.extract(id);
    this.opts.onVisitorRefused?.();
    return refused === 'direct' ? this.extracted(id, true) : this.noded(id);
  }

  private async extract(id: string): Promise<ResolvedAudio> {
    const direct = await this.direct(id);
    if (direct === null) return this.extracted(id);
    this.hold(direct);
    return direct;
  }

  /** The extractor's answer: the plain tier, trimmed while a visitor id is held, then node. */
  private async extracted(id: string, untrimmed = false): Promise<ResolvedAudio> {
    try {
      const audio = await this.plain.run(() =>
        untrimmed ? this.attempt(id, 'plain') : this.plainRun(id),
      );
      this.hold(audio);
      return audio;
    } catch (error) {
      if (!(error instanceof ExtractorFailure)) throw error;
      return this.noded(id);
    }
  }

  private async noded(id: string): Promise<ResolvedAudio> {
    const audio = await this.node.run(() => this.attempt(id, 'node'));
    this.hold(audio);
    return audio;
  }

  /** The direct resolve's answer, or null for the extractor to answer instead. A live track throws. */
  private async direct(id: string): Promise<ResolvedAudio | null> {
    const { direct, onDirectFailed } = this.opts;
    if (direct === undefined) return null;
    try {
      return audioFromInfo(id, await within(direct(id), DIRECT_LIMIT_MS), 'direct');
    } catch (error) {
      if (error instanceof InfoRefused && error.reason === 'live')
        throw new ExtractorFailure('live');
      const late = error instanceof Error && error.message === 'late';
      onDirectFailed?.(late ? 'timeout' : error instanceof Error ? error.name : 'unknown');
      return null;
    }
  }

  /** The plain tier: trimmed with the visitor id held, and on a bot wall untrimmed, once. */
  private async plainRun(id: string): Promise<ResolvedAudio> {
    const visitor = this.opts.visitor?.() ?? null;
    const config = visitor === null ? null : trimmedConfig(visitor);
    if (config === null) return this.attempt(id, 'plain');
    try {
      return await this.attempt(id, 'plain', config);
    } catch (error) {
      if (!(error instanceof ExtractorFailure) || error.reason !== 'blocked') throw error;
      return this.attempt(id, 'plain');
    }
  }

  private async attempt(id: string, tier: Tier, config?: string): Promise<ResolvedAudio> {
    const { home } = this.opts;
    try {
      mkdirSync(home, { recursive: true });
    } catch {
      throw new ExtractorFailure('extractorError');
    }
    const result = await runChild(this.opts.path(), extractorArgs(id, tier, config !== undefined), {
      env: { HOME: home, PATH: CHILD_PATH },
      cwd: home,
      ...(config === undefined ? {} : { stdin: config }),
      ...(this.opts.spawn === undefined ? {} : { spawn: this.opts.spawn }),
      ...(this.opts.kill === undefined ? {} : { kill: this.opts.kill }),
      ...(this.opts.timeoutMs === undefined ? {} : { timeoutMs: this.opts.timeoutMs }),
    });
    if (result.killed) throw new ExtractorFailure('extractorError');
    if (result.rc !== 0) throw new ExtractorFailure(classifyFailure(result.stderr));
    return audioOf(id, result.stdout, tier);
  }

  private hold(audio: ResolvedAudio): void {
    const now = this.opts.now();
    for (const [id, held] of this.urls) {
      if (held.expiresAt <= now) this.urls.delete(id);
    }
    if (this.urls.size >= MOST_URLS_HELD) {
      const oldest = this.urls.keys().next().value;
      if (oldest !== undefined) this.urls.delete(oldest);
    }
    this.urls.set(audio.id, audio);
  }
}

function audioOf(id: string, stdout: string, tier: Tier): ResolvedAudio {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout);
  } catch {
    throw new ExtractorFailure('extractorError');
  }
  let info: AudioInfo;
  try {
    info = parseInfo(raw);
  } catch (error) {
    if (error instanceof InfoRefused) throw new ExtractorFailure(error.reason);
    throw error;
  }
  return audioFromInfo(id, info, tier);
}

/** The format a play uses, of an answer for `id`. Rule 8 has already held: every format is audio. */
function audioFromInfo(id: string, info: AudioInfo, tier: ResolvedTier): ResolvedAudio {
  if (info.id !== id) throw new ExtractorFailure('extractorError');
  const picked: AudioFormat | undefined = pickFormat(info.formats);
  if (picked === undefined) throw new ExtractorFailure('noAudio');
  return {
    id,
    url: picked.url,
    itag: picked.itag,
    mime: picked.mime,
    size: picked.size,
    duration: info.duration,
    expiresAt: picked.expiresAt,
    tier,
  };
}
