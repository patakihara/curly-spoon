import { expect, test } from 'vitest';
import { advertsIn, type Frames, spansOf } from './mp3Frames.js';

/** A tenth of a second a frame, each stretch's frames its own but those of the same name. */
function joined(...parts: [name: string, seconds: number][]): Frames {
  const prints = parts.flatMap(([name, seconds]) =>
    Array.from({ length: seconds * 10 }, (_, n) =>
      name === 'silence' ? 1 : name.charCodeAt(0) * 10_000 + n + 2,
    ),
  );
  return { prints, seconds: prints.map(() => 0.1) };
}
const found = (file: Frames, others: Frames[], known: Frames = joined()) =>
  spansOf(file, advertsIn(file, others, new Set(known.prints))).map(({ start, end }) => [
    Math.round(start),
    Math.round(end),
  ]);

const clean = joined(['a', 60], ['b', 60]);

test('what another copy lacks is an advert', () => {
  const file = joined(['x', 30], ['a', 60], ['y', 30], ['b', 60]);
  expect(found(file, [clean])).toEqual([
    [0, 30],
    [90, 120],
  ]);
  expect(found(clean, [file])).toEqual([]);
  const other = joined(['x', 30], ['a', 60], ['z', 30], ['b', 60]);
  expect(found(file, [other])).toEqual([[90, 120]]);
  expect(found(file, [other, clean])).toEqual([
    [0, 30],
    [90, 120],
  ]);
});

test('one that every copy has is known by coming twice, or from another episode', () => {
  const file = joined(['x', 30], ['a', 60], ['x', 30], ['b', 60], ['y', 30]);
  expect(found(file, [file])).toEqual([
    [0, 30],
    [90, 120],
  ]);
  expect(found(file, [file], joined(['y', 30]))).toEqual([
    [0, 30],
    [90, 120],
    [180, 210],
  ]);
});

test('silence and a short jingle come again and again, and are no advert', () => {
  const file = joined(['a', 60], ['silence', 20], ['j', 5], ['b', 60], ['j', 5], ['silence', 20]);
  expect(found(file, [file], joined(['silence', 9]))).toEqual([]);
});

test('a copy of something else says nothing', () => {
  expect(found(clean, [joined(['q', 60])])).toEqual([]);
});
