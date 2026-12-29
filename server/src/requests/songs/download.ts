/**
 * A kept song's download: its whole stream, staged (`../staging.ts`) in this server's own folder,
 * `<MEDIA_DIR>/.auralis-keep/<instance>/`, beside Music and outside Jellyfin's library. A song played
 * through is in the stream cache, and so makes no upstream call. The read wakes the job when it ends, so
 * the import does not wait for the next turn.
 */
import { z } from 'zod';
import type { JobLog } from '../../jobs/schedule.js';
import { type SongStream, SongStaging } from '../staging.js';
import type { DownloadSteps, DownloadTarget } from '../steps.js';
import { SongDetails } from './search.js';

export interface SongDownloadDeps {
  stream: SongStream;
  /** The staging folder, on the Music folder's filesystem so a staged file links into place. */
  stagingDir: string;
  /** Asks the job for a turn: the read ended. */
  wake: () => void;
  log: JobLog;
}

/** A song's download: which song, then the folders under Music its import made, noted as it makes them. */
export const SongHandle = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/),
  made: z.array(z.string()).optional(),
});
export type SongHandle = z.infer<typeof SongHandle>;

export function songDownload({ stream, stagingDir, wake, log }: SongDownloadDeps): DownloadSteps {
  const staging = new SongStaging({ stream, log, ended: wake });
  const staged = (id: string) => ({ folder: stagingDir, ids: [id] });
  const idOf = (target: DownloadTarget): string =>
    'handle' in target
      ? SongHandle.parse(target.handle).id
      : SongDetails.parse(target.release.details).youtubeMusicId;

  return {
    async start(_request, release) {
      const { youtubeMusicId: id } = SongDetails.parse(release.details);
      staging.start(staged(id));
      return { id } satisfies SongHandle;
    },
    poll: (handle) => staging.poll(staged(SongHandle.parse(handle).id)),
    cancel: (target) => staging.drop(staged(idOf(target))),
  };
}
