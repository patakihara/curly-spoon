/**
 * Whose turn is next in a mix. The title whose turn ended longest ago goes next; one that never had a
 * turn goes before those, in the mix's order. A turn is one entry, whatever its length. A title with
 * nothing left is passed over, and the rest carry on. Pure: what each title has left is asked for only as
 * its turn comes.
 */

/**
 * The next `most` turns among `titles`, in the mix's order, as `take` answers each: a title's next thing,
 * null for none. `turned` counts up as turns end; those of `waiting` have their turn before all of these.
 */
export function turns<T>(
  titles: readonly string[],
  turned: ReadonlyMap<string, number>,
  waiting: readonly string[],
  take: (title: string) => T | null,
  most: number,
): T[] {
  const line = [...titles].sort((a, b) => (turned.get(a) ?? 0) - (turned.get(b) ?? 0));
  const toEnd = (title: string) => {
    const at = line.indexOf(title);
    if (at !== -1) line.push(...line.splice(at, 1));
  };
  waiting.forEach(toEnd);
  const next: T[] = [];
  while (next.length < most && line.length > 0) {
    const thing = take(line[0]!);
    if (thing === null) {
      line.shift();
      continue;
    }
    next.push(thing);
    toEnd(line[0]!);
  }
  return next;
}
