/**
 * A random order that holds: each id has its own place in the order of `seed`, so one that comes or goes
 * moves no other. The id is what stays an item's own: a video's, for its episode (`keptIds`). `shuffle` (`library/sort.ts`) deals a whole list anew instead.
 */

/** Where `id` comes in the order of `seed`: FNV-1a from the seed, then murmur3's last mix. */
function placeOf(seed: number, id: string): number {
  let h = seed ^ 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A new array of `items` in the order of `seed`, each known by `idOf` it. */
export function shuffled<T>(items: readonly T[], seed: number, idOf: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, id: idOf(item), place: placeOf(seed, idOf(item)) }))
    .sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1))
    .map(({ item }) => item);
}
