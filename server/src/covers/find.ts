/**
 * Finds an album's front cover at the Cover Art Archive: by the release and release group its tags name,
 * else by its title and artist among MusicBrainz's release groups. Both must be the same, but for the
 * title's disc and edition ("Fugazi (CD 1)", "A Sun Came - 2nd Edition"). A studio album goes before any
 * other kind, a single is never taken for an album, and of several left only the one of the album's year is.
 * A wrong cover is worse than none, so what stays unclear gets none.
 */
import type { Cover, CoverArtClient } from '../adapters/coverart/client.js';
import { AdapterError } from '../adapters/http/fetch.js';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import { discTitle } from '../adapters/jellyfin/discs.js';
import { searchFold } from '../text/fold.js';
import type { Coverless } from './kept.js';

export interface CoverSources {
  musicBrainz: Pick<MusicBrainzClient, 'groupsNamed'>;
  coverArt: Pick<CoverArtClient, 'releaseFront' | 'groupFront'>;
}

const EDITION_WORD = String.raw`\b(?:edition|remaster(?:ed)?|reissue|deluxe|expanded|bonus tracks?)\b`;
/** An edition in brackets or after a dash, last in a title: "(Deluxe Edition)", " - 2nd Edition". */
const EDITION = new RegExp(
  String.raw`\s*[([][^()[\]]*${EDITION_WORD}[^()[\]]*[)\]]$|\s+-\s+[^-()[\]]*${EDITION_WORD}[^-()[\]]*$`,
  'i',
);
/** What makes it another recording, whatever edition of it: "(Live, Remastered)". */
const OTHER_RECORDING = /\b(?:live|version|remix(?:es|ed)?|acoustic|demos?|instrumental)\b/i;
const VARIOUS = 'various artists';

/** The album's own title, without its disc or edition. */
const albumTitle = (title: string) =>
  (discTitle(title)?.title ?? title)
    .trim()
    .replace(EDITION, (cut) => (OTHER_RECORDING.test(cut) ? cut : ''))
    .trim();

/** A cover, null too where the archive's is no image, too big, or its id is none it knows. */
async function given(asked: Promise<Cover | null>): Promise<Cover | null> {
  try {
    return await asked;
  } catch (error) {
    if (error instanceof AdapterError && (error.kind === 'parse' || error.status === 400))
      return null;
    throw error;
  }
}

export async function findCover(
  { musicBrainz, coverArt }: CoverSources,
  { title, artist, year, releaseId, groupId }: Coverless,
): Promise<Cover | null> {
  const own = releaseId === null ? null : await given(coverArt.releaseFront(releaseId));
  if (own !== null) return own;
  const ofGroup = groupId === null ? null : await given(coverArt.groupFront(groupId));
  if (ofGroup !== null || groupId !== null) return ofGroup;

  const name = albumTitle(title);
  const by = searchFold(artist ?? '');
  if (name === '' || artist === null || by === '' || by === VARIOUS) return null;
  const { releaseGroups } = await musicBrainz.groupsNamed(name, artist);
  const same = releaseGroups.filter(
    (group) =>
      searchFold(group.title) === searchFold(name) &&
      group.primaryType !== 'Single' &&
      group.artistCredit.some((one) => [one.name, one.artistName].map(searchFold).includes(by)),
  );
  const studio = same.filter(
    ({ primaryType, secondaryTypes }) => primaryType === 'Album' && secondaryTypes.length === 0,
  );
  const left = studio.length > 0 ? studio : same;
  const [only, ...others] =
    left.length > 1
      ? left.filter(({ firstReleaseDate }) => firstReleaseDate?.slice(0, 4) === String(year))
      : left;
  return only === undefined || others.length > 0 ? null : given(coverArt.groupFront(only.id));
}
