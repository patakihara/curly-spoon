import { describe, expect, it } from 'vitest';
import { podcastFolderName, podcastPaths } from './place.js';

describe('where a new podcast goes in the Podcasts folder', () => {
  it('names the folder by the title, without the characters a folder name refuses or leading dots', () => {
    expect(podcastFolderName("Dan Carlin's Hardcore History")).toBe(
      "Dan Carlin's Hardcore History",
    );
    expect(podcastFolderName('..Why? A/B: "Tests" <1|2> *now*\\')).toBe('Why AB Tests 12 now');
    expect(podcastFolderName('x'.repeat(200))).toHaveLength(120);
  });

  it('falls back to a plain name when nothing of the title is left', () => {
    expect(podcastFolderName('???')).toBe('Podcast');
  });

  it('tries the folder, then " (2)", then " (3)"', () => {
    expect(podcastPaths('/data/Podcasts', 'Podcast')).toEqual([
      '/data/Podcasts/Podcast',
      '/data/Podcasts/Podcast (2)',
      '/data/Podcasts/Podcast (3)',
    ]);
  });
});
