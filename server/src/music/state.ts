/**
 * Whether songs from outside the library can play now. Three different tracks failing in five
 * minutes, for a reason that isn't the track's own, or a canary failing on every version, makes streaming
 * unavailable, with the reason kept for admin; any success clears it. YouTube's refusals often last a
 * moment (seen live), so after plays failed it is only for `REST_MS`: then songs are tried again, and
 * one more failure starts the next rest. A failed canary lasts until a check passes. What is held on
 * disk plays regardless, and nothing owned ever comes here.
 */
const FAILURES_TO_FLIP = 3;
const WITHIN_MS = 5 * 60_000;
export const REST_MS = 10_000;

export class StreamingState {
  /** When each track last failed. */
  private failures = new Map<string, number>();
  private why: string | null = null;
  /** When songs may be tried again; null until a success or a passing check. */
  private until: number | null = null;

  constructor(private readonly now: () => number) {}

  get available(): boolean {
    return this.why === null || (this.until !== null && this.now() >= this.until);
  }

  get reason(): string | null {
    return this.why;
  }

  /** A track's play failed, for a reason that could say something of streaming as a whole. */
  playFailed(reason: string, id: string): void {
    const now = this.now();
    for (const [track, at] of this.failures) {
      if (now - at >= WITHIN_MS) this.failures.delete(track);
    }
    this.failures.set(id, now);
    const resting = this.why !== null;
    if (resting ? this.until === null : this.failures.size < FAILURES_TO_FLIP) return;
    this.why = reason;
    this.until = now + REST_MS;
  }

  /** The canary failed on every version. */
  canaryFailed(reason: string): void {
    this.why = reason;
    this.until = null;
  }

  succeeded(): void {
    this.failures.clear();
    this.why = null;
    this.until = null;
  }
}
