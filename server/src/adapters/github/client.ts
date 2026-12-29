/**
 * GitHub's releases, for the extractor's update: a repository's newest release, a text published with it,
 * and one of its archives written to disk, within a cap. A redirect is followed only to GitHub's own
 * download hosts. The fetch it is given reaches only the public internet, and follows no redirect itself.
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { FetchLike } from '../http/fetch.js';
import { readCapped } from '../http/publicFetch.js';
import { type Release, releaseSchema } from './schemas.js';

/** The archive is 41 MB; past this the download stops. */
export const MOST_ARCHIVE_BYTES = 120 * 1024 * 1024;
const MOST_TEXT_BYTES = 4 * 1024 * 1024;
const MOST_REDIRECTS = 3;
const ASKED_MS = 120_000;
const USER_AGENT = 'auralis-extractor-update';

/** Where an archive may come from: GitHub, and the host it redirects a download to. */
export const isDownloadHost = (url: URL) =>
  url.protocol === 'https:' &&
  (url.hostname === 'github.com' || /\.githubusercontent\.com$/.test(url.hostname));

/** Something between here and GitHub failed, which says nothing of the version. */
export class NoResult extends Error {}

/** The download itself is at fault: the version is failed, without running anything further. */
export class BadDownload extends Error {}

export class GithubReleases {
  constructor(private readonly fetch: FetchLike) {}

  /** The newest release at a repository's `releases/latest` address. */
  async latest(url: string): Promise<Release> {
    const text = await this.text(url, { accept: 'application/vnd.github+json' });
    const parsed = releaseSchema.safeParse(safeJson(text));
    if (!parsed.success) throw new NoResult('a release answer was not understood');
    return parsed.data;
  }

  /** A GET, following a redirect only to GitHub's own download hosts. */
  private async ask(url: string, headers: Record<string, string>): Promise<Response> {
    let at = url;
    for (let hops = 0; hops <= MOST_REDIRECTS; hops += 1) {
      const signal = AbortSignal.timeout(ASKED_MS);
      let answer: Response;
      try {
        answer = await this.fetch(at, {
          method: 'GET',
          headers: { 'user-agent': USER_AGENT, ...headers },
          redirect: 'manual',
          signal,
        });
      } catch {
        throw new NoResult('GitHub could not be reached');
      }
      if (answer.status < 300 || answer.status >= 400) {
        if (answer.ok) return answer;
        await answer.body?.cancel();
        throw new NoResult(`GitHub answered ${answer.status}`);
      }
      const location = answer.headers.get('location');
      await answer.body?.cancel();
      if (location === null || !URL.canParse(location, at)) break;
      const next = new URL(location, at);
      if (!isDownloadHost(next)) break;
      at = next.href;
    }
    throw new BadDownload('a download led somewhere else');
  }

  /** A text published with a release. */
  async text(url: string, headers: Record<string, string>): Promise<string> {
    const answer = await this.ask(url, headers);
    const bytes = await readCapped(answer, MOST_TEXT_BYTES).catch(() => {
      throw new NoResult('GitHub stopped answering');
    });
    if (bytes === null) throw new BadDownload('an answer is too large');
    return Buffer.from(bytes).toString('utf8');
  }

  /** Streams the archive to `path`, within the cap; its SHA-256. */
  async download(url: string, path: string): Promise<string> {
    const answer = await this.ask(url, {});
    if (answer.body === null) throw new BadDownload('the archive came empty');
    const hash = createHash('sha256');
    const reader = answer.body.getReader();
    const chunks = async function* () {
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read().catch(() => {
            throw new NoResult('the download stopped');
          });
          if (done) return;
          total += value.byteLength;
          if (total > MOST_ARCHIVE_BYTES) throw new BadDownload('the archive is too large');
          hash.update(value);
          yield value;
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    };
    try {
      await pipeline(chunks, createWriteStream(path, { mode: 0o600 }));
    } catch (error) {
      if (error instanceof NoResult || error instanceof BadDownload) throw error;
      throw new NoResult('the archive could not be written');
    }
    return hash.digest('hex');
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
