/**
 * Answers from an upstream, each read once and kept: a good one for `keptMs`, a failed one for a
 * minute, so a session read on every tap does not ask again, nor wait again on an upstream that is
 * down.
 */
const FAILED_MS = 60_000;
/** The most answers kept; past it, the oldest go. */
const MOST_KEPT = 5_000;

export class Kept<T> {
  private readonly answers = new Map<string, { until: number; answer: Promise<T> }>();

  constructor(
    private readonly keptMs: number,
    private readonly now: () => number,
  ) {}

  get(key: string, read: () => Promise<T>): Promise<T> {
    const held = this.answers.get(key);
    return held !== undefined && held.until > this.now() ? held.answer : this.anew(key, read);
  }

  /** Reads it now, whatever is kept, and keeps that. */
  anew(key: string, read: () => Promise<T>): Promise<T> {
    const mine = { until: this.now() + this.keptMs, answer: read() };
    mine.answer.catch(() => (mine.until = Math.min(mine.until, this.now() + FAILED_MS)));
    this.answers.delete(key);
    this.answers.set(key, mine);
    const [oldest] = this.answers.keys();
    if (this.answers.size > MOST_KEPT) this.answers.delete(oldest!);
    return mine.answer;
  }
}
