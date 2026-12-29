/**
 * The signed-in person's lists: listening lists and mixes of books and shows, podcast playlists of
 * episodes, and digests over shows, each shown as it stands now (lists/reader.ts, by the rules in
 * lists/rules.ts). Every change is checked whole before any of it is written, and written in one
 * transaction:
 *
 * - The Digest keeps its name and its shows, and stays: 400 `fixed_list`; its order may change. So does In
 *   Progress, the mix whose titles Auralis keeps (lists/inProgress.ts), brought up to date as it is read.
 * - An entry not indexed, or in a library the person may not open, is 404 whatever its kind, as
 *   is a list not theirs.
 * - A playlist takes episodes, a listening list or a mix books and shows, a digest shows; only a digest
 *   has an order or shows, and its entries are its rule's, never added: 400 `wrong_kind`.
 * - A list holds at most `LIST_ENTRIES_MAX` entries: 400 `list_full` past that.
 * - An entry named twice is kept once, where first named; adding one already on a list keeps it
 *   where it is.
 * - A music list's entries are not set while its import runs (409 `importing`), which would drop the
 *   songs found since they were read, and those it does not show now are kept, last.
 * - A music list takes songs: a streamed song search or an import named, or a Jellyfin track the
 *   person may open; a song goes on no other list (400 `wrong_kind`).
 * - A file of Spotify's data export makes lists and never changes one: a finished import of a file
 *   has nothing newer to read, so importing it again is 409 `imported_from_file`, its songs kept.
 *
 * Autoplay goes by the listening list (lists/listeningList.ts), so a change to one works it out anew on each
 * of the person's devices.
 *
 * A queue playing from a playlist or a music list follows each change to it, on each of the person's
 * devices, written with it in one transaction (queues/followList.ts); once the list is deleted, its
 * entries stay queued on their own. A queue a mix or a digest keeps going has its coming turns worked out
 * anew from what it is now, and once it is deleted, none. A queue never changes a list.
 *
 * Playing a mix (lists/mixes.ts) plays the title whose turn it is, or `start`, one of its titles, and keeps
 * the spoken queue going from then on, as the command `add` of it does; opened, it says what each title plays
 * then, by the same rule. Playing a listening list or
 * playlist (lists/play.ts) plays it now on this device's spoken queue, a music list on its music queue, as
 * the command `add` of the list does: while its import runs again, what that found and then the rest of what
 * it had. A digest plays as a mix does, from `start` (one of its episodes), but in a queue of its own: the
 * spoken queue it replaces is saved, and comes back when its current item, or its next once that finished,
 * is played. Deleting a digest leaves what plays as your own, with your own queue back behind it.
 */
