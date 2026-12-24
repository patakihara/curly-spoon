import { type Command } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { made } from './commands';
import { createCommandLog, LOG_KEY, type LogStorage } from './log';

/** The browser's storage, which a test can make refuse a write. */
function storage(): LogStorage & { kept: Map<string, string>; full: boolean } {
  const kept = new Map<string, string>();
  return {
    kept,
    full: false,
    getItem: (key) => kept.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new DOMException('full', 'QuotaExceededError');
      kept.set(key, value);
    },
  };
}

const skip = (at: number): Command => made({ type: 'next' }, at);

describe('[M1.queue/e] the log of what the server has yet to answer', () => {
  it('keeps each command in order, with the id and the time it was made with', () => {
    const log = createCommandLog(storage());
    const [a, b, c] = [skip(1), skip(2), skip(3)];
    log.add(a);
    log.add(b, c);
    expect(log.first(200)).toEqual([a, b, c]);
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect(log.first(200).map(({ at }) => at)).toEqual([1, 2, 3]);
  });

  it('hands out the oldest, so many at most, until they are dropped', () => {
    const log = createCommandLog(storage());
    const all = Array.from({ length: 5 }, (_, i) => skip(i));
    log.add(...all);
    expect(log.first(2)).toEqual(all.slice(0, 2));
    log.drop(log.first(2).map(({ id }) => id));
    expect(log.first(2)).toEqual(all.slice(2, 4));
    log.drop(all.map(({ id }) => id));
    expect(log.empty()).toBe(true);
  });

  it('is there for the next page, and for another tab', () => {
    const kept = storage();
    const one = skip(1);
    createCommandLog(kept).add(one);
    expect(createCommandLog(kept).first(1)).toEqual([one]);
  });

  it('leaves out what it cannot read, and starts empty from storage that is no log', () => {
    const kept = storage();
    const one = skip(1);
    kept.setItem(LOG_KEY, JSON.stringify([{ type: 'dance' }, one]));
    expect(createCommandLog(kept).first(9)).toEqual([one]);
    kept.setItem(LOG_KEY, 'not json');
    expect(createCommandLog(kept).empty()).toBe(true);
  });

  it('goes on in the page alone when storage refuses it, losing nothing it held', () => {
    const kept = storage();
    const log = createCommandLog(kept);
    const [a, b] = [skip(1), skip(2)];
    log.add(a);
    kept.full = true;
    log.add(b);
    expect(log.first(9)).toEqual([a, b]);
    log.drop([a.id]);
    expect(log.first(9)).toEqual([b]);
  });

  it('works with no storage at all', () => {
    const log = createCommandLog(null);
    const one = skip(1);
    log.add(one);
    expect(log.first(9)).toEqual([one]);
  });
});
