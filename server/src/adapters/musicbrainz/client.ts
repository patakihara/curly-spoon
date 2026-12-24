/**
 * The MusicBrainz client: a release search, a recording search, a release lookup, and for albums a
 * release group's lookup, its official releases and a release-group search, from `/ws/2` as JSON (`new MusicBrainzClient({ baseUrl, fetch, userAgent, clock? })`). MusicBrainz
 * takes no key; it asks each client to name itself in the User-Agent, and to make about one call a
 * second. It answers 503 when a client goes over (twice in 16 calls at about one a second, checked
 * live). So every call waits its turn in one queue, starting at least 1.1 s after the one before;
 * a 503 waits 2 s and is tried twice more, and a third 503 is `StepUnavailable`. One client serves
 * the whole server (`requests/musicBrainz.ts`), so its queue is the whole server's.
 *
 * Search terms go in quoted Lucene phrases, with brackets left to the caller to drop: MusicBrainz
 * matches "I'm" only as written, not folded to "im" (checked live).
 */
import { type ZodType, type ZodTypeDef } from 'zod';
import { AdapterError, type FetchLike, requestJson } from '../http/fetch.js';
import { stepFailure } from '../http/unavailable.js';
import { StepUnavailable } from '../../requests/steps.js';
import {
  type GroupRelease,
  groupReleasesSchema,
  type RecordingSearch,
  recordingSearchSchema,
  type Release,
  releaseSchema,
  type ReleaseGroup,
  isrcSchema,
  type LinkedRecording,
  linkedRecordingSchema,
  releaseGroupLookupSchema,
  type ReleaseGroupSearch,
  releaseGroupSearchSchema,
  type ReleaseSearch,
  releaseSearchSchema,
  urlSchema,
} from './schemas.js';

export const MUSICBRAINZ_URL = 'https://musicbrainz.org';

/** What Auralis names itself to MusicBrainz: the app, its version and its homepage, no person. */
export const MUSICBRAINZ_USER_AGENT = 'Auralis/0.0.0 ( https://github.com/patakihara/curly-spoon )';

/** The least time from one call's start to the next one's. */
export const MUSICBRAINZ_GAP_MS = 1_100;
/** The wait after a 503 before asking again. */
export const MUSICBRAINZ_BUSY_WAIT_MS = 2_000;
/** How many times one call is asked in all before MusicBrainz counts as unavailable. */
export const MUSICBRAINZ_TRIES = 3;
/** How many rows a search asks for. */
export const MUSICBRAINZ_SEARCH_LIMIT = 25;
/** How many of an artist's albums are asked for. */
export const MUSICBRAINZ_ALBUMS_LIMIT = 100;
/** What a lookup includes: the tracks with their recordings, every artist credit, the group. */
export const RELEASE_INCLUDES = 'recordings+artist-credits+release-groups+media';

/** What a release group's releases include: each medium's format and its tracks' recordings. */
export const GROUP_RELEASE_INCLUDES = 'recordings+media';
/** How many releases one page of a group's releases holds, MusicBrainz's most. */
export const GROUP_RELEASES_PAGE = 100;
/** How many pages of a group's releases are read at most. */
export const GROUP_RELEASES_PAGES = 3;

/** One call's limit; a search took up to 2.1 s and a lookup 3.5 s (checked live). */
const MUSICBRAINZ_LIMIT_MS = 10_000;
/** An answer larger than this is refused rather than read; a 25-row search is about 60 KB. */
const MUSICBRAINZ_MAX_BYTES = 2 * 1024 * 1024;
/**
 * A page of a group's releases with every track is larger: Ghosts I–IV's nine releases, 36 tracks
 * each and more, are 115 KB (checked live), so a full page of 100 such is about 1.3 MB.
 */
const GROUP_RELEASES_MAX_BYTES = 6 * 1024 * 1024;
const BUSY = 503;

/** The time and a wait, so a test can run the queue on a fake clock. */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface MusicBrainzClientOptions {
  baseUrl: string;
  fetch: FetchLike;
  userAgent: string;
  clock?: Clock;
  timeoutMs?: number;
}

