/**
 * The stubs' settings, read alike by the sidecar and the pass it starts:
 *
 * - `STUBS_ROOT` (default `/media`): the media, as this process sees it; `STUBS_ABS_ROOT` (default
 *   `/data`): the same folder as Audiobookshelf names it;
 * - `STUBS_CONTROL` (default `/control`): the pause marker and a pass's notes. The sidecar is root, so
 *   nothing else may write here. Never on the media disk, where the sidecar's own process, which
 *   answers every read, would wait for itself;
 * - `STUBS_REQUESTS` (default `/requests`): where the server asks for a pass (requests.ts);
 * - `STUBS_MODE=passive`: allow every read, hydrate nothing, and so return nothing to a stub;
 * - `STUBS_DRY_RUN=1`: a pass says what it would do and changes nothing;
 * - `STUBS_BACK_FROM_PATREON`: podcasts back on their public feed, `<item id>=<YYYY-MM-DD>` by commas,
 *   each with the day it came back;
 * - `ABS_URL` and `ABS_PROVISION_KEY_FILE`: Audiobookshelf; without both, no pass ever runs;
 * - `FEEDS_ORIGIN`: this household's own channel feeds, the one private address read from.
 */
import { join } from 'node:path';

export interface StubsSettings {
  mediaRoot: string;
  absRoot: string;
  pauseMarker: string;
  stuckFile: string;
  requests: string;
  failedFile: string;
  lock: string;
  mode: string | undefined;
  passive: boolean;
  dryRun: boolean;
  backFromPatreon: ReadonlyMap<string, number>;
  abs: { url: string; keyFile: string } | null;
  ownOrigin: string | undefined;
}

function backFromPatreon(text: string): Map<string, number> {
  const podcasts = new Map<string, number>();
  for (const entry of text.split(',').map((part) => part.trim())) {
    if (entry === '') continue;
    const [, id, day] = /^([\w-]+)=(\d{4}-\d{2}-\d{2})$/.exec(entry) ?? [];
    const at = day === undefined ? NaN : Date.parse(`${day}T00:00:00Z`);
    if (id === undefined || Number.isNaN(at)) {
      throw new Error('STUBS_BACK_FROM_PATREON takes <item id>=<YYYY-MM-DD>, separated by commas');
    }
    podcasts.set(id, at);
  }
  return podcasts;
}

export function stubsSettings(env: Readonly<Record<string, string | undefined>>): StubsSettings {
  const control = env['STUBS_CONTROL'] || '/control';
  const url = env['ABS_URL'];
  const keyFile = env['ABS_PROVISION_KEY_FILE'];
  const dryRun = env['STUBS_DRY_RUN']?.trim().toLowerCase() ?? '';
  return {
    mediaRoot: env['STUBS_ROOT'] || '/media',
    absRoot: env['STUBS_ABS_ROOT'] || '/data',
    pauseMarker: join(control, 'pause-hydration'),
    stuckFile: join(control, 'drift-stuck.json'),
    requests: env['STUBS_REQUESTS'] || '/requests',
    failedFile: join(control, 'prefetch-failed.json'),
    lock: join(control, 'pass.pid'),
    mode: env['STUBS_MODE'],
    passive: env['STUBS_MODE']?.trim().toLowerCase() === 'passive',
    dryRun: !['', '0', 'false', 'no'].includes(dryRun),
    backFromPatreon: backFromPatreon(env['STUBS_BACK_FROM_PATREON'] ?? ''),
    abs: url && keyFile ? { url, keyFile } : null,
    ownOrigin: env['FEEDS_ORIGIN'] ? new URL(env['FEEDS_ORIGIN']).origin : undefined,
  };
}
