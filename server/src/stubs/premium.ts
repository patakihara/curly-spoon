/**
 * What a Patreon feed repeats (stub_reconcile.py `premium_duplicates`): it reposts public episodes as
 * "[AD-FREE]", "[SUBSCRIBER-ONLY]", "[Patreon Early Access]" and so on, and a second copy splits
 * where people are in an episode.
 */
import type { HeldEpisode } from '../adapters/audiobookshelf/provision.js';
import type { FeedEpisode } from '../adapters/feed/client.js';

const PREMIUM_MARKER =
  /(\s*([[(]\s*(ad[- ]?free|subscriber[- ]?only|patreon[- ]?only|premium([- ]?only)?|unlocked|(patreon )?early access)\s*[\])]|-\s*(ad[- ]?free|unlocked premium episode)))+\s*$/i;
const DUP_DURATION_S = 120;
const SAME_DURATION_S = 2;
const DUP_WORD_OVERLAP = 0.5;
/** A public preview this much shorter than the premium episode repeats nothing. */
const PREVIEW_RATIO = 0.6;
const DAY_MS = 24 * 3600 * 1000;

/** A title without the marks a Patreon feed puts at its end. */
export const withoutMarker = (title: string): string => title.replace(PREMIUM_MARKER, '');

/** A title as titles are compared, in any alphabet. Empty for one of signs alone, which matches none. */
export function normTitle(title: string | null): string {
  return withoutMarker((title ?? '').normalize('NFKC'))
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/** The UTC calendar day of a date, as Python's `parsedate_to_datetime(...).date()` reads it. */
function dayOf(ms: number | null): number | null {
  return ms === null ? null : Math.floor(ms / DAY_MS);
}

export function stem(filename: string | null): string {
  if (filename === null) return '';
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

interface Timed {
  readonly duration: number | null;
}

/** Whether `held` is so much shorter than `whole` that it is only a preview of it. */
export const isPreviewOf = (held: Timed, whole: Timed): boolean =>
  Boolean(whole.duration && held.duration && held.duration < whole.duration * PREVIEW_RATIO);

/**
 * The candidates (feed items with no file yet) that repeat an episode ABS holds, or each other.
 * A repeat has the same title or file name once the premium markers go; or a date a day apart at
 * most and a duration 2 s apart, or 2 minutes apart with half its title words shared; never one
 * under 60% of the candidate's length. A candidate under 60% of a held episode, a day apart at most
 * with half its title words shared, is that episode's public preview. Among candidates of one day
 * and duration, only the largest enclosure stays. A candidate dated after the day `titleOnlyAfter`
 * repeats only by its title or file name.
 */
export function premiumDuplicates(
  candidates: readonly FeedEpisode[],
  held: readonly HeldEpisode[],
  titleOnlyAfter?: number,
): Set<FeedEpisode> {
  const lastDay = dayOf(titleOnlyAfter ?? null);
  const have = held.map((e) => {
    const at = e.pubDate === null ? NaN : Date.parse(e.pubDate);
    return {
      title: normTitle(e.title),
      file: normTitle(stem(e.filename)),
      day: dayOf(Number.isNaN(at) ? null : at),
      duration: e.duration,
    };
  });
  const isNamed = (h: { title: string; file: string }, norm: string) =>
    norm !== '' && (norm === h.title || norm === h.file);
  const repeats = (norm: string, day: number | null, duration: number | null): boolean => {
    const words = new Set(norm.split(' ').filter(Boolean));
    for (const h of have) {
      if (isPreviewOf(h, { duration })) continue;
      if (isNamed(h, norm)) return true;
      if (!(day !== null && duration && h.day !== null && h.duration)) continue;
      if (Math.abs(day - h.day) > 1) continue;
      const apart = Math.abs(duration - h.duration);
      if (apart <= SAME_DURATION_S) return true;
      if (duration < h.duration * PREVIEW_RATIO || apart <= DUP_DURATION_S) {
        const other = new Set([...h.title.split(' '), ...h.file.split(' ')].filter(Boolean));
        const shared = [...words].filter((w) => other.has(w)).length;
        if (
          words.size &&
          other.size &&
          shared / Math.min(words.size, other.size) >= DUP_WORD_OVERLAP
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const skip = new Set<FeedEpisode>();
  const groups = new Map<string, FeedEpisode[]>();
  for (const episode of candidates) {
    const day = dayOf(episode.publishedAt);
    if (lastDay !== null && day !== null && day > lastDay) {
      const norm = normTitle(episode.title);
      if (have.some((h) => isNamed(h, norm) && !isPreviewOf(h, episode))) skip.add(episode);
      continue;
    }
    if (repeats(normTitle(episode.title), day, episode.duration)) skip.add(episode);
    else if (day !== null && episode.duration) {
      const key = `${day}/${episode.duration}`;
      groups.set(key, [...(groups.get(key) ?? []), episode]);
    }
  }
  for (const group of groups.values()) {
    group.sort((a, b) => (b.enclosureLength ?? 0) - (a.enclosureLength ?? 0));
    for (const episode of group.slice(1)) skip.add(episode);
  }
  return skip;
}
