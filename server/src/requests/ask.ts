/**
 * The one way in to a request, by hand or by itself, and a request as a person sees it.
 *
 * Asking for what is already being got joins that request. If it had failed, joining retries it,
 * as someone has just asked for it, and everyone on it sees it move. What has already reached the
 * library holds no live key, so asking for it finds it there and the person gets their claim.
 *
 * A person may be on only so many requests still under way. Joining counts, as it can make the job do
 * more; asking again for one they are already on does not, and neither does a failed request nor
 * what has reached the library. A kept song being imported is past cancel: its file is the
 * household's as it is placed.
 */
import type {
  MediaRef,
  RequestCandidate,
  RequestRef,
  RequestVerb,
  RequestView,
} from '@auralis/schema';
import { type Channels } from '../youtube/channels.js';
import { type OutsideMusic } from '../catalogues/outsideMusic.js';
import { Refusal } from '../route.js';
import { type RequestActDeps, claimArrival, otherReleases, retryRequest } from './job.js';
import type { ShowCatalogue } from '../catalogues/shows.js';
import {
  type StoredRequest,
  arrivedRequests,
  createRequest,
  getRequest,
  joinArrivedRequest,
  liveRequest,
  liveRequestCount,
  peopleOn,
  saveRequest,
} from '../store/requests.js';
import { artOf } from '../library/art.js';
import { indexedRow, topLevelOf } from '../libraryIndex/store.js';

const candidateOf = ({ id, title, source, size }: StoredRequest['candidates'][number]) =>
  ({ id, title, source, size }) satisfies RequestCandidate;

/** What a person can do to a request where it stands, and the candidates they can take. */
function actions(request: StoredRequest): {
  verbs: RequestVerb[];
  candidates: StoredRequest['candidates'];
} {
  switch (request.state.status) {
    case 'inLibrary':
      return { verbs: [], candidates: [] };
    case 'needsChoice':
      return { verbs: ['choose', 'cancel'], candidates: request.candidates };
    case 'failed': {
      const others = otherReleases(request);
      const verbs: RequestVerb[] = others.length > 0 ? ['retry', 'pickAnother'] : ['retry'];
      return { verbs: [...verbs, 'cancel'], candidates: others };
    }
    default:
      return { verbs: pastCancel(request) ? [] : ['cancel'], candidates: [] };
  }
}

/** A kept song once it is importing: what is placed in Music is the household's, never taken back. */
export const pastCancel = ({ medium, state }: StoredRequest) =>
  medium === 'song' && state.status === 'importing';

/** What asking for something takes. */
export type RequestDoorDeps = RequestActDeps & {
  maxLive: number;
  /** Vouches for a podcast request's iTunes id; with none, no client's iTunes id is kept. */
  shows?: Pick<ShowCatalogue, 'confirmed'>;
  /** Finds the release group of an album named by its page on YouTube Music. */
  outside?: Pick<OutsideMusic, 'match'> | null;
  /** YouTube's channels, which a request for one waits for while YouTube turns the server away. */
  channels?: Pick<Channels, 'audioResting'> | null;
};

/**
 * The one way in to a request, which `POST /requests` and `POST /keep` share: asking for a thing
 * (`askFor`), and a request as a person sees it (`viewOf`).
 */
export function requestDoor(deps: RequestDoorDeps) {
  const { db, log, now, steps, maxLive } = deps;

  const waitsForYoutube = ({ target, state }: StoredRequest) =>
    target.ids.youtubeChannelId !== undefined &&
    (state.status === 'requested' || state.status === 'searching') &&
    (deps.channels?.audioResting() ?? null) !== null;

  const viewOf = (request: StoredRequest): RequestView => {
    const { state, result, release } = request;
    const { verbs, candidates } = steps.has(request.medium)
      ? actions(request)
      : {
          verbs:
            request.state.status === 'inLibrary' || pastCancel(request)
              ? []
              : (['cancel'] as const),
          candidates: [],
        };
    return {
      id: request.id,
      medium: request.medium,
      title: request.target.title,
      creator: request.target.creator,
      art: result === null ? null : artOf(db, result),
      source: release?.source ?? null,
      size: release?.size ?? null,
      ref: { medium: request.medium, target: request.target },
      item: result,
      status: state.status,
      progress: state.status === 'downloading' ? state.progress : null,
      reason: state.status === 'failed' ? state.reason : null,
      verbs: [...verbs],
      candidates: candidates.map(candidateOf),
      ...(waitsForYoutube(request) ? { waiting: 'youtube' as const } : {}),
    };
  };

  /** The same thing's request that has reached the library, still in the index, if any. */
  const arrived = (ref: RequestRef) =>
    arrivedRequests(db, ref, log).find(
      ({ result }) => result !== null && indexedRow(db, result.source, result.id) !== undefined,
    );

  /** A new request that is in the library from the start, as `owned`, with the person's claim. */
  const arrivedAs = (userId: string, ref: RequestRef, owned: MediaRef): StoredRequest =>
    db.transaction(() => {
      const { request } = createRequest(db, userId, ref, now(), log);
      const change = { state: { status: 'inLibrary' as const }, result: owned };
      saveRequest(db, request.id, change, now(), request.version);
      claimArrival(db, userId, ref.medium, topLevelOf(db, owned), now());
      return getRequest(db, request.id)!;
    })();

  /**
   * Asks for a thing for a person: the request already in the library, with their claim on its
   * top-level item; the live one, joined, and retried if it had failed; or a new one. With `owned`,
   * the item the household already holds as this thing, a new request is answered from the library
   * at once: nothing is fetched or placed, and it counts toward no limit.
   */
  const askFor = async (
    userId: string,
    ref: RequestRef,
    owned: MediaRef | null = null,
  ): Promise<StoredRequest> => {
    if (!steps.has(ref.medium)) throw new Refusal(409, 'medium_unavailable');
    const there = arrived(ref);
    if (there?.result != null) {
      joinArrivedRequest(db, there.id, userId, ref, now());
      claimArrival(db, userId, there.medium, topLevelOf(db, there.result), now());
      return there;
    }
    const live = liveRequest(db, ref, log);
    if (live === undefined && owned !== null) return arrivedAs(userId, ref, owned);
    const holdsIt = live !== undefined && peopleOn(db, live.id).includes(userId);
    if (!holdsIt && liveRequestCount(db, userId, log) >= maxLive) {
      throw new Refusal(429, 'too_many_requests');
    }
    const made = createRequest(db, userId, ref, now(), log);
    const retried =
      made.joined && made.request.state.status === 'failed'
        ? await retryRequest(deps, made.request.id)
        : null;
    return retried ?? made.request;
  };

  return { askFor, viewOf };
}
