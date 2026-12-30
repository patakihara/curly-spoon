/**
 * The files due to return to stubs: whole for 7 days and not kept, with everyone's progress on the
 * episode each holds. Whether one does return is decided under its lock, in the process that hydrates
 * (`dehydrateIfDue`), so the two never touch one file at once.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { HeldEpisode, ListenerProgress } from '../adapters/audiobookshelf/provision.js';
import { DEHYDRATE_AFTER_MS, type ProgressRow, readStubState, type StubState } from './format.js';

export interface DueFile {
  readonly path: string;
  readonly progress: ProgressRow[];
}

/** A path as it is compared: Audiobookshelf and the disk can write one accented letter two ways. */
export const samePath = (path: string): string => path.normalize('NFC');

/**
 * The due files under the podcasts' folders, subfolders included. Attributes alone are read. A file no
 * episode of Audiobookshelf's names is left whole, since nobody can say who is listening to it, and so
 * is one in `next`, which a pass would only fill again.
 */
export function dueFiles(
  podcasts: readonly { readonly folder: string; readonly episodes: readonly HeldEpisode[] }[],
  progress: readonly ListenerProgress[],
  local: (absPath: string) => string | null,
  now: number,
  next: ReadonlySet<string> = new Set(),
): DueFile[] {
  const rowsOf = new Map<string, ProgressRow[]>();
  for (const row of progress) {
    rowsOf.set(row.episodeId, [...(rowsOf.get(row.episodeId) ?? []), row]);
  }
  const due: DueFile[] = [];
  for (const { folder, episodes } of podcasts) {
    // Audiobookshelf can hold one file as several episodes: progress on any of them counts.
    const byPath = new Map<string, ProgressRow[]>();
    for (const { id, path } of episodes) {
      const found = path === null ? null : local(path);
      const here = found === null ? null : samePath(found);
      if (here !== null) byPath.set(here, [...(byPath.get(here) ?? []), ...(rowsOf.get(id) ?? [])]);
    }
    for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      let state: StubState;
      try {
        state = readStubState(path);
      } catch (error) {
        // Gone since the folder was listed.
        if (!existsSync(path)) continue;
        throw error;
      }
      if (state.kind !== 'hydrated' || state.keep || state.hydratedAt === null) continue;
      if (now - state.hydratedAt * 1000 < DEHYDRATE_AFTER_MS) continue;
      const rows = byPath.get(samePath(path));
      if (rows === undefined || next.has(samePath(path))) continue;
      due.push({ path, progress: rows });
    }
  }
  return due;
}
