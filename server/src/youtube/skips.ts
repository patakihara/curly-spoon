/**
 * What players pass over in a YouTube episode, from SponsorBlock. Viewers often mark a video days after it
 * came out, so an answer is kept for `KEPT_MS` only. When SponsorBlock cannot be asked, an older answer
 * stands in for a new one, and nobody asks it again for `FAILED_MS`.
 */
import type { Skip, SkipKind, SkipModes, Skips } from '@auralis/schema';
import type { SponsorblockClient } from '../adapters/sponsorblock/client.js';
import type { SponsorSegment } from '../adapters/sponsorblock/schemas.js';

export const KEPT_MS = 3_600_000;
const MOST_KEPT = 500;
/** Less than the 30 seconds after which a player asks again. */
export const FAILED_MS = 25_000;

/** How far the video may be from its length when a part was marked, in seconds: past it, it was cut since. */
const LENGTH_OFF_S = 3;
/** Two parts with less than this between them are one, and a part shorter than this is not worth a jump. */
const SHORTEST_S = 1;
/** Parts that make up more than this of an episode are a mistake or a prank: it would be over at once. */
const MOST_PASSED = 0.8;

const KINDS = new Map<string, SkipKind>([
  ['sponsor', 'sponsor'],
  ['selfpromo', 'selfpromo'],
  ['interaction', 'reminder'],
  ['intro', 'intro'],
  ['outro', 'outro'],
  ['preview', 'preview'],
  ['hook', 'hook'],
  ['filler', 'filler'],
  ['music_offtopic', 'offtopic'],
]);

/** What a person's `modes` make of the marked parts of an episode of `duration` seconds, or of a length nobody knows. */
export function skipsOf(
  segments: readonly SponsorSegment[],
  duration: number | null,
  modes: SkipModes,
): Pick<Skips, 'skips' | 'asks'> {
  const of = (mode: 'skip' | 'ask') => partsOf(segments, duration, (kind) => modes[kind] === mode);
  const skips = of('skip');
  const asks = of('ask').filter(
    (ask) => !skips.some((skip) => skip.start <= ask.start && ask.end <= skip.end),
  );
  return { skips, asks };
}

/** The parts of the kinds wanted, in order, none touching the next. */
function partsOf(
  segments: readonly SponsorSegment[],
  duration: number | null,
  wants: (kind: SkipKind) => boolean,
): Skip[] {
  const parts = segments.flatMap(({ category, actionType, segment, videoDuration }) => {
    const kind = KINDS.get(category);
    const [from, to] = segment;
    const isOf =
      duration === null ||
      videoDuration === 0 ||
      Math.abs(videoDuration - duration) <= LENGTH_OFF_S;
    if (kind === undefined || !wants(kind) || actionType !== 'skip' || !isOf) return [];
    return [{ kind, start: Math.max(from, 0), end: Math.min(to, duration ?? to) }];
  });
  const skips: Skip[] = [];
  for (const part of parts.sort((a, b) => a.start - b.start)) {
    const last = skips.at(-1);
    if (last !== undefined && part.start - last.end < SHORTEST_S) {
      last.end = Math.max(last.end, part.end);
    } else skips.push({ ...part });
  }
  const length = duration ?? Math.max(0, ...segments.map((one) => one.videoDuration));
  const passed = skips.reduce((sum, { start, end }) => sum + end - start, 0);
  if (length > 0 && passed > length * MOST_PASSED) return [];
  return skips.filter(({ start, end }) => end - start >= SHORTEST_S);
}

export class VideoSkips {
  /** By video, the oldest first. */
  private readonly kept = new Map<string, { at: number; segments: SponsorSegment[] }>();
  private readonly asking = new Map<string, Promise<SponsorSegment[]>>();
  private failed: { at: number; error: unknown } | null = null;

  constructor(
    private readonly deps: { client: Pick<SponsorblockClient, 'segments'>; now: () => number },
  ) {}

  async of(
    videoId: string,
    duration: number | null,
    modes: SkipModes,
  ): Promise<Pick<Skips, 'skips' | 'asks'>> {
    const kept = this.kept.get(videoId);
    if (kept !== undefined && this.deps.now() - kept.at < KEPT_MS) {
      return skipsOf(kept.segments, duration, modes);
    }
    let asked = this.asking.get(videoId);
    if (asked === undefined) {
      asked = this.ask(videoId).finally(() => this.asking.delete(videoId));
      this.asking.set(videoId, asked);
    }
    try {
      return skipsOf(await asked, duration, modes);
    } catch (error) {
      if (kept === undefined) throw error;
      return skipsOf(kept.segments, duration, modes);
    }
  }

  private async ask(videoId: string): Promise<SponsorSegment[]> {
    if (this.failed !== null && this.deps.now() - this.failed.at < FAILED_MS) {
      throw this.failed.error;
    }
    const segments = await this.deps.client.segments(videoId).catch((error: unknown) => {
      this.failed = { at: this.deps.now(), error };
      throw error;
    });
    this.failed = null;
    this.kept.delete(videoId);
    this.kept.set(videoId, { at: this.deps.now(), segments });
    const oldest = this.kept.keys().next().value;
    if (this.kept.size > MOST_KEPT && oldest !== undefined) this.kept.delete(oldest);
    return segments;
  }
}
