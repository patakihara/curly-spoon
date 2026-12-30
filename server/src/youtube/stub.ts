/**
 * Whether an episode's file is still a stub: its size is the whole file's, its bytes mostly a hole
 * (mediaserver's podcast stubs, which fill when the file is opened). A channel's episode that is one
 * plays from YouTube instead, at once, rather than wait for the whole file to arrive.
 */
import { statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/** A filled file holds its size to within a block; a stub, two megabytes of it at most. */
const FILLED_SHARE = 0.98;

/**
 * The file as this server sees it, at the same podcast folder and name under its own media folder. False
 * for a file it cannot see: Audiobookshelf then says what becomes of it.
 */
export function isStub(mediaDir: string | null, absPath: string | undefined): boolean {
  if (mediaDir === null || absPath === undefined) return false;
  const file = join(mediaDir, 'Podcasts', basename(dirname(absPath)), basename(absPath));
  const found = statSync(file, { throwIfNoEntry: false });
  return found !== undefined && found.size > 0 && found.blocks * 512 < found.size * FILLED_SHARE;
}
