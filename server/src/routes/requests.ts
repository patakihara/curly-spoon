/**
 * Requests, as the person asking sees them. Everyone acts only on requests they are on: any other
 * id answers 404, as if it were not there. A list and a view carry raw values and what the person
 * can do now; releases' details and download handles stay here.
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
import {
  type MediaRef,
  cancelRequest as cancelRequestRoute,
  chooseRelease as chooseReleaseRoute,
  createRequest as createRequestRoute,
  getRequest as getRequestRoute,
  listRequests,
  retryRequest as retryRequestRoute,
  type RequestCandidate,
  type RequestRef,
  type RequestVerb,
  type RequestView,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { indexedRow, topLevelOf } from '../libraryIndex/store.js';
import {
  claimArrival,
  cancelRequest,
  chooseRelease,
  otherReleases,
  pickAnotherRelease,
  type RequestActDeps,
  retryRequest,
  type Wake,
} from '../requests/job.js';
import { heldShow } from '../requests/podcasts/held.js';
import { Refusal, serve } from '../route.js';
import type { ShowCatalogue } from '../search/podcasts.js';
import type { OutsideMusic } from '../music/outside.js';
import {
  arrivedRequests,
  createRequest,
  getRequest,
  joinArrivedRequest,
  liveRequest,
  liveRequestCount,
  peopleOn,
  requestOf,
  requestsListed,
  showsUnderWay,
  saveRequest,
  type StoredRequest,
} from '../store/requests.js';
import type { Channels } from '../youtube/channels.js';
import { artUrl } from './art.js';
import { signedIn } from './auth.js';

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
const pastCancel = ({ medium, state }: StoredRequest) =>
  medium === 'song' && state.status === 'importing';

/** What asking for something takes. */
/** How long a tap on Request waits for the album's release group. */
const MATCH_LIMIT_MS = 1_500;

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
    const indexed = result === null ? undefined : indexedRow(db, result.source, result.id);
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
      art: result !== null && indexed?.hasArt === true ? artUrl(result) : null,
      source: release?.source ?? null,
      size: release?.size ?? null,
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

export function requestRoutes(app: FastifyInstance, deps: RequestDoorDeps & { wake?: Wake }): void {
  const { db, log, steps } = deps;
  const { askFor, viewOf } = requestDoor(deps);

  /** The request a path names, if the signed-in person is on it. */
  const own = (request: FastifyRequest, id: string) => {
    const found = requestOf(db, id, signedIn(request).id, log);
    if (found === null) throw new Refusal(404, 'not_found');
    return found;
  };

  /** The same, for a move only its medium's steps can carry on from. */
  const movable = (request: FastifyRequest, id: string) => {
    const found = own(request, id);
    if (!steps.has(found.medium)) throw new Refusal(409, 'medium_unavailable');
    return found;
  };

  /**
   * The album with its release group, which its search and its import need. One found on YouTube Music is
   * looked up at MusicBrainz, mostly before anyone asks; where that takes longer than a tap may
   * wait, the request's own search does it. One MusicBrainz cannot tell for certain is refused, as
   * another album might come.
   */
  const exactAlbum = async (ref: RequestRef): Promise<RequestRef> => {
    const { youtubeAlbumId, mbid } = ref.target.ids;
    if (youtubeAlbumId === undefined || deps.outside == null) return ref;
    const found = await Promise.race([
      deps.outside.match(youtubeAlbumId).catch(() => undefined),
      new Promise<undefined>((resolve) => {
        setTimeout(() => resolve(undefined), MATCH_LIMIT_MS).unref();
      }),
    ]);
    // The pair is only what this server matched, so a client cannot tie one album to another.
    if (found === undefined) return { ...ref, target: { ...ref.target, ids: { youtubeAlbumId } } };
    if (found === null && mbid === undefined) throw new Refusal(422, 'album_unknown');
    const ids = found === null ? { mbid } : { youtubeAlbumId, mbid: found };
    return { ...ref, target: { ...ref.target, ids } };
  };

  // A song is kept by `POST /keep`, which names it as search did: one door per medium.
  serve(app, createRequestRoute, async (request, _reply, { ref }) => {
    if (ref.medium === 'song') throw new Refusal(400, 'use_keep');
    if (ref.medium === 'album') {
      const { id } = signedIn(request);
      return viewOf(await askFor(id, await exactAlbum(ref), null));
    }
    if (ref.medium !== 'podcast') return viewOf(await askFor(signedIn(request).id, ref, null));
    // Only an iTunes id the server's own iTunes answer gave with this feed is kept.
    // A channel is named by its id alone: its feed is this server's to make.
    const { youtubeChannelId } = ref.target.ids;
    const { itunesId: _unvouched, ...feedOnly } = ref.target.ids;
    const ids =
      youtubeChannelId === undefined
        ? (deps.shows?.confirmed(ref.target.ids) ?? feedOnly)
        : { youtubeChannelId };
    const vouched = { ...ref, target: { ...ref.target, ids } };
    // A show the household holds is followed at once, asking no upstream.
    const asked = await askFor(signedIn(request).id, vouched, heldShow(db, ids));
    // Following a show downloads nothing, so it is done now, not on the job's next turn.
    deps.wake?.now();
    return viewOf(asked);
  });

  serve(app, listRequests, (request) => {
    const { id } = signedIn(request);
    const views = requestsListed(db, id, log).map(viewOf);
    return {
      subscribing: showsUnderWay(db, id, log).map(viewOf),
      inFlight: views.filter((view) => view.status !== 'needsChoice'),
      needsChoice: views.filter((view) => view.status === 'needsChoice'),
    };
  });

  serve(app, getRequestRoute, (request, _reply, _body, { params }) =>
    viewOf(own(request, params.id)),
  );

  serve(app, retryRequestRoute, async (request, _reply, _body, { params }) => {
    movable(request, params.id);
    const retried = await retryRequest(deps, params.id);
    if (retried === null) throw new Refusal(409, 'not_failed');
    return viewOf(retried);
  });

  serve(app, cancelRequestRoute, async (request, _reply, _body, { params }) => {
    const found = own(request, params.id);
    if (found.state.status === 'inLibrary') throw new Refusal(409, 'in_library');
    if (pastCancel(found)) throw new Refusal(409, 'past_cancel');
    await cancelRequest(deps, found, signedIn(request).id);
    return { ok: true };
  });

  // One tap from a failed row makes both moves: back to the choice, then the choice. The candidate
  // is checked first, so a refused tap drops nothing.
  serve(app, chooseReleaseRoute, async (request, _reply, { candidate }, { params }) => {
    const found = movable(request, params.id);
    if (found.state.status === 'failed') {
      if (!otherReleases(found).some(({ id }) => id === candidate)) {
        throw new Refusal(409, 'not_offered');
      }
      await pickAnotherRelease(deps, params.id);
    }
    const chosen = chooseRelease(deps, params.id, candidate);
    if (chosen === null) throw new Refusal(409, 'not_offered');
    return viewOf(chosen);
  });
}
