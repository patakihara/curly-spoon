/**
 * What an app from before a podcast was called one still sends: `show` for its kind, `shows` for a digest's
 * podcasts, and the search's addresses under `/shows`. It is read as today's words before any route sees it,
 * so no rule knows the old ones; answers have today's alone. An app also sends what it kept while it was
 * offline. This goes once no installed app sends them.
 */
import type { FastifyInstance } from 'fastify';

const PATHS = [
  ['/api/search/shows', '/api/search/podcasts'],
  ['/api/search/index-shows', '/api/search/index-podcasts'],
] as const;

/** The address asked for, under today's name. */
export function todaysAddress(url: string): string {
  for (const [old, now] of PATHS) {
    if (url.startsWith(old) && /^(?:[/?]|$)/.test(url.slice(old.length))) {
      return now + url.slice(old.length);
    }
  }
  return url;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const word = (kind: unknown): unknown => (kind === 'show' ? 'podcast' : kind);

/** Has every request's kinds and fields read by today's names. */
export function readOldWords(app: FastifyInstance): void {
  app.addHook('preValidation', (request, _reply, done) => {
    const { query, body } = request;
    const path = request.routeOptions.url;
    if (path === '/api/search' && isObject(query) && query.kinds !== undefined) {
      const { kinds } = query;
      query.kinds = Array.isArray(kinds) ? kinds.map(word) : word(kinds);
    }
    if (path === '/api/sessions/this/commands' && isObject(body) && Array.isArray(body.commands)) {
      for (const command of body.commands as unknown[]) {
        if (isObject(command) && isObject(command.of)) command.of.kind = word(command.of.kind);
      }
    }
    if (path?.startsWith('/api/lists') && isObject(body) && body.shows !== undefined) {
      const { shows } = body;
      delete body.shows;
      body.podcasts ??= shows;
    }
    done();
  });
}
