/**
 * Finds an album's front cover at the Cover Art Archive: by the release and release group its tags name,
 * else by its title and artist among MusicBrainz's release groups. Both must match, the title without its
 * disc and edition ("Fugazi (CD 1)", "A Sun Came - 2nd Edition"), and where a studio album matches, no
 * other kind of release is taken for it.
 */
import type { Cover, CoverArtClient } from '../adapters/coverart/client.js';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import { plainTitle, searchFold, titleKey } from '../text/fold.js';
import type { Coverless } from './kept.js';

export interface CoverSources {
  musicBrainz: Pick<MusicBrainzClient, 'groupsNamed'>;
  coverArt: Pick<CoverArtClient, 'releaseFront' | 'groupFront'>;
}

/** How many release groups of the same name are asked for a cover. */
const MOST_GROUPS = 3;
/** A dash's edition, which `plainTitle` leaves: "A Sun Came - 2nd Edition". */
const DASHED_EDITION = /\s+-\s+[^-]*\bedition$/i;

export async function findCover(
  { musicBrainz, coverArt }: CoverSources,
  { title, artist, releaseId, groupId }: Coverless,
): Promise<Cover | null> {
  const own = releaseId === null ? null : await coverArt.releaseFront(releaseId);
  if (own !== null) return own;
  const ofGroup = groupId === null ? null : await coverArt.groupFront(groupId);
  if (ofGroup !== null || groupId !== null) return ofGroup;

  const name = plainTitle(title).replace(DASHED_EDITION, '');
  if (name === '' || artist === null || artist === '') return null;
  const { releaseGroups } = await musicBrainz.groupsNamed(name, artist);
  const by = searchFold(artist);
  const same = releaseGroups.filter(
    (group) =>
      titleKey(group.title) === titleKey(name) &&
      group.artistCredit.some((one) => [one.name, one.artistName].map(searchFold).includes(by)),
  );
  const studio = same.filter(
    ({ primaryType, secondaryTypes }) => primaryType === 'Album' && secondaryTypes.length === 0,
  );
  for (const { id } of (studio.length > 0 ? studio : same).slice(0, MOST_GROUPS)) {
    const cover = await coverArt.groupFront(id);
    if (cover !== null) return cover;
  }
  return null;
}
