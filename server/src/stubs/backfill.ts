/**
 * Fills in what Audiobookshelf cannot know of an episode it found as a file: its title, notes, date
 * and address, from its podcast's feed, ported from the old reconciler (stub_reconcile.py
 * `backfill_episode_metadata`). Two kinds of episode need it:
 *
 * - one with no enclosure, which Audiobookshelf never matched to the feed;
 * - one whose title is its file's own tag: Audiobookshelf writes the tags over the episode again
 *   whenever the file's times move, which each hydration and dehydration do.
 *
 * An episode is matched to its feed item by file name, which is made from the item's title, and then
 * by its file's address, or its length and date (match.ts): a shortened feed can hold another episode
 * of the same title. A title is written only over none, the file's own tag or the file's name, so one
 * edited by hand stays. Opens no file: attributes only.
 */
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { EpisodeFill, HeldEpisode } from '../adapters/audiobookshelf/provision.js';
import type { FeedEpisode } from '../adapters/feed/client.js';
import { episodeFilenames } from './filename.js';
import { readStubState } from './format.js';
import type { ReadPodcast } from './job.js';
import { describe } from './logs.js';
import { addressBook, byKey, type FileFacts, holdsEpisode, mayShareDate } from './match.js';
import { isPreviewOf, normTitle, stem, withoutMarker } from './premium.js';

/** Whether an episode is one of the two kinds above. */
export const needsFill = (episode: HeldEpisode): boolean =>
  episode.enclosureUrl === null || (episode.title !== null && episode.title === episode.tagTitle);

/** Whether the title is one Audiobookshelf took from the file, or none. */
const isTitleFromFile = ({ title, tagTitle, filename }: HeldEpisode): boolean => {
  const now = title?.trim() ?? '';
  return now === '' || now === tagTitle?.trim() || now === stem(filename).trim();
};

function fillFrom(episode: FeedEpisode, withTitle: boolean): EpisodeFill {
  return {
    ...(withTitle ? { title: episode.title.trim() } : {}),
    enclosure: {
      url: episode.enclosureUrl!,
      type: episode.enclosureType,
      length: episode.enclosureLength,
    },
    ...(episode.description === null ? {} : { description: episode.description }),
    ...(episode.publishedAt === null
      ? {}
      : {
          pubDate: new Date(episode.publishedAt).toUTCString(),
          publishedAt: episode.publishedAt,
        }),
  };
}

export interface Fill {
  episode: HeldEpisode;
  fill: EpisodeFill;
}

/** What to write to which of a podcast's episodes, in the order Audiobookshelf lists them. */
export function fillsFor(
  held: readonly HeldEpisode[],
  feed: readonly FeedEpisode[],
  folder: string,
): Fill[] {
  const items = feed.filter((episode) => episode.enclosureUrl !== null);
  const named = byKey(items, (e) => episodeFilenames(e.title, e.enclosureUrl!));
  const titled = byKey(items, (e) => [normTitle(e.title)]);
  const at = addressBook(items);

  const factsOf = (episode: HeldEpisode, filename: string): FileFacts => {
    const { duration, pubDate, enclosureUrl: linked } = episode;
    const path = join(folder, filename);
    // Audiobookshelf may still list a file that is gone.
    if (!existsSync(path)) return { address: null, linked, size: null, duration, pubDate };
    const state = readStubState(path);
    const address =
      state.kind === 'stub' ? state.url : state.kind === 'hydrated' ? state.origUrl : null;
    return { address, linked, size: statSync(path).size, duration, pubDate };
  };

  return held.filter(needsFill).flatMap((episode): Fill[] => {
    const { filename } = episode;
    if (filename === null) return [];
    const isOurs = isTitleFromFile(episode);
    const facts = factsOf(episode, filename);
    const item = named.get(filename);
    if (item === undefined) {
      // A file from the podcast's earlier feed, now listed under a marked title: its title alone.
      const again = titled.get(normTitle(stem(filename)));
      if (!isOurs || again == null || isPreviewOf(episode, again)) return [];
      if (!mayShareDate(facts, again)) return [];
      const title = withoutMarker(again.title).trim();
      return title === '' || title === episode.title?.trim() ? [] : [{ episode, fill: { title } }];
    }
    // Where two items share the file name, only the address its audio came from can tell.
    const source = item ?? (facts.address === null ? null : at(facts.address));
    if (source === null || source.title.trim() === '') return [];
    if (!episodeFilenames(source.title, source.enclosureUrl!).includes(filename)) return [];
    if (!holdsEpisode(facts, source, at)) return [];
    if (episode.enclosureUrl !== null && source.title.trim() === episode.title?.trim()) return [];
    return [{ episode, fill: fillFrom(source, isOurs) }];
  });
}

export interface FillAbs {
  podcastEpisodes(itemId: string): Promise<HeldEpisode[]>;
  fillEpisode(podcastId: string, episodeId: string, fill: EpisodeFill): Promise<void>;
}

/** Fills in the episodes of every podcast the pass before could read; answers how many. */
export async function fillEpisodes(
  podcasts: readonly ReadPodcast[],
  { abs, log }: { abs: FillAbs; log: (line: string) => void },
): Promise<number> {
  let filled = 0;
  for (const { podcast, folder, episodes } of podcasts) {
    const name = podcast.title ?? podcast.id;
    try {
      for (const { episode, fill } of fillsFor(
        await abs.podcastEpisodes(podcast.id),
        episodes,
        folder,
      )) {
        try {
          await abs.fillEpisode(podcast.id, episode.id, fill);
          filled += 1;
          log(`stubs job: ${name}: filled in ${JSON.stringify(fill.title ?? episode.title)}`);
        } catch (error) {
          log(`stubs job: ${name}: filling in ${episode.id} failed: ${describe(error)}`);
        }
      }
    } catch (error) {
      log(`stubs job: ${name}: its episodes could not be read: ${describe(error)}`);
    }
  }
  return filled;
}