export interface ReleaseQuery {
  /** The release's title, brackets dropped. */
  release: string;
  /** One artist of the release. */
  artist: string;
}

export interface RecordingQuery {
  /** The recording's title, brackets dropped. */
  title: string;
  /** One artist of the recording. */
  artist: string;
  /** The range its length must fall in, in milliseconds. */
  fromMs: number;
  toMs: number;
}

/** A quoted Lucene phrase. */
function phrase(value: string): string {
  return `"${value.replace(/[\\"]/g, '\\$&')}"`;
}

/** Lucene's special characters, each escaped, so a person's words are searched as words. */
const LUCENE_SPECIAL = /[+\-&|!(){}[\]^"~*?:\\/]/g;

/** A person's words for a release-group search: Lucene's operators escaped, nothing else. */
export function releaseGroupQuery(words: string): string {
  return words.replace(LUCENE_SPECIAL, '\\$&').replace(/\s+/g, ' ').trim();
}

export function releaseQuery({ release, artist }: ReleaseQuery): string {
  return `release:${phrase(release)} AND artist:${phrase(artist)}`;
}

export function recordingQuery({ title, artist, fromMs, toMs }: RecordingQuery): string {
  const from = Math.max(0, Math.round(fromMs));
  const to = Math.round(toMs);
  return `recording:${phrase(title)} AND artist:${phrase(artist)} AND dur:[${from} TO ${to}]`;
}

export class MusicBrainzClient {
  private readonly clock: Clock;
  /** The end of the queue: the turn of the call asked last. */
  private tail: Promise<void> = Promise.resolve();
  /** The earliest the next call may start. */
  private nextAt = 0;

  constructor(private readonly opts: MusicBrainzClientOptions) {
    this.clock = opts.clock ?? realClock;
  }

  /** Releases whose title and artist match, best score first. */
  searchReleases(query: ReleaseQuery): Promise<ReleaseSearch> {
    return this.get('ws/2/release', releaseSearchSchema, {
      query: releaseQuery(query),
      limit: String(MUSICBRAINZ_SEARCH_LIMIT),
    });
  }

  /** Recordings whose title, artist and length match, each with the releases it is on. */
  searchRecordings(query: RecordingQuery): Promise<RecordingSearch> {
    return this.get('ws/2/recording', recordingSearchSchema, {
      query: recordingQuery(query),
      limit: String(MUSICBRAINZ_SEARCH_LIMIT),
    });
  }

  /** The recordings an ISRC names, each with the addresses linked to it; none when it names none. */
  async recordingsOfIsrc(isrc: string): Promise<LinkedRecording[]> {
    const found = await this.orNull(() =>
      this.get(`ws/2/isrc/${encodeURIComponent(isrc)}`, isrcSchema, { inc: 'url-rels' }),
    );
    return found ?? [];
  }

  /** The ids of the recordings an address is linked to. */
  async recordingsLinkedTo(address: string): Promise<string[]> {
    const found = await this.orNull(() =>
      this.get('ws/2/url', urlSchema, { resource: address, inc: 'recording-rels' }),
    );
    return found ?? [];
  }

  /** One recording with the addresses linked to it; null when gone. */
  recording(id: string): Promise<LinkedRecording | null> {
    return this.orNull(() =>
      this.get(`ws/2/recording/${encodeURIComponent(id)}`, linkedRecordingSchema, {
        inc: 'url-rels',
      }),
    );
  }

  /** One release with its tracks, their recordings, its credits and its group; null when gone. */
  release(id: string): Promise<Release | null> {
    return this.orNull(() =>
      this.get(`ws/2/release/${encodeURIComponent(id)}`, releaseSchema, {
        inc: RELEASE_INCLUDES,
      }),
    );
  }

  /** One release group with its artist credit; null when gone. */
  async releaseGroup(id: string): Promise<ReleaseGroup | null> {
    return this.orNull(() =>
      this.get(`ws/2/release-group/${encodeURIComponent(id)}`, releaseGroupLookupSchema, {
        inc: 'artist-credits',
      }),
    );
  }

  /**
   * A release group's official releases, each medium with its format and its tracks' recordings,
   * read a page of 100 at a time, at most three pages. The answer's count also counts releases
   * that are not official (Ghosts I–IV: 11 counted, 9 listed, recorded), so a page that is not full is the
   * last. A group that is gone has none.
   */
  async releasesOfGroup(id: string): Promise<GroupRelease[]> {
    const releases: GroupRelease[] = [];
    for (let page = 0; page < GROUP_RELEASES_PAGES; page += 1) {
      const found = await this.orNull(() =>
        this.get(
          'ws/2/release',
          groupReleasesSchema,
          {
            'release-group': id,
            status: 'official',
            inc: GROUP_RELEASE_INCLUDES,
            limit: String(GROUP_RELEASES_PAGE),
            offset: String(page * GROUP_RELEASES_PAGE),
          },
          GROUP_RELEASES_MAX_BYTES,
        ),
      );
      if (found === null) break;
      releases.push(...found.releases);
      if (found.releases.length < GROUP_RELEASES_PAGE) break;
    }
    return releases;
  }

  /** Release groups matching a person's words, best score first. */
  searchReleaseGroups(words: string): Promise<ReleaseGroupSearch> {
    return this.get('ws/2/release-group', releaseGroupSearchSchema, {
      query: releaseGroupQuery(words),
      limit: String(MUSICBRAINZ_SEARCH_LIMIT),
    });
  }

  /** The release groups of this title by an artist of this name, best score first. */
  groupsNamed(title: string, artist: string): Promise<ReleaseGroupSearch> {
    return this.get('ws/2/release-group', releaseGroupSearchSchema, {
      query: `releasegroup:${phrase(title)} AND artist:${phrase(artist)}`,
      limit: String(MUSICBRAINZ_SEARCH_LIMIT),
    });
  }

  /** The albums credited to an artist of this name, whoever of that name. */
  albumsBy(artist: string): Promise<ReleaseGroupSearch> {
    return this.get('ws/2/release-group', releaseGroupSearchSchema, {
      query: `artist:${phrase(artist)} AND primarytype:album AND status:official`,
      limit: String(MUSICBRAINZ_ALBUMS_LIMIT),
    });
  }

  /** The answer, or null when MusicBrainz says the id names nothing (400 or 404). */
  private async orNull<T>(ask: () => Promise<T>): Promise<T | null> {
    try {
      return await ask();
    } catch (error) {
      if (error instanceof AdapterError && (error.status === 400 || error.status === 404)) {
        return null;
      }
      throw error;
    }
  }

  /** Waits until this call may start, and keeps the next one 1.1 s behind it. */
  private turn(): Promise<void> {
    const turn = this.tail.then(async () => {
      const wait = this.nextAt - this.clock.now();
      if (wait > 0) await this.clock.sleep(wait);
      this.nextAt = this.clock.now() + MUSICBRAINZ_GAP_MS;
    });
    this.tail = turn;
    return turn;
  }

  private async get<T>(
    path: string,
    schema: ZodType<T, ZodTypeDef, unknown>,
    query: Record<string, string>,
    maxBytes = MUSICBRAINZ_MAX_BYTES,
  ): Promise<T> {
    const base = this.opts.baseUrl.endsWith('/') ? this.opts.baseUrl : `${this.opts.baseUrl}/`;
    const url = new URL(path, base);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    url.searchParams.set('fmt', 'json');
    for (let tries = 1; ; tries += 1) {
      await this.turn();
      try {
        return await requestJson(
          this.opts.fetch,
          url.toString(),
          {
            headers: { 'user-agent': this.opts.userAgent },
            maxBytes,
            timeoutMs: this.opts.timeoutMs ?? MUSICBRAINZ_LIMIT_MS,
          },
          schema,
        );
      } catch (error) {
        // A connection it drops is the same crowd as a 503.
        const busy =
          error instanceof AdapterError && (error.status === BUSY || error.kind === 'network');
        if (!busy) throw stepFailure('musicbrainz', error);
        if (tries >= MUSICBRAINZ_TRIES) {
          throw new StepUnavailable(`musicbrainz: busy ${MUSICBRAINZ_TRIES} times`);
        }
        await this.clock.sleep(MUSICBRAINZ_BUSY_WAIT_MS);
      }
    }
  }
}