import { randomUUID } from 'node:crypto';
import {
  addListItem,
  createList,
  importList,
  importSpotifyFile,
  reimportList,
  type SkippedPlaylist,
  deleteList,
  getList,
  LIST_ENTRIES_MAX,
  listLists,
  type ListDetail,
  type ListSummary,
  type MediaRef,
  mediaRefKey,
  playList,
  setListItems,
  updateList,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { inProgress } from '../lists/inProgress.js';
import {
  checked,
  digestRows,
  fixedList,
  listFull,
  type ListsContext,
  notFound,
  owned,
  type Reader,
  readerFor,
  shown,
  songs,
  wrongKind,
} from '../lists/reader.js';
import { NOT_A_SPOTIFY_PLAYLIST, spotifyPlaylistId } from '../adapters/spotify/link.js';
import { SpotifyError } from '../adapters/spotify/client.js';
import type { ImportJob, SpotifyReader } from '../lists/import/job.js';
import {
  asQueued,
  filePlaylist,
  given,
  importFor,
  importOf,
  queueImport,
  requeueImport,
  running,
} from '../lists/import/state.js';
import { listRun, nothingToPlay, plays } from '../lists/play.js';
import type { Sessions } from '../queues/sessions.js';
import { Refusal, serve } from '../route.js';
import * as store from '../store/lists.js';
import { keepOffList } from '../store/runs.js';
import type { User } from '../store/users.js';
import { signedIn } from './auth.js';

/** Spotify playlist import: the job, the reader, and whether YouTube Music streaming is on. */
export interface ListImports {
  job: ImportJob;
  spotify: SpotifyReader;
  available: () => boolean;
}

/** The largest export file taken; a real one is about 10 KB a playlist. */
export const SPOTIFY_FILE_MAX_BYTES = 8 * 1024 * 1024;

/** A list's summary, from its detail. */
function summary(list: ListDetail): ListSummary {
  const { shows: _shows, items: _items, import: _import, ...rest } = list;
  return rest;
}

/**
 * The entries of a music list or a mix that it does not show now, as the index lacks them or the person
 * may not open them: a client never saw them, so setting the entries whole keeps them, last.
 */
function unseen(r: Reader, list: store.StoredList): MediaRef[] {
  if (list.kind !== 'music' && list.kind !== 'mix') return [];
  const rows = list.kind === 'music' ? songs(r, list.items) : shown(r, list).items;
  const seen = new Set(rows.map((row) => mediaRefKey(row.ref)));
  return list.items.filter((ref) => !seen.has(mediaRefKey(ref)));
}

export function listRoutes(
  app: FastifyInstance,
  context: ListsContext & { sessions: Sessions; imports: ListImports | null },
): void {
  const { db, sessions } = context;
  const reader = (request: FastifyRequest, named: readonly MediaRef[] = []) =>
    readerFor(context, signedIn(request), named);

  /** One list opened; a mix with what each of its titles plays next on this device. */
  const opened = async (
    request: FastifyRequest,
    r: Reader,
    list: store.StoredList,
  ): Promise<ListDetail> => {
    const detail = shown(r, list);
    if (list.kind !== 'mix') return detail;
    const plays = await sessions.nextIn(signedIn(request), list, r);
    const items = detail.items.map((item) => {
      const next = plays.get(mediaRefKey(item.ref));
      if (next === undefined) return item;
      const { ref, chapter, title } = next;
      return { ...item, next: { ref, ...(chapter === undefined ? {} : { chapter }), title } };
    });
    return { ...detail, items };
  };

  /** A store write, its `FixedList` answered as a refusal, and a list gone since as 404. */
  const written = <T>(write: () => T | null): T => {
    try {
      const done = write();
      if (done === null) throw notFound();
      return done;
    } catch (error) {
      if (error instanceof store.FixedList) throw fixedList();
      throw error;
    }
  };

  serve(app, listLists, async (request) => {
    const r = await reader(request);
    await freshen(request, r);
    return {
      lists: store.listLists(db, r.userId).map((list) => summary(shown(r, list))),
    };
  });

  serve(app, getList, async (request, _reply, _body, { params }) => {
    const r = await reader(request);
    if (owned(r, params.id).inProgress) await freshen(request, r);
    return opened(request, r, owned(r, params.id));
  });

  serve(app, createList, async (request, _reply, body) => {
    const r = await reader(request);
    if (body.kind !== 'digest' && (body.shows !== undefined || body.order !== undefined)) {
      throw wrongKind();
    }
    const shows = checked(r, 'digest', body.shows ?? []);
    const made = store.createList(
      db,
      r.userId,
      {
        kind: body.kind,
        name: body.name,
        items: shows,
        ...(body.order === undefined ? {} : { order: body.order }),
      },
      r.now,
    );
    return opened(request, r, made);
  });

  serve(app, updateList, async (request, _reply, body, { params }) => {
    const r = await reader(request);
    const list = owned(r, params.id);
    const isFixed = list.theDigest || list.inProgress;
    if (isFixed && (body.name !== undefined || body.shows !== undefined)) throw fixedList();
    if (list.kind !== 'digest' && (body.order !== undefined || body.shows !== undefined)) {
      throw wrongKind();
    }
    const shows = body.shows === undefined ? undefined : checked(r, 'digest', body.shows);
    const change = {
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.order === undefined ? {} : { order: body.order }),
    };
    const user = signedIn(request);
    let followed = () => {};
    const updated = written(() =>
      db.transaction(() => {
        let now: store.StoredList | null = list;
        if (Object.keys(change).length > 0) {
          now = store.updateList(db, r.userId, list.id, change, r.now);
        }
        if (now !== null && shows !== undefined) {
          now = store.setListItems(db, r.userId, list.id, shows, r.now);
        }
        if (shows !== undefined || body.order !== undefined) {
          followed = sessions.followList(user, { list: list.id, before: [], after: [] });
        }
        return now;
      })(),
    );
    followed();
    return opened(request, r, updated);
  });

  serve(app, deleteList, async (request, _reply, _body, { params }) => {
    const r = await reader(request);
    const list = owned(r, params.id);
    if (list.theDigest || list.inProgress) throw fixedList();
    const user = signedIn(request);
    const followed = written(() =>
      db.transaction(() => {
        const follow = sessions.followList(user, { deleted: list.id });
        return store.deleteList(db, r.userId, list.id) ? follow : null;
      })(),
    );
    followed();
    sessions.reworkAutoplay(user);
    return { ok: true };
  });

  /**
   * What a change to `list` sets off: autoplay goes by a listening list, so it is worked out anew, and a
   * book taken off the one it plays from joins it no more in the run it is in.
   */
  const relisted = (user: User, list: store.StoredList, refs: readonly MediaRef[]) => {
    if (list.kind !== 'listening') return;
    if (store.listeningList(db, user.id)?.id === list.id) {
      const kept = new Set(refs.map(mediaRefKey));
      const off = list.items.filter((ref) => !kept.has(mediaRefKey(ref)));
      keepOffList(
        db,
        user.id,
        off.map(({ id }) => id),
      );
    }
    sessions.reworkAutoplay(user);
  };

  /**
   * Writes a change to the entries of `list`, and has the queues playing from it follow. A listening list
   * is none: what it changes is autoplay (`relisted`). `whole`, the entries are all the list has from
   * now on, whatever an import that stopped had yet to come to.
   */
  const edited = (
    r: Reader,
    user: User,
    list: store.StoredList,
    write: () => store.StoredList | null,
    { whole = false } = {},
  ): store.StoredList => {
    let followed = () => {};
    const now = written(() =>
      db.transaction(() => {
        const before = asQueued(db, list.id);
        const set = write();
        if (set === null || list.kind === 'listening') return set;
        if (whole) given(db, list.id, { whole });
        const edit = { list: list.id, before, after: asQueued(db, list.id) };
        followed = sessions.followList(user, edit, (ref) => plays(r, list, ref));
        return set;
      })(),
    );
    followed();
    relisted(user, list, now.items);
    return now;
  };

  /** Brings the person's In Progress up to date, and has the queues it keeps going follow. */
  const freshen = async (request: FastifyRequest, r: Reader): Promise<void> => {
    const { list, titles } = await inProgress(r);
    if (titles === null) return;
    edited(r, signedIn(request), list, () => store.setInProgress(db, r.userId, titles, r.now));
  };

  /** A list of the person's, no digest, whose entries may be changed. */
  const entriesOf = (r: Reader, id: string): store.StoredList => {
    const list = owned(r, id);
    if (list.theDigest || list.inProgress) throw fixedList();
    if (list.kind === 'digest') throw wrongKind();
    return list;
  };

  serve(app, addListItem, async (request, _reply, body, { params }) => {
    const r = await reader(request, [body.ref]);
    const list = entriesOf(r, params.id);
    const [ref] = checked(r, list.kind, [body.ref]);
    const key = mediaRefKey(ref!);
    if (list.items.some((item) => mediaRefKey(item) === key)) return opened(request, r, list);
    if (list.items.length >= LIST_ENTRIES_MAX) throw listFull();
    const added = edited(r, signedIn(request), list, () =>
      store.addListItem(db, r.userId, list.id, ref!, r.now),
    );
    return opened(request, r, added);
  });

  serve(app, setListItems, async (request, _reply, body, { params }) => {
    const r = await reader(request, body.refs);
    const list = entriesOf(r, params.id);
    const imported = importOf(db, list.id);
    if (imported !== null && running(imported)) throw new Refusal(409, 'importing');
    const refs = [...checked(r, list.kind, body.refs), ...unseen(r, list)];
    if (refs.length > LIST_ENTRIES_MAX) throw listFull();
    const set = edited(
      r,
      signedIn(request),
      list,
      () => store.setListItems(db, r.userId, list.id, refs, r.now),
      { whole: true },
    );
    return opened(request, r, set);
  });

  serve(app, playList, async (request, _reply, body, { params }) => {
    const caller = signedIn(request);
    const r = await readerFor(context, caller);
    if (owned(r, params.id).inProgress) await freshen(request, r);
    const list = owned(r, params.id);
    if (list.kind === 'music') sessions.giveFound(caller, list.id);
    const tapped = body.start === undefined ? undefined : { ref: body.start };
    if (list.kind === 'mix') {
      const isOn = (ref: MediaRef) => list.items.some((t) => mediaRefKey(t) === mediaRefKey(ref));
      if (tapped !== undefined && !isOn(tapped.ref)) throw notFound();
    } else if (list.kind === 'digest') {
      const episodes = digestRows(r, list);
      if (tapped !== undefined && !episodes.some(({ id }) => id === tapped.ref.id)) {
        throw notFound();
      }
      if (episodes.length === 0) throw nothingToPlay();
    } else {
      const run = listRun(r, { ...list, items: asQueued(db, list.id) }, tapped);
      if (run === 'gone') throw notFound();
      if (run === 'empty') throw nothingToPlay();
    }
    const [played] = await sessions.apply(caller, {
      ...(body.rev === undefined ? {} : { rev: body.rev }),
      sentAt: r.now,
      commands: [
        {
          id: randomUUID(),
          at: r.now,
          type: 'add',
          refs: tapped === undefined ? [] : [tapped],
          how: 'now',
          of: { kind: 'list', list: list.id },
        },
      ],
    });
    if (played?.outcome !== 'applied') throw nothingToPlay();
    return sessions.queueOf(sessions.open(caller), list.kind === 'music' ? 'music' : 'spoken');
  });

  /** Import is on only while YouTube Music streaming is: 409 `medium_unavailable` otherwise. */
  const importing = (): ListImports => {
    const imports = context.imports;
    if (imports === null || !imports.available()) throw new Refusal(409, 'medium_unavailable');
    return imports;
  };

  /** The list's import queued again, the job woken. */
  const reimported = (r: Reader, imports: ListImports, listId: string) => {
    const before = importOf(db, listId);
    if (before === null) throw notFound();
    if (running(before)) throw new Refusal(409, 'importing');
    requeueImport(db, listId, r.now);
    imports.job.wake();
    return shown(r, owned(r, listId));
  };

  serve(app, importList, async (request, _reply, body) => {
    const playlistId = spotifyPlaylistId(body.from);
    if (playlistId === null) throw new Refusal(400, NOT_A_SPOTIFY_PLAYLIST);
    const imports = importing();
    const r = await reader(request);
    const before = importFor(db, r.userId, playlistId);
    if (before !== null) return reimported(r, imports, before.listId);
    let name: string;
    try {
      ({ name } = await imports.spotify.playlistHeader(playlistId));
    } catch (error) {
      if (error instanceof SpotifyError) throw new Refusal(error.status, error.code);
      throw error;
    }
    const made = db.transaction(() => {
      // Asked twice at once, the second finds the first's import made while it read the name.
      const raced = importFor(db, r.userId, playlistId);
      if (raced !== null) return null;
      const list = store.createList(db, r.userId, { kind: 'music', name }, r.now);
      queueImport(db, { listId: list.id, userId: r.userId, playlistId }, r.now);
      return list;
    })();
    if (made === null) throw new Refusal(409, 'importing');
    imports.job.wake();
    return shown(r, owned(r, made.id));
  });

  serve(
    app,
    importSpotifyFile,
    async (request, _reply, { playlists }) => {
      // Streaming may be off: the songs the library holds need none.
      const { imports } = context;
      if (imports === null) throw new Refusal(409, 'medium_unavailable');
      const r = await reader(request);
      const made: store.StoredList[] = [];
      const skipped: SkippedPlaylist[] = [];
      db.transaction(() => {
        for (const playlist of playlists) {
          const { name } = playlist;
          const { playlistId, entries, holdsSongs } = filePlaylist(playlist);
          if (!holdsSongs) skipped.push({ name, reason: 'noSongs' });
          else if (importFor(db, r.userId, playlistId) !== null) {
            skipped.push({ name, reason: 'alreadyImported' });
          } else {
            const list = store.createList(db, r.userId, { kind: 'music', name }, r.now);
            queueImport(db, { listId: list.id, userId: r.userId, playlistId, entries }, r.now);
            made.push(list);
          }
        }
      })();
      imports.job.wake();
      return { lists: made.map((list) => summary(shown(r, list))), skipped };
    },
    { bodyLimit: SPOTIFY_FILE_MAX_BYTES },
  );

  serve(app, reimportList, async (request, _reply, _body, { params }) => {
    const r = await reader(request);
    const { id } = owned(r, params.id);
    const before = importOf(db, id);
    if (before?.fromFile !== true) return reimported(r, importing(), id);
    if (before.state === 'done') throw new Refusal(409, 'imported_from_file');
    if (context.imports === null) throw new Refusal(409, 'medium_unavailable');
    return reimported(r, context.imports, id);
  });
}
