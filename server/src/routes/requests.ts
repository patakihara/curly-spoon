/**
 * Requests, as the person asking sees them. Everyone acts only on requests they are on: any other
 * id answers 404, as if it were not there. A list and a view carry raw values and what the person
 * can do now; releases' details and download handles stay here.
 * How asking joins, retries and is limited is `requests/ask.ts`.
 */
import {
  cancelRequest as cancelRequestRoute,
  chooseRelease as chooseReleaseRoute,
  createRequest as createRequestRoute,
  getRequest as getRequestRoute,
  listRequests,
  retryRequest as retryRequestRoute,
  type RequestRef,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  cancelRequest,
  chooseRelease,
  otherReleases,
  pickAnotherRelease,
  retryRequest,
  type Wake,
} from '../requests/job.js';
import { heldShow } from '../library/heldShows.js';
import { Refusal, serve } from '../route.js';
import { requestOf, requestsListed, showsUnderWay } from '../store/requests.js';
import { signedIn } from './auth.js';
import { type RequestDoorDeps, pastCancel, requestDoor } from '../requests/ask.js';

/** How long a tap on Request waits for the album's release group. */
const MATCH_LIMIT_MS = 1_500;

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
