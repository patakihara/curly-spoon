/**
 * The files due to return to stubs: whole for 7 days and not kept, with everyone's progress on the
 * episode each holds. Whether one does return is decided under its lock, in the process that hydrates
 * (`dehydrateIfDue`), so the two never touch one file at once.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { HeldEpisode, ListenerProgress } from '../adapters/audiobookshelf/provision.js';
import { DEHYDRATE_AFTER_MS, type ProgressRow, readStubState } from './format.js';

export interface DueFile {
  readonly path: string;
  readonly progress: ProgressRow[];
}

/** The due files under the shows' folders, subfolders included. Attributes alone are read. */
export function dueFiles(
  shows: readonly { readonly folder: string; readonly episodes: readonly HeldEpisode[] }[],
  progress: readonly ListenerProgress[],
  local: (absPath: string) => string | null,
  now: number,
): DueFile[] {
  const rowsOf = new Map<string, ProgressRow[]>();
  for (const row of progress) {
    rowsOf.set(row.episodeId, [...(rowsOf.get(row.episodeId) ?? []), row]);
  }
  const due: DueFile[] = [];
  for (const { folder, episodes } of shows) {
    // Audiobookshelf can hold one file as several episodes: progress on any of them counts.
    const byPath = new Map<string, ProgressRow[]>();
    for (const { id, path } of episodes) {
      const here = path === null ? null : local(path);
      if (here !== null) byPath.set(here, [...(byPath.get(here) ?? []), ...(rowsOf.get(id) ?? [])]);
    }
    for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const state = readStubState(path);
      if (state.kind !== 'hydrated' || state.keep || state.hydratedAt === null) continue;
      if (now - state.hydratedAt * 1000 < DEHYDRATE_AFTER_MS) continue;
      due.push({ path, progress: byPath.get(path) ?? [] });
    }
  }
  return due;
}
