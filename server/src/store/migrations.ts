/**
 * Versioned schema migrations, applied in order and recorded in `_migrations`, so reopening a
 * database only ever applies what is new.
 */

import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

export interface Migration {
  id: number;
  name: string;
  up: (db: Database.Database) => void;
}

export const migrations: readonly Migration[] = [
  {
    id: 1,
    name: 'security',
    up: (db) => {
      db.exec(`
        -- Everyone who can sign in, by the household sign-on's login name.
        CREATE TABLE users (
          id         TEXT PRIMARY KEY,
          username   TEXT NOT NULL UNIQUE,
          role       TEXT NOT NULL CHECK (role IN ('admin', 'member')),
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        -- Opaque session cookies. Only a hash of the value is stored, so reading this table
        -- cannot be turned into a valid cookie.
        CREATE TABLE sessions (
          id_hash    TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX idx_sessions_user_id ON sessions(user_id);

        -- The hash of the one-time code that claims the admin role; at most one row.
        CREATE TABLE setup_code (
          only       INTEGER PRIMARY KEY CHECK (only = 1),
          code_hash  TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: 2,
    name: 'sso',
    up: (db) => {
      db.exec(`
        -- The sign-on subject keys a user; setup-only users have none. A setup admin keeps the
        -- role; a directory admin loses it on leaving the directory's admin group.
        ALTER TABLE users ADD COLUMN oidc_issuer TEXT;
        ALTER TABLE users ADD COLUMN oidc_sub TEXT;
        ALTER TABLE users ADD COLUMN role_source TEXT NOT NULL DEFAULT 'setup'
          CHECK (role_source IN ('setup', 'directory'));
        CREATE UNIQUE INDEX idx_users_oidc ON users(oidc_issuer, oidc_sub);

        -- Each browser or app install a user signs in from.
        CREATE TABLE devices (
          id           TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind         TEXT NOT NULL CHECK (kind IN ('web', 'android')),
          name         TEXT NOT NULL,
          created_at   INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
        CREATE INDEX idx_devices_user_id ON devices(user_id);

        -- Every session now belongs to a device; nothing is deployed, so old rows go.
        DROP TABLE sessions;
        CREATE TABLE sessions (
          id_hash    TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          device_id  TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          kind       TEXT NOT NULL CHECK (kind IN ('cookie', 'bearer')),
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX idx_sessions_user_id ON sessions(user_id);
        CREATE INDEX idx_sessions_device_id ON sessions(device_id);

        -- One sign-in in flight: only the state's hash, for ten minutes. A web sign-in also keeps
        -- the hash of the binding cookie that ties it to the browser that started it.
        CREATE TABLE login_requests (
          state_hash    TEXT PRIMARY KEY,
          binding_hash  TEXT,
          nonce         TEXT NOT NULL,
          verifier      TEXT NOT NULL,
          client        TEXT NOT NULL CHECK (client IN ('web', 'android')),
          return_to     TEXT NOT NULL,
          app_challenge TEXT,
          device_id     TEXT,
          expires_at    INTEGER NOT NULL
        );

        -- The one-time code the app swaps for its bearer token, bound to its PKCE challenge.
        CREATE TABLE app_codes (
          code_hash     TEXT PRIMARY KEY,
          user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          device_id     TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          app_challenge TEXT NOT NULL,
          expires_at    INTEGER NOT NULL
        );

        -- Each person's own account on each upstream. The unique pair means two Auralis users
        -- can never hold one upstream account.
        CREATE TABLE upstream_links (
          user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          service          TEXT NOT NULL CHECK (service IN ('abs', 'jellyfin')),
          upstream_user_id TEXT,
          token_ciphertext TEXT,
          upstream_key_id  TEXT,
          state            TEXT NOT NULL CHECK (state IN ('linked', 'unlinked', 'stale', 'error')),
          detail           TEXT,
          updated_at       INTEGER NOT NULL,
          PRIMARY KEY (user_id, service),
          UNIQUE (service, upstream_user_id)
        );
      `);
    },
  },
  {
    id: 3,
    name: 'abs_created',
    up: (db) => {
      db.exec(`
        -- Whether Auralis created this upstream account itself (a missing Audiobookshelf account,
        -- made at the person's first sign-in), rather than finding it.
        ALTER TABLE upstream_links ADD COLUMN created_by_auralis INTEGER NOT NULL DEFAULT 0
          CHECK (created_by_auralis IN (0, 1));
      `);
    },
  },
  {
    id: 4,
    name: 'app_state',
    up: (db) => {
      db.exec(`
        -- The app's own state for its sign-in, handed back to it with the one-time code.
        ALTER TABLE login_requests ADD COLUMN app_state TEXT;
      `);
    },
  },
  {
    id: 5,
    name: 'library_index',
    up: (db) => {
      db.exec(`
        -- The household's Audiobookshelf and Jellyfin libraries, mirrored by the index job. Files
        -- are stored once for everyone, so nothing here belongs to one person. A row is keyed like
        -- a MediaRef; an episode or track points at its show or album and goes with it.
        CREATE TABLE index_items (
          source           TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id      TEXT NOT NULL,
          kind             TEXT NOT NULL
            CHECK (kind IN ('book', 'show', 'episode', 'album', 'track')),
          parent_id        TEXT,
          library_id       TEXT,
          title            TEXT NOT NULL,
          creators         TEXT NOT NULL,
          series           TEXT NOT NULL,
          genres           TEXT NOT NULL,
          position         INTEGER,
          disc             INTEGER,
          duration         REAL,
          year             INTEGER,
          published_at     INTEGER,
          upstream_version TEXT,
          -- A hash of everything above: a row is written only when it changes, and then its
          -- version goes up by one and updated_at moves.
          content_hash     TEXT NOT NULL,
          version          INTEGER NOT NULL,
          created_at       INTEGER NOT NULL,
          updated_at       INTEGER NOT NULL,
          PRIMARY KEY (source, upstream_id),
          FOREIGN KEY (source, parent_id)
            REFERENCES index_items(source, upstream_id) ON DELETE CASCADE
        );
        CREATE INDEX idx_index_items_parent ON index_items(source, parent_id);
        CREATE INDEX idx_index_items_kind_title ON index_items(kind, title);

        -- External ids by scheme (asin, feed_url, musicbrainz_album, ...), for matching.
        CREATE TABLE index_ids (
          source      TEXT NOT NULL,
          upstream_id TEXT NOT NULL,
          scheme      TEXT NOT NULL,
          value       TEXT NOT NULL,
          PRIMARY KEY (source, upstream_id, scheme),
          FOREIGN KEY (source, upstream_id)
            REFERENCES index_items(source, upstream_id) ON DELETE CASCADE
        );
        CREATE INDEX idx_index_ids_value ON index_ids(scheme, value);

        -- When each top-level item's full answer was last read, and the change marker it had.
        CREATE TABLE index_sync (
          source           TEXT NOT NULL,
          upstream_id      TEXT NOT NULL,
          upstream_version TEXT,
          checked_at       INTEGER NOT NULL,
          PRIMARY KEY (source, upstream_id),
          FOREIGN KEY (source, upstream_id)
            REFERENCES index_items(source, upstream_id) ON DELETE CASCADE
        );

        -- One row per run of the job and source, for the admin jobs page.
        CREATE TABLE index_runs (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          started_at  INTEGER NOT NULL,
          finished_at INTEGER NOT NULL,
          complete    INTEGER NOT NULL CHECK (complete IN (0, 1)),
          error       TEXT,
          fetched     INTEGER NOT NULL,
          inserted    INTEGER NOT NULL,
          updated     INTEGER NOT NULL,
          unchanged   INTEGER NOT NULL,
          removed     INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: 6,
    name: 'episode_order',
    up: (db) => {
      db.exec(`
        -- A show's episode order, from its feed's itunes:type: oldest first when serial, newest
        -- first when episodic; unknown, played newest first, until a read of its feed succeeds.
        -- Null on every row but a show.
        ALTER TABLE index_items ADD COLUMN episode_order TEXT
          CHECK (episode_order IN ('serial', 'episodic', 'unknown'));

        -- Feeds the index could not read, per run.
        ALTER TABLE index_runs ADD COLUMN feeds_failed INTEGER NOT NULL DEFAULT 0;

        -- Every show is read again on the next run, so its order and its episodes' dates come
        -- from its feed.
        DELETE FROM index_sync WHERE (source, upstream_id) IN
          (SELECT source, upstream_id FROM index_items WHERE kind = 'show');
      `);
    },
  },
  {
    id: 7,
    name: 'listening_sessions',
    up: (db) => {
      db.exec(`
        -- What plays on one device, made on its first use and gone with the device. ('sessions'
        -- are sign-in sessions.) The queue the controls drive, the queue to land on once the
        -- current item ends, and the queue style, which migration 15 moves to user_settings.
        -- rev goes up on every write; a write from an older rev is refused.
        CREATE TABLE listening_sessions (
          device_id            TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
          user_id              TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          active               TEXT NOT NULL CHECK (active IN ('music', 'spoken')),
          switch_after_current TEXT CHECK (switch_after_current IN ('music', 'spoken')),
          queue_style          TEXT NOT NULL DEFAULT 'youtube'
            CHECK (queue_style IN ('youtube', 'spotify')),
          rev                  INTEGER NOT NULL CHECK (rev >= 0),
          updated_at           INTEGER NOT NULL,
          -- The track music's radio run was asked for; its tracks are in radio_tracks.
          radio_seed_source    TEXT CHECK (radio_seed_source IN ('abs', 'jellyfin')),
          radio_seed_id        TEXT,
          -- When autoplay's picks were last worked out (ms); NULL until they first are.
          autoplay_at          INTEGER,
          CHECK ((radio_seed_source IS NULL) = (radio_seed_id IS NULL))
        );
        CREATE INDEX idx_listening_sessions_user_id ON listening_sessions(user_id);

        -- Each queue's entries: its current item (at most one, kept while the queue is paused),
        -- your queue, and what is left of Spotify style's playing-from. chapter says which
        -- entry of a book this is. The current item carries the device's last position in it,
        -- in ms, and when that was taken; an item of your queue keeps the one it had when it
        -- was last current. walk marks the entries of a walk Back started, which Forward
        -- plays first, in queue order (across the two queues, lowest first); replay_of is the
        -- play (play_history seq) an entry plays again, which ending it does not record twice;
        -- after, on a current item, is the play that played immediately before it.
        CREATE TABLE queue_items (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          segment     TEXT NOT NULL CHECK (segment IN ('current', 'user', 'context')),
          ord         INTEGER NOT NULL CHECK (ord >= 0),
          item_id     TEXT NOT NULL,
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id TEXT NOT NULL,
          chapter     INTEGER CHECK (chapter >= 0),
          position_ms INTEGER CHECK (position_ms >= 0),
          position_at INTEGER,
          walk        INTEGER,
          replay_of   INTEGER CHECK (replay_of >= 0),
          after       INTEGER CHECK (after >= 0),
          PRIMARY KEY (device_id, queue, segment, ord),
          UNIQUE (device_id, item_id),
          CHECK (segment <> 'current' OR ord = 0),
          CHECK ((position_ms IS NULL) = (position_at IS NULL)),
          CHECK (segment = 'user' OR walk IS NULL),
          CHECK (segment = 'current' OR after IS NULL),
          CHECK (segment <> 'context' OR (position_ms IS NULL AND replay_of IS NULL))
        );

        -- The album, playlist, show or book a queue plays from, kept on the session once its
        -- list runs out: autoplay continues from it.
        CREATE TABLE playing_from (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          kind        TEXT NOT NULL CHECK (kind IN ('album', 'playlist', 'show', 'book')),
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id TEXT NOT NULL,
          PRIMARY KEY (device_id, queue)
        );

        -- What each device played, for Back; append-only, and only the newest plays are kept.
        -- after is the play each one followed, so Back retraces the order things played.
        CREATE TABLE play_history (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          seq         INTEGER NOT NULL CHECK (seq >= 0),
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id TEXT NOT NULL,
          chapter     INTEGER CHECK (chapter >= 0),
          played_at   INTEGER NOT NULL,
          after       INTEGER CHECK (after >= 0),
          PRIMARY KEY (device_id, seq)
        );

        -- Autoplay's pick for each queue, worked out ahead from the item it follows (after_*),
        -- so a step never waits on an upstream: what plays once that item ends with nothing
        -- queued after it. No source when nothing is left.
        CREATE TABLE autoplay_picks (
          device_id         TEXT NOT NULL
            REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue             TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          after_source      TEXT NOT NULL CHECK (after_source IN ('abs', 'jellyfin')),
          after_upstream_id TEXT NOT NULL,
          after_chapter     INTEGER CHECK (after_chapter >= 0),
          source            TEXT CHECK (source IN ('abs', 'jellyfin')),
          upstream_id       TEXT,
          chapter           INTEGER CHECK (chapter >= 0),
          PRIMARY KEY (device_id, queue),
          CHECK ((source IS NULL) = (upstream_id IS NULL)),
          CHECK (source IS NOT NULL OR chapter IS NULL)
        );

        -- Music's radio run: the tracks Instant Mix answered for the session's radio seed, in
        -- its order, kept until every one has played.
        CREATE TABLE radio_tracks (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          ord         INTEGER NOT NULL CHECK (ord >= 0),
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id TEXT NOT NULL,
          PRIMARY KEY (device_id, ord)
        );
      `);
    },
  },
  {
    id: 8,
    name: 'jellyfin_library',
    up: (db) => {
      db.exec(`
        -- Jellyfin albums are paged per music library, and each album and track keeps its
        -- library's id, as Audiobookshelf items do: a person's lists hold only the libraries they
        -- may see. Every album, with its tracks, is read again on the next run to fill it in.
        DELETE FROM index_sync WHERE source = 'jellyfin';
        CREATE INDEX idx_index_items_kind_library ON index_items(kind, library_id);
      `);
    },
  },
  {
    id: 9,
    name: 'index_has_art',
    up: (db) => {
      db.exec(`
        -- Whether the upstream has art for a book, show or album: only those get an art link.
        -- Every item is read again on the next run to fill it in.
        ALTER TABLE index_items ADD COLUMN has_art INTEGER NOT NULL DEFAULT 0;
        DELETE FROM index_sync;
      `);
    },
  },
  {
    id: 10,
    name: 'search_index',
    up: (db) => {
      const fts5 = db.prepare("SELECT 1 FROM pragma_module_list WHERE name = 'fts5'").get();
      if (fts5 === undefined) throw new Error('search needs SQLite built with FTS5');
      db.exec(`
        -- Each indexed row's searchable text: the words of its title, people and series, its
        -- kind, and the artists, authors and series it names (JSON), written by the index's own
        -- code (libraryIndex/searchText.ts), which also fills in rows missing or written by an older fold
        -- when the database opens. Its own id is the full-text row id: index_items' rowid can
        -- change on VACUUM. It goes with its index row.
        CREATE TABLE search_items (
          id           INTEGER PRIMARY KEY,
          source       TEXT NOT NULL,
          upstream_id  TEXT NOT NULL,
          kind         TEXT NOT NULL,
          title        TEXT NOT NULL,
          people       TEXT NOT NULL,
          series       TEXT NOT NULL,
          names        TEXT NOT NULL,
          text_version INTEGER NOT NULL,
          UNIQUE (source, upstream_id),
          FOREIGN KEY (source, upstream_id)
            REFERENCES index_items(source, upstream_id) ON DELETE CASCADE
        );
        -- Titles starting with a query's words, the first tiers of a search, read off this index;
        -- with kind and ref, suggestions group a title's rows by kind in its order.
        CREATE INDEX idx_search_items_title ON search_items(title, kind, source, upstream_id);

        -- Words of the folded text, and their two- and three-letter prefixes. The text is folded
        -- already, so the tokenizer only splits it into words.
        CREATE VIRTUAL TABLE search_fts USING fts5(
          title, people, series,
          content = 'search_items', content_rowid = 'id',
          tokenize = 'unicode61 remove_diacritics 0', prefix = '2 3'
        );
        CREATE TRIGGER search_items_insert AFTER INSERT ON search_items BEGIN
          INSERT INTO search_fts (rowid, title, people, series)
            VALUES (new.id, new.title, new.people, new.series);
        END;
        CREATE TRIGGER search_items_delete AFTER DELETE ON search_items BEGIN
          INSERT INTO search_fts (search_fts, rowid, title, people, series)
            VALUES ('delete', old.id, old.title, old.people, old.series);
        END;
        -- Only when the words change: a row rewritten at a new version with the same words
        -- keeps its full-text entry.
        CREATE TRIGGER search_items_update AFTER UPDATE ON search_items
        WHEN old.title <> new.title OR old.people <> new.people OR old.series <> new.series
        BEGIN
          INSERT INTO search_fts (search_fts, rowid, title, people, series)
            VALUES ('delete', old.id, old.title, old.people, old.series);
          INSERT INTO search_fts (rowid, title, people, series)
            VALUES (new.id, new.title, new.people, new.series);
        END;
      `);
    },
  },
  {
    id: 11,
    name: 'recent_searches',
    up: (db) => {
      db.exec(`
        -- Each person's recent searches, shared by their devices: one per search words, in the
        -- form last typed. Only the newest are kept (store/recentSearches.ts).
        CREATE TABLE recent_searches (
          user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          words       TEXT NOT NULL,
          query       TEXT NOT NULL,
          searched_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, words)
        );
      `);
    },
  },
  {
    id: 12,
    name: 'index_has_lyrics',
    up: (db) => {
      db.exec(`
        -- Whether Jellyfin holds lyrics for a track, so lyrics are asked of it only then. Every
        -- item is read again on the next run to fill it in.
        ALTER TABLE index_items ADD COLUMN has_lyrics INTEGER NOT NULL DEFAULT 0;
        DELETE FROM index_sync;
      `);
    },
  },
  {
    id: 13,
    name: 'lyrics',
    up: (db) => {
      db.exec(`
        -- Each track's lyrics as last resolved, shared by the household like the index
        -- (lyrics/kept.ts). origin is null exactly when status is none; lines is JSON
        -- [{start: seconds | null, text}], [] for instrumental and none. item_version is the
        -- track's index version the answer was resolved for.
        CREATE TABLE lyrics (
          source       TEXT NOT NULL,
          upstream_id  TEXT NOT NULL,
          status       TEXT NOT NULL CHECK (status IN ('synced', 'plain', 'instrumental', 'none')),
          origin       TEXT CHECK (origin IN ('jellyfin', 'lrclib')),
          lines        TEXT NOT NULL,
          lrclib_id    INTEGER,
          item_version INTEGER NOT NULL,
          resolved_at  INTEGER NOT NULL,
          PRIMARY KEY (source, upstream_id),
          FOREIGN KEY (source, upstream_id)
            REFERENCES index_items (source, upstream_id) ON DELETE CASCADE,
          CHECK ((origin IS NULL) = (status = 'none'))
        );
      `);
    },
  },
  {
    id: 14,
    name: 'lists',
    up: (db) => {
      db.exec(`
        -- Each person's lists that aren't queues (store/lists.ts): listening lists, podcast
        -- playlists and digests. all_shows marks The Digest, the one digest over every
        -- subscription, one per person; play_order is a digest's, oldest or newest first.
        CREATE TABLE lists (
          id         TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind       TEXT NOT NULL CHECK (kind IN ('listening', 'playlist', 'digest')),
          name       TEXT NOT NULL,
          all_shows  INTEGER NOT NULL DEFAULT 0 CHECK (all_shows IN (0, 1)),
          play_order TEXT CHECK (play_order IN ('oldest', 'newest')),
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          CHECK ((play_order IS NOT NULL) = (kind = 'digest')),
          CHECK (all_shows = 0 OR kind = 'digest')
        );
        CREATE INDEX idx_lists_user_id ON lists(user_id);
        CREATE UNIQUE INDEX idx_lists_the_digest ON lists(user_id) WHERE all_shows = 1;

        -- A list's entries in order, or a custom digest's shows. No key into the index: an entry
        -- the index no longer holds is left out on read, so a re-index never loses it.
        CREATE TABLE list_items (
          list_id     TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
          ord         INTEGER NOT NULL CHECK (ord >= 0),
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id TEXT NOT NULL,
          PRIMARY KEY (list_id, ord)
        );

        -- Episodes Auralis marked played for a person (a digest's, as it moves on), and when:
        -- one newer than the upstream's own progress hides the episode from lists. Until the
        -- upstream has taken the mark (confirmed), it hides the episode whatever the upstream says.
        -- sent_at is when it was last sent there, and failures how many sends it refused.
        CREATE TABLE played_marks (
          user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          upstream_id TEXT NOT NULL,
          marked_at   INTEGER NOT NULL,
          confirmed   INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
          sent_at     INTEGER,
          failures    INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
          PRIMARY KEY (user_id, source, upstream_id)
        );

        -- The spoken queues a device put aside on entering a digest's queue: owner is '' for
        -- your own queue, or the digest's id for a digest's. queue is a SessionQueue and
        -- autoplay the queue's autoplay pick or null, both JSON, read back through zod.
        CREATE TABLE saved_queues (
          device_id TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          owner     TEXT NOT NULL,
          queue     TEXT NOT NULL,
          autoplay  TEXT,
          saved_at  INTEGER NOT NULL,
          PRIMARY KEY (device_id, owner)
        );

        -- The digest whose queue the spoken queue is now, or null for your own.
        ALTER TABLE listening_sessions ADD COLUMN spoken_digest TEXT
          REFERENCES lists(id) ON DELETE SET NULL;

        -- The digest a play was played in, or null. It outlives the digest: a digest's plays
        -- never move your place in a show, even once the digest is gone.
        ALTER TABLE play_history ADD COLUMN list_id TEXT;

        -- The digest whose rule put a queue entry there, or null: only those entries play as
        -- the digest's. Cleared when the digest is deleted.
        ALTER TABLE queue_items ADD COLUMN list_id TEXT;
      `);
    },
  },
  {
    id: 15,
    name: 'user_settings',
    up: (db) => {
      db.exec(`
        -- Each person's settings (store/settings.ts), one row per person, none until they change
        -- one: a person with no row has the defaults. The autoplay switches are per queue. The
        -- queue style is always written, so it has no default here.
        CREATE TABLE user_settings (
          user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          theme           TEXT NOT NULL DEFAULT 'system'
                            CHECK (theme IN ('system', 'light', 'dark')),
          queue_style     TEXT NOT NULL CHECK (queue_style IN ('youtube', 'spotify')),
          autoplay_music  INTEGER NOT NULL DEFAULT 1 CHECK (autoplay_music IN (0, 1)),
          autoplay_spoken INTEGER NOT NULL DEFAULT 1 CHECK (autoplay_spoken IN (0, 1)),
          first_run_done  INTEGER NOT NULL DEFAULT 0 CHECK (first_run_done IN (0, 1)),
          updated_at      INTEGER NOT NULL
        );

        -- The queue style was each device's own: each person keeps the one of the session they
        -- changed last, and the sessions read it from here from now on.
        INSERT INTO user_settings (user_id, queue_style, updated_at)
          SELECT user_id, queue_style, updated_at FROM (
            SELECT user_id, queue_style, updated_at, row_number() OVER (
              PARTITION BY user_id ORDER BY updated_at DESC, device_id
            ) AS newest
            FROM listening_sessions
          ) WHERE newest = 1;
        ALTER TABLE listening_sessions DROP COLUMN queue_style;
      `);
    },
  },
  {
    id: 16,
    name: 'requests',
    up: (db) => {
      db.exec(`
        -- Requests (store/requests.ts): what is being got onto the household's servers, where
        -- it stands, and what its medium's steps keep. The release, candidates and download
        -- handle stay on the server; a client sees a candidate's id. step_key is the idempotency
        -- key of a step under way; version counts saves, so a save after a wait can tell that
        -- the row moved on.
        CREATE TABLE requests (
          id            TEXT PRIMARY KEY,
          medium        TEXT NOT NULL CHECK (medium IN ('book', 'album', 'song', 'podcast')),
          target        TEXT NOT NULL,
          status        TEXT NOT NULL CHECK (status IN ('requested', 'searching', 'needsChoice',
                          'queued', 'downloading', 'importing', 'inLibrary', 'failed')),
          failed_step   TEXT CHECK (failed_step IN ('requested', 'searching', 'needsChoice',
                          'queued', 'downloading', 'importing')),
          reason        TEXT CHECK (reason IN ('noRelease', 'searchFailed', 'downloadFailed',
                          'importFailed', 'notIndexed', 'cancelledUpstream')),
          progress      REAL CHECK (progress BETWEEN 0 AND 1),
          release       TEXT,
          candidates    TEXT NOT NULL DEFAULT '[]',
          handle        TEXT,
          step_key      TEXT,
          version       INTEGER NOT NULL DEFAULT 0,
          result_source TEXT CHECK (result_source IN ('abs', 'jellyfin')),
          result_id     TEXT,
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL,
          CHECK ((failed_step IS NOT NULL) = (status = 'failed')),
          CHECK ((reason IS NOT NULL) = (status = 'failed')),
          CHECK ((progress IS NOT NULL) = (status = 'downloading')),
          CHECK ((result_source IS NULL) = (result_id IS NULL)),
          CHECK (status <> 'inLibrary' OR result_id IS NOT NULL)
        );
        CREATE INDEX idx_requests_working ON requests(status)
          WHERE status NOT IN ('inLibrary', 'failed');

        -- Every catalogue id a live request holds, one row each: a second person's request
        -- sharing any of them joins it. A request in the library lets go of its ids, which then
        -- only find it there, as nothing joins what has arrived.
        CREATE TABLE request_keys (
          medium     TEXT NOT NULL,
          key        TEXT NOT NULL,
          request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
          PRIMARY KEY (medium, key)
        );
        CREATE INDEX idx_request_keys_request ON request_keys(request_id);
        CREATE TABLE arrived_keys (
          medium     TEXT NOT NULL,
          key        TEXT NOT NULL,
          request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
          PRIMARY KEY (medium, key, request_id)
        );
        CREATE INDEX idx_arrived_keys_request ON arrived_keys(request_id);
        CREATE TRIGGER requests_in_library AFTER UPDATE OF status ON requests
          WHEN NEW.status = 'inLibrary'
          BEGIN
            INSERT OR IGNORE INTO arrived_keys (medium, key, request_id)
              SELECT medium, key, request_id FROM request_keys WHERE request_id = NEW.id;
            DELETE FROM request_keys WHERE request_id = NEW.id;
          END;

        -- Everyone on a request: who made it and who joined it. A request nobody is on any
        -- longer goes with its last person.
        CREATE TABLE request_people (
          request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          joined_at  INTEGER NOT NULL,
          PRIMARY KEY (request_id, user_id)
        );
        CREATE INDEX idx_request_people_user ON request_people(user_id);
        CREATE TRIGGER request_people_last_left AFTER DELETE ON request_people
          WHEN NOT EXISTS (SELECT 1 FROM request_people WHERE request_id = OLD.request_id)
          BEGIN DELETE FROM requests WHERE id = OLD.request_id; END;
      `);
    },
  },
  {
    id: 17,
    name: 'library_claims',
    up: (db) => {
      db.exec(`
        -- The record of who added what behind each person's own library (store/claims.ts). It
        -- names an item, not a device or a request, so it outlives both.
        CREATE TABLE library_claims (
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source     TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          item_id    TEXT NOT NULL,
          reason     TEXT NOT NULL CHECK (reason IN ('requested', 'added', 'subscribed', 'played')),
          created_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, source, item_id)
        );

        -- Whether a person's library shows everything the household has, not just their own.
        ALTER TABLE user_settings
          ADD COLUMN show_everyone INTEGER NOT NULL DEFAULT 0 CHECK (show_everyone IN (0, 1));
      `);
    },
  },
  {
    id: 18,
    name: 'held_progress',
    up: (db) => {
      db.exec(`
        -- Where a person is on a household play, which no upstream account hears of
        -- (store/heldProgress.ts). item_id is the book's or the episode's own id.
        CREATE TABLE held_progress (
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source     TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          item_id    TEXT NOT NULL,
          position   REAL NOT NULL CHECK (position >= 0),
          duration   REAL NOT NULL CHECK (duration >= 0),
          finished   INTEGER NOT NULL CHECK (finished IN (0, 1)),
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, source, item_id)
        );
      `);
    },
  },
  {
    id: 19,
    name: 'held_bookmarks',
    up: (db) => {
      db.exec(`
        -- A person's bookmark on a book their own Audiobookshelf account does not reach, kept
        -- here until it does (store/heldBookmarks.ts). time is seconds from the item's start.
        CREATE TABLE held_bookmarks (
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          item_id    TEXT NOT NULL,
          time       REAL NOT NULL CHECK (time >= 0),
          title      TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, item_id, time)
        );
      `);
    },
  },
  {
    id: 20,
    name: 'request_stall',
    up: (db) => {
      // A CHECK cannot be altered, so the table is built again. Dropping it empties what refers to
      // it (foreign keys stay on in a migration's transaction), so those rows are carried across,
      // and the trigger naming it comes off until it is back.
      db.exec(`
        CREATE TEMP TABLE keep_request_keys AS SELECT * FROM request_keys;
        CREATE TEMP TABLE keep_arrived_keys AS SELECT * FROM arrived_keys;
        CREATE TEMP TABLE keep_request_people AS SELECT * FROM request_people;
        DROP TRIGGER request_people_last_left;

        -- progress_at is when a download's bytes were last seen to move, which times a stall.
        CREATE TABLE requests_rebuilt (
          id            TEXT PRIMARY KEY,
          medium        TEXT NOT NULL CHECK (medium IN ('book', 'album', 'song', 'podcast')),
          target        TEXT NOT NULL,
          status        TEXT NOT NULL CHECK (status IN ('requested', 'searching', 'needsChoice',
                          'queued', 'downloading', 'importing', 'inLibrary', 'failed')),
          failed_step   TEXT CHECK (failed_step IN ('requested', 'searching', 'needsChoice',
                          'queued', 'downloading', 'importing')),
          reason        TEXT CHECK (reason IN ('noRelease', 'searchFailed', 'downloadFailed',
                          'downloadStalled', 'importFailed', 'notIndexed', 'cancelledUpstream')),
          progress      REAL CHECK (progress BETWEEN 0 AND 1),
          release       TEXT,
          candidates    TEXT NOT NULL DEFAULT '[]',
          handle        TEXT,
          step_key      TEXT,
          version       INTEGER NOT NULL DEFAULT 0,
          result_source TEXT CHECK (result_source IN ('abs', 'jellyfin')),
          result_id     TEXT,
          progress_at   INTEGER,
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL,
          CHECK ((failed_step IS NOT NULL) = (status = 'failed')),
          CHECK ((reason IS NOT NULL) = (status = 'failed')),
          CHECK ((progress IS NOT NULL) = (status = 'downloading')),
          CHECK ((result_source IS NULL) = (result_id IS NULL)),
          CHECK (status <> 'inLibrary' OR result_id IS NOT NULL)
        );
        INSERT INTO requests_rebuilt (id, medium, target, status, failed_step, reason, progress,
            release, candidates, handle, step_key, version, result_source, result_id, created_at,
            updated_at)
          SELECT id, medium, target, status, failed_step, reason, progress, release, candidates,
            handle, step_key, version, result_source, result_id, created_at, updated_at
          FROM requests;
        DROP TABLE requests;
        ALTER TABLE requests_rebuilt RENAME TO requests;
        CREATE INDEX idx_requests_working ON requests(status)
          WHERE status NOT IN ('inLibrary', 'failed');
        CREATE TRIGGER requests_in_library AFTER UPDATE OF status ON requests
          WHEN NEW.status = 'inLibrary'
          BEGIN
            INSERT OR IGNORE INTO arrived_keys (medium, key, request_id)
              SELECT medium, key, request_id FROM request_keys WHERE request_id = NEW.id;
            DELETE FROM request_keys WHERE request_id = NEW.id;
          END;

        DELETE FROM request_keys;
        DELETE FROM arrived_keys;
        DELETE FROM request_people;
        INSERT INTO request_keys SELECT * FROM keep_request_keys;
        INSERT INTO arrived_keys SELECT * FROM keep_arrived_keys;
        INSERT INTO request_people SELECT * FROM keep_request_people;
        DROP TABLE keep_request_keys;
        DROP TABLE keep_arrived_keys;
        DROP TABLE keep_request_people;
        CREATE TRIGGER request_people_last_left AFTER DELETE ON request_people
          WHEN NOT EXISTS (SELECT 1 FROM request_people WHERE request_id = OLD.request_id)
          BEGIN DELETE FROM requests WHERE id = OLD.request_id; END;
      `);
    },
  },
  {
    id: 21,
    name: 'request_held_since',
    up: (db) => {
      // held_since is when an upstream a request's step needs stopped answering, which times a hold.
      db.exec('ALTER TABLE requests ADD COLUMN held_since INTEGER;');
    },
  },
  {
    id: 22,
    name: 'request_auto_starts',
    up: (db) => {
      // auto_starts counts the releases the job started by itself after a stall, which it caps.
      db.exec('ALTER TABLE requests ADD COLUMN auto_starts INTEGER NOT NULL DEFAULT 0;');
    },
  },
  {
    id: 23,
    name: 'stream_cache',
    up: (db) => {
      // A streamed track's held bytes, in fixed chunks of one sparse file. A chunk's bit is set only
      // once all of it is on disk. bytes counts the set chunks. pinned is kept out of eviction.
      db.exec(`
        CREATE TABLE stream_cache (
          id        TEXT PRIMARY KEY,
          itag      INTEGER NOT NULL,
          size      INTEGER NOT NULL CHECK (size > 0),
          mime      TEXT NOT NULL CHECK (mime LIKE 'audio/%'),
          duration  REAL NOT NULL,
          chunks    BLOB NOT NULL,
          bytes     INTEGER NOT NULL DEFAULT 0,
          last_used INTEGER NOT NULL,
          pinned    INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX stream_cache_last_used ON stream_cache (last_used);
      `);
    },
  },
  {
    id: 24,
    name: 'queues_take_a_streamed_song',
    up: (db) => {
      // A streamed song sits in a queue, its history and autoplay like any other, so these tables'
      // checks learn its source. SQLite changes a check only by rebuilding the table. A migration
      // runs in a transaction, where foreign keys cannot be turned off, and dropping
      // listening_sessions cascades into whatever still points at it, so each table is rebuilt
      // beside the old one, every child (saved_queues too, whose check needs no change) is dropped
      // first, and listening_sessions last, by when no row points at it.
      const children = [
        'queue_items',
        'playing_from',
        'play_history',
        'autoplay_picks',
        'radio_tracks',
        'saved_queues',
      ];
      const tables = ['listening_sessions', ...children];
      const definition = db.prepare<[string, string], { sql: string }>(
        'SELECT sql FROM sqlite_master WHERE type = ? AND name = ?',
      );
      const indexes = db
        .prepare<[], { sql: string }>(
          `SELECT sql FROM sqlite_master
           WHERE type = 'index' AND sql IS NOT NULL
             AND tbl_name IN (${tables.map((t) => `'${t}'`).join(', ')})`,
        )
        .all();
      for (const table of tables) {
        const { sql } = definition.get('table', table)!;
        db.exec(
          sql
            .replace(`CREATE TABLE ${table} `, `CREATE TABLE ${table}_new `)
            .replaceAll('REFERENCES listening_sessions(', 'REFERENCES listening_sessions_new(')
            .replaceAll("IN ('abs', 'jellyfin')", "IN ('abs', 'jellyfin', 'ytmusic')"),
        );
        db.exec(`INSERT INTO ${table}_new SELECT * FROM ${table}`);
      }
      for (const table of [...children, 'listening_sessions']) db.exec(`DROP TABLE ${table}`);
      for (const table of tables) db.exec(`ALTER TABLE ${table}_new RENAME TO ${table}`);
      for (const index of indexes) db.exec(index.sql);
    },
  },
  {
    id: 25,
    name: 'extractor_versions',
    up: (db) => {
      // What the extractor's daily canary said of each version. One is promoted (in use), the last
      // passing one before it kept, and one that failed stays named with its reason. The image's own
      // version has its row once a canary has run on it.
      db.exec(`
        CREATE TABLE extractor_versions (
          version     TEXT PRIMARY KEY,
          source      TEXT NOT NULL CHECK (source IN ('image', 'release', 'nightly')),
          state       TEXT NOT NULL CHECK (state IN ('promoted', 'kept', 'failed')),
          promoted_at INTEGER,
          canary_at   INTEGER,
          canary_ms   INTEGER,
          tier        TEXT CHECK (tier IN ('plain', 'node')),
          reason      TEXT
        );
      `);
    },
  },
  {
    id: 26,
    name: 'streamed_tracks',
    up: (db) => {
      // The songs search and radio have named: the only ones a client may play. artists is JSON.
      db.exec(`
        CREATE TABLE streamed_tracks (
          id       TEXT PRIMARY KEY,
          title    TEXT NOT NULL,
          artists  TEXT NOT NULL,
          album    TEXT,
          duration REAL NOT NULL,
          art_url  TEXT,
          seen_at  INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: 27,
    name: 'streamed_seeds',
    up: (db) => {
      // Which song on YouTube Music a Jellyfin track is: where a radio that joins Instant Mix starts.
      db.exec(`
        CREATE TABLE streamed_seeds (
          jellyfin_id TEXT PRIMARY KEY,
          id          TEXT NOT NULL
        );
      `);
    },
  },
  {
    id: 28,
    name: 'auto_keeps',
    up: (db) => {
      // The songs each person has had kept by playing them: each is asked once, ever.
      db.exec(`
        CREATE TABLE auto_keeps (
          user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          youtube_music_id TEXT NOT NULL,
          at               INTEGER NOT NULL,
          PRIMARY KEY (user_id, youtube_music_id)
        );
      `);
    },
  },
  {
    id: 29,
    name: 'request_wrong_release',
    up: (db) => addRequestReason(db, 'cancelledUpstream', 'wrongRelease'),
  },
  {
    id: 30,
    name: 'prowlarr_searches',
    up: (db) => {
      // What Prowlarr answered a search, for a day: a retry, another person's request or a search
      // after a restart asks no indexer again. indexer_ids is the sorted ids, comma-separated; rows
      // is the parsed releases as JSON, with no key and no address.
      db.exec(`
        CREATE TABLE prowlarr_searches (
          query       TEXT NOT NULL,
          indexer_ids TEXT NOT NULL,
          at          INTEGER NOT NULL,
          rows        TEXT NOT NULL,
          PRIMARY KEY (query, indexer_ids)
        );
      `);
    },
  },
  {
    id: 31,
    name: 'album_editions',
    up: (db) => {
      // An album's release group and its editions, as MusicBrainz gave them, for a week: the
      // search, the gate and the import read them through. release_group and editions are JSON.
      db.exec(`
        CREATE TABLE album_editions (
          release_group_id TEXT PRIMARY KEY,
          at               INTEGER NOT NULL,
          release_group    TEXT NOT NULL,
          editions         TEXT NOT NULL
        );
      `);
    },
  },
  {
    id: 32,
    name: 'prowlarr_links',
    up: (db) => {
      // What a release's link answered when asked before any download, for a day, beside the
      // searches: link is its path and query with no key; answer is JSON, the info hash, the
      // torrent's files and whether it names a web seed, or null for a link that gave nothing.
      db.exec(`
        CREATE TABLE prowlarr_links (
          link   TEXT PRIMARY KEY,
          at     INTEGER NOT NULL,
          answer TEXT NOT NULL
        );
      `);
    },
  },
  {
    id: 33,
    name: 'spotify_tracks',
    up: (db) => {
      // Each Spotify track an import read, for 30 days, so a re-import or a second person's import
      // of the same tracks asks Spotify only for the order. artists is JSON; duration_ms is ms.
      db.exec(`
        CREATE TABLE spotify_tracks (
          id          TEXT PRIMARY KEY,
          title       TEXT NOT NULL,
          artists     TEXT NOT NULL,
          album       TEXT,
          duration_ms INTEGER NOT NULL,
          isrc        TEXT,
          at          INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: 34,
    name: 'spotify_matches',
    up: (db) => {
      // What each Spotify track an import read resolved to on YouTube Music: youtube_id, or null
      // with reason noMatch and near, the JSON of the row that got furthest and the rule it failed.
      // A match is kept 30 days, no match 7.
      db.exec(`
        CREATE TABLE spotify_matches (
          spotify_track_id TEXT PRIMARY KEY,
          youtube_id       TEXT,
          reason           TEXT NOT NULL CHECK (reason IN ('matched', 'noMatch')),
          near             TEXT NOT NULL,
          at               INTEGER NOT NULL
        );
      `);
    },
  },
  {
    id: 35,
    name: 'music_lists',
    up: (db) => {
      // A list may be a music list, of songs: a streamed song by its YouTube Music id, or a
      // Jellyfin track. SQLite changes a check only by rebuilding the table, and dropping lists
      // empties what refers to it (foreign keys stay on in a migration's transaction), so the
      // entries and each session's digest are carried across.
      db.exec(`
        CREATE TEMP TABLE keep_list_items AS SELECT * FROM list_items;
        CREATE TEMP TABLE keep_spoken_digests AS
          SELECT device_id, spoken_digest FROM listening_sessions WHERE spoken_digest IS NOT NULL;
        DROP TABLE list_items;

        CREATE TABLE lists_rebuilt (
          id         TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind       TEXT NOT NULL CHECK (kind IN ('listening', 'playlist', 'digest', 'music')),
          name       TEXT NOT NULL,
          all_shows  INTEGER NOT NULL DEFAULT 0 CHECK (all_shows IN (0, 1)),
          play_order TEXT CHECK (play_order IN ('oldest', 'newest')),
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          CHECK ((play_order IS NOT NULL) = (kind = 'digest')),
          CHECK (all_shows = 0 OR kind = 'digest')
        );
        INSERT INTO lists_rebuilt SELECT * FROM lists;
        DROP TABLE lists;
        ALTER TABLE lists_rebuilt RENAME TO lists;
        CREATE INDEX idx_lists_user_id ON lists(user_id);
        CREATE UNIQUE INDEX idx_lists_the_digest ON lists(user_id) WHERE all_shows = 1;

        CREATE TABLE list_items (
          list_id     TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
          ord         INTEGER NOT NULL CHECK (ord >= 0),
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT NOT NULL,
          PRIMARY KEY (list_id, ord)
        );
        INSERT INTO list_items SELECT * FROM keep_list_items;
        UPDATE listening_sessions SET spoken_digest =
          (SELECT k.spoken_digest FROM keep_spoken_digests k
           WHERE k.device_id = listening_sessions.device_id)
          WHERE device_id IN (SELECT device_id FROM keep_spoken_digests);
        DROP TABLE keep_list_items;
        DROP TABLE keep_spoken_digests;

        -- A list imported from a Spotify playlist, one per person and playlist: how far the
        -- import is (done of total places read), why it stopped, and what it left unmatched,
        -- JSON read back through zod.
        CREATE TABLE list_imports (
          list_id     TEXT PRIMARY KEY REFERENCES lists(id) ON DELETE CASCADE,
          user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source      TEXT NOT NULL CHECK (source IN ('spotify')),
          playlist_id TEXT NOT NULL,
          state       TEXT NOT NULL CHECK (state IN ('reading', 'matching', 'done', 'stopped')),
          stopped     TEXT CHECK (stopped IN
                        ('playlist_not_found', 'spotify_unavailable', 'medium_unavailable')),
          done        INTEGER NOT NULL CHECK (done >= 0),
          total       INTEGER NOT NULL CHECK (total >= 0),
          unmatched   TEXT NOT NULL,
          handled     TEXT NOT NULL DEFAULT '[]',
          imported_at INTEGER NOT NULL,
          UNIQUE (user_id, playlist_id)
        );
      `);
    },
  },
  {
    id: 36,
    name: 'show_unfollows',
    up: (db) => {
      db.exec(`
        -- A show a person unfollowed (store/claims.ts): a play Audiobookshelf reports for them
        -- claims it no more, until they follow it again, which deletes the row.
        CREATE TABLE show_unfollows (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source  TEXT NOT NULL CHECK (source IN ('abs')),
          item_id TEXT NOT NULL,
          at      INTEGER NOT NULL,
          PRIMARY KEY (user_id, source, item_id)
        );
      `);
    },
  },
  {
    id: 37,
    name: 'request_private_address',
    // A podcast request may fail privateAddress: its feed address leads off the public internet.
    up: (db) => addRequestReason(db, 'wrongRelease', 'privateAddress'),
  },
  {
    id: 38,
    name: 'request_no_podcast_library',
    // A podcast request may fail noPodcastLibrary: Audiobookshelf has no Podcasts library.
    up: (db) => addRequestReason(db, 'privateAddress', 'noPodcastLibrary'),
  },
  {
    id: 39,
    name: 'request_feed_unreachable',
    // A podcast request may fail feedUnreachable: its feed address cannot be read, for good.
    up: (db) => addRequestReason(db, 'noPodcastLibrary', 'feedUnreachable'),
  },
  {
    id: 40,
    name: 'browse_pool',
    // What each person's listening starts from, what listeners of it also like, and when each was
    // asked. The pool is the household's: two people who heard one book share its answer. An Audible
    // id found for a book that carries none is kept too, null when nothing matched.
    up: (db) =>
      db.exec(`
        CREATE TABLE browse_seeds (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          medium TEXT NOT NULL CHECK (medium IN ('music', 'books', 'podcasts')),
          seed TEXT NOT NULL,
          title TEXT NOT NULL,
          heard INTEGER NOT NULL CHECK (heard IN (0, 1)),
          ord INTEGER NOT NULL,
          PRIMARY KEY (user_id, medium, seed)
        );
        CREATE TABLE browse_asked (
          medium TEXT NOT NULL,
          seed TEXT NOT NULL,
          asked_at INTEGER NOT NULL,
          PRIMARY KEY (medium, seed)
        );
        CREATE TABLE browse_candidates (
          medium TEXT NOT NULL,
          seed TEXT NOT NULL,
          ord INTEGER NOT NULL,
          source TEXT NOT NULL,
          id TEXT NOT NULL,
          item TEXT NOT NULL,
          PRIMARY KEY (medium, seed, ord)
        );
        CREATE INDEX browse_candidates_by_id ON browse_candidates (medium, id);
        CREATE TABLE browse_asins (
          book_id TEXT PRIMARY KEY,
          asin TEXT,
          asked_at INTEGER NOT NULL
        );
      `),
  },
  {
    // YouTube channels followed as shows, and the videos their feeds list as episodes. A channel is
    // looked at again at `next_read_at`. A video is `found` until its details, its size and its first
    // bytes are had, then `ready`, which is when the feed lists it; `leftOut` is one that never will be.
    // `place` orders what is still to be readied: the newest reading first, then YouTube's own order.
    id: 41,
    name: 'youtube-channels',
    up: (db) => {
      db.exec(`
        CREATE TABLE youtube_channels (
          channel_id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          handle TEXT,
          description TEXT,
          art TEXT,
          next_read_at INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE youtube_videos (
          video_id TEXT PRIMARY KEY,
          channel_id TEXT NOT NULL REFERENCES youtube_channels(channel_id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          duration INTEGER NOT NULL,
          place INTEGER NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('found', 'ready', 'leftOut')),
          tries INTEGER NOT NULL DEFAULT 0,
          try_at INTEGER NOT NULL DEFAULT 0,
          description TEXT NOT NULL DEFAULT '',
          published_at INTEGER,
          art TEXT,
          mime TEXT,
          size INTEGER
        ) STRICT;
        CREATE INDEX youtube_videos_by_channel ON youtube_videos (channel_id, state, place);
      `);
    },
  },
  {
    id: 42,
    name: 'imported_plays',
    // Songs played elsewhere, from a history export, each with the import it came by. `song` is its name
    // and artist folded, as one song has another id at every service.
    // `imported_songs` is what such a song is here, its source and id null when nothing was found.
    up: (db) =>
      db.exec(`
        CREATE TABLE play_imports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('spotify', 'youtube')),
          label TEXT NOT NULL,
          at INTEGER NOT NULL
        );
        CREATE TABLE imported_plays (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('spotify', 'youtube')),
          at INTEGER NOT NULL,
          track_id TEXT NOT NULL,
          title TEXT NOT NULL,
          artist TEXT NOT NULL,
          song TEXT NOT NULL,
          played_ms INTEGER,
          skipped INTEGER NOT NULL CHECK (skipped IN (0, 1)),
          import_id INTEGER NOT NULL REFERENCES play_imports(id) ON DELETE CASCADE,
          PRIMARY KEY (user_id, source, at, track_id)
        ) WITHOUT ROWID;
        CREATE INDEX imported_plays_by_song ON imported_plays (user_id, song);
        CREATE INDEX imported_plays_by_track ON imported_plays (user_id, source, track_id);
        CREATE INDEX imported_plays_by_import ON imported_plays (import_id);
        CREATE TABLE imported_songs (
          song TEXT PRIMARY KEY,
          source TEXT CHECK (source IN ('jellyfin', 'ytmusic')),
          id TEXT,
          asked_at INTEGER NOT NULL
        );
      `),
  },
  {
    id: 43,
    name: 'played_in_airwyrm',
    // A third source: songs played in Airwyrm, whose `track_id` is the song's own ref. `planned` says the
    // play was planned here as it played, so that its upstream counted it too. A CHECK cannot be altered,
    // so both tables are built again.
    up: (db) =>
      db.exec(`
        CREATE TABLE new_play_imports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('spotify', 'youtube', 'airwyrm')),
          label TEXT NOT NULL,
          at INTEGER NOT NULL
        );
        INSERT INTO new_play_imports SELECT id, user_id, source, label, at FROM play_imports;
        CREATE TABLE new_imported_plays (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('spotify', 'youtube', 'airwyrm')),
          at INTEGER NOT NULL,
          track_id TEXT NOT NULL,
          title TEXT NOT NULL,
          artist TEXT NOT NULL,
          song TEXT NOT NULL,
          played_ms INTEGER,
          skipped INTEGER NOT NULL CHECK (skipped IN (0, 1)),
          import_id INTEGER NOT NULL REFERENCES new_play_imports(id) ON DELETE CASCADE,
          planned INTEGER NOT NULL DEFAULT 0 CHECK (planned IN (0, 1)),
          PRIMARY KEY (user_id, source, at, track_id)
        ) WITHOUT ROWID;
        INSERT INTO new_imported_plays
          SELECT user_id, source, at, track_id, title, artist, song, played_ms, skipped, import_id, 0
          FROM imported_plays;
        DROP TABLE imported_plays;
        DROP TABLE play_imports;
        ALTER TABLE new_play_imports RENAME TO play_imports;
        ALTER TABLE new_imported_plays RENAME TO imported_plays;
        CREATE INDEX imported_plays_by_song ON imported_plays (user_id, song);
        CREATE INDEX imported_plays_by_track ON imported_plays (user_id, source, track_id);
        CREATE INDEX imported_plays_by_import ON imported_plays (import_id);
        CREATE UNIQUE INDEX one_airwyrm_import ON play_imports (user_id) WHERE source = 'airwyrm';
      `),
  },
  {
    id: 44,
    name: 'songs_in_disc_folders',
    // Albums were read without the songs in a disc's own folder, so each is read again.
    up: (db) => db.exec(`DELETE FROM index_sync WHERE source = 'jellyfin';`),
  },
  {
    id: 45,
    name: 'index_differs',
    // How the index differed from its upstream's own totals after a complete run; null when it did not.
    up: (db) => db.exec('ALTER TABLE index_runs ADD COLUMN differs TEXT;'),
  },
  {
    id: 46,
    name: 'album_names',
    // The album an export says a play was from. And the albums Jellyfin names no artist of are read
    // again, as they now take the one all their tracks share.
    up: (db) =>
      db.exec(`
        ALTER TABLE imported_plays ADD COLUMN album TEXT;
        DELETE FROM index_sync WHERE source = 'jellyfin' AND upstream_id IN
          (SELECT upstream_id FROM index_items WHERE kind = 'album' AND creators = '[]');
      `),
  },
  {
    id: 47,
    name: 'file_imports',
    // The entries an import from Spotify's data export came with, JSON; null when it came from a link.
    up: (db) => db.exec('ALTER TABLE list_imports ADD COLUMN entries TEXT;'),
  },
  {
    id: 48,
    name: 'found_music',
    // The albums and artists searches found on YouTube Music: what an album's page and a picture are
    // read from, and the MusicBrainz release group an album proved to be. `matched_at` with no
    // `mbid` says that MusicBrainz was asked and knows none.
    up: (db) =>
      db.exec(`
        CREATE TABLE found_albums (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          artist TEXT NOT NULL,
          year INTEGER,
          type TEXT NOT NULL,
          art_url TEXT,
          mbid TEXT,
          matched_at INTEGER,
          seen_at INTEGER NOT NULL
        ) STRICT;
        CREATE INDEX found_albums_mbid ON found_albums (mbid);
        CREATE TABLE found_artists (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          art_url TEXT,
          seen_at INTEGER NOT NULL
        ) STRICT;
      `),
  },
  {
    id: 49,
    name: 'session_commands',
    up: (db) => {
      // What a session's commands need kept. Music's shuffle and repeat are the session's; music_from
      // is the seq its plays since its last Play now begin at. That was never noted, so a session here
      // already counts from its next play. An entry's `again` is how often repeat put it back, `place`
      // is where shuffle took it from, and `heard` what is counted of its play already: the seconds
      // told by commands, when last, and the play that reports it. A play is `skipped` when a jump
      // passed over it. What is held of a book or episode may be owed to Audiobookshelf: `untold`
      // seconds of listening it has not counted, tried last at `tried_at`.
      db.exec(`
        ALTER TABLE listening_sessions ADD COLUMN shuffle INTEGER NOT NULL DEFAULT 0
          CHECK (shuffle IN (0, 1));
        ALTER TABLE listening_sessions ADD COLUMN repeat TEXT NOT NULL DEFAULT 'off'
          CHECK (repeat IN ('off', 'queue', 'one'));
        ALTER TABLE listening_sessions ADD COLUMN music_from INTEGER NOT NULL DEFAULT 0
          CHECK (music_from >= 0);
        UPDATE listening_sessions SET music_from = coalesce(
          (SELECT max(seq) + 1 FROM play_history
           WHERE play_history.device_id = listening_sessions.device_id), 0);
        ALTER TABLE queue_items ADD COLUMN again INTEGER CHECK (again > 0);
        ALTER TABLE queue_items ADD COLUMN heard REAL CHECK (heard >= 0);
        ALTER TABLE queue_items ADD COLUMN heard_told_at INTEGER;
        ALTER TABLE queue_items ADD COLUMN heard_play TEXT;
        ALTER TABLE queue_items ADD COLUMN place INTEGER CHECK (place >= 0);
        ALTER TABLE play_history ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0
          CHECK (skipped IN (0, 1));

        ALTER TABLE held_progress ADD COLUMN untold REAL NOT NULL DEFAULT 0 CHECK (untold >= 0);
        ALTER TABLE held_progress ADD COLUMN tried_at INTEGER;

        -- What became of each command a device sent, by the id the player gave it, as JSON: one sent
        -- twice is answered the same, and applies once. Kept 30 days.
        CREATE TABLE answered_commands (
          device_id   TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          id          TEXT NOT NULL,
          result      TEXT NOT NULL,
          answered_at INTEGER NOT NULL,
          PRIMARY KEY (device_id, id)
        ) WITHOUT ROWID;

        -- Autoplay keeps a list of picks for each queue, in order, each with the id its entry gets.
        -- A queue nothing is left for has one row, naming none.
        CREATE TABLE new_autoplay_picks (
          device_id         TEXT NOT NULL
            REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue             TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          ord               INTEGER NOT NULL DEFAULT 0 CHECK (ord >= 0),
          after_source      TEXT NOT NULL CHECK (after_source IN ('abs', 'jellyfin', 'ytmusic')),
          after_upstream_id TEXT NOT NULL,
          after_chapter     INTEGER CHECK (after_chapter >= 0),
          item_id           TEXT,
          source            TEXT CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id       TEXT,
          chapter           INTEGER CHECK (chapter >= 0),
          PRIMARY KEY (device_id, queue, ord),
          CHECK ((source IS NULL) = (upstream_id IS NULL)),
          CHECK (source IS NOT NULL OR (chapter IS NULL AND ord = 0))
        );
        INSERT INTO new_autoplay_picks (device_id, queue, after_source, after_upstream_id,
            after_chapter, source, upstream_id, chapter)
          SELECT device_id, queue, after_source, after_upstream_id, after_chapter, source,
            upstream_id, chapter
          FROM autoplay_picks;
        DROP TABLE autoplay_picks;
        ALTER TABLE new_autoplay_picks RENAME TO autoplay_picks;
      `);
      const named = db.prepare('UPDATE autoplay_picks SET item_id = ? WHERE rowid = ?');
      const picked = db.prepare<[], { rowid: number }>(
        'SELECT rowid FROM autoplay_picks WHERE source IS NOT NULL',
      );
      for (const { rowid } of picked.all()) named.run(randomUUID(), rowid);
      const saved = db.prepare<[], { rowid: number; autoplay: string }>(
        'SELECT rowid, autoplay FROM saved_queues WHERE autoplay IS NOT NULL',
      );
      const resave = db.prepare('UPDATE saved_queues SET autoplay = ? WHERE rowid = ?');
      for (const { rowid, autoplay } of saved.all()) {
        const { after, next } = JSON.parse(autoplay) as { after: object; next: object | null };
        const picks = next === null ? [] : [{ itemId: randomUUID(), ...next }];
        resave.run(JSON.stringify({ after, picks }), rowid);
      }
    },
  },
  {
    id: 50,
    name: 'index_files',
    up: (db) => {
      db.exec(`
        -- The files a book, an episode or a track plays, in order: [{mime, duration}], so what plays
        -- next can be listed with its tracks. Every item is read again on the next run to fill it in.
        ALTER TABLE index_items ADD COLUMN files TEXT NOT NULL DEFAULT '[]';
        DELETE FROM index_sync;
      `);
    },
  },
  {
    // 51 belongs to work not merged here; each migration runs once by its own id, in any order.
    id: 52,
    name: 'played_items',
    // What a person has finished at least once (store/played.ts), which a replay does not change.
    up: (db) =>
      db.exec(`
        CREATE TABLE played_items (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source  TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin')),
          item_id TEXT NOT NULL,
          PRIMARY KEY (user_id, source, item_id)
        ) STRICT;
      `),
  },
  {
    id: 53,
    name: 'episode_sorts',
    // The order each person chose for a show's episodes (library/episodeSorts.ts), none while they
    // keep the show's own.
    up: (db) =>
      db.exec(`
        CREATE TABLE episode_sorts (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          show_id TEXT NOT NULL,
          sort TEXT NOT NULL CHECK (sort IN ('oldest', 'newest')),
          PRIMARY KEY (user_id, show_id)
        ) STRICT;
      `),
  },
  {
    id: 54,
    name: 'undated_shows_read_again',
    // Episodes can now be dated by the name of their file (libraryIndex/rows.ts), so every show
    // holding an undated one is read again on the next run, not when its day is over.
    up: (db) =>
      db.exec(`
        DELETE FROM index_sync WHERE source = 'abs' AND upstream_id IN
          (SELECT parent_id FROM index_items
           WHERE source = 'abs' AND kind = 'episode' AND published_at IS NULL);
      `),
  },
  {
    id: 55,
    name: 'queue_layers',
    up: (db) => {
      // A queue is three lists: user, what plays right after the current item; context, what it plays
      // from; and line, what is lined up after that. An entry in any of them keeps its position, its
      // walk and its replay mark. group_id is the whole thing it came with (queue_groups), asked how a
      // person put it there, and called is set on one put last from the other queue, waiting to be
      // called over. SQLite changes a check only by rebuilding the table.
      db.exec(`
        CREATE TABLE queue_items_new (
          device_id     TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue         TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          segment       TEXT NOT NULL CHECK (segment IN ('current', 'user', 'context', 'line')),
          ord           INTEGER NOT NULL CHECK (ord >= 0),
          item_id       TEXT NOT NULL,
          source        TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id   TEXT NOT NULL,
          chapter       INTEGER CHECK (chapter >= 0),
          position_ms   INTEGER CHECK (position_ms >= 0),
          position_at   INTEGER,
          walk          INTEGER,
          replay_of     INTEGER CHECK (replay_of >= 0),
          after         INTEGER CHECK (after >= 0),
          list_id       TEXT,
          again         INTEGER CHECK (again > 0),
          heard         REAL CHECK (heard >= 0),
          heard_told_at INTEGER,
          heard_play    TEXT,
          place         INTEGER CHECK (place >= 0),
          group_id      TEXT,
          asked         TEXT CHECK (asked IN ('next', 'last')),
          called        INTEGER NOT NULL DEFAULT 0 CHECK (called IN (0, 1)),
          PRIMARY KEY (device_id, queue, segment, ord),
          UNIQUE (device_id, item_id),
          CHECK (segment <> 'current' OR ord = 0),
          CHECK ((position_ms IS NULL) = (position_at IS NULL)),
          CHECK (segment <> 'current' OR walk IS NULL),
          CHECK (segment = 'current' OR after IS NULL)
        );
        INSERT INTO queue_items_new (device_id, queue, segment, ord, item_id, source, upstream_id,
            chapter, position_ms, position_at, walk, replay_of, after, list_id, again, heard,
            heard_told_at, heard_play, place)
          SELECT device_id, queue, segment, ord, item_id, source, upstream_id,
            chapter, position_ms, position_at, walk, replay_of, after, list_id, again, heard,
            heard_told_at, heard_play, place
          FROM queue_items;

        -- The whole things a queue's entries came with: an album, a playlist, a show or a book by its
        -- ref, or a list by its id. playing marks the one the queue plays from. Music's is shuffled as
        -- its session was; what is in user came with nothing known.
        CREATE TABLE queue_groups (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          group_id    TEXT NOT NULL,
          kind        TEXT NOT NULL CHECK (kind IN ('album', 'playlist', 'show', 'book', 'list')),
          source      TEXT CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT,
          list_id     TEXT,
          shuffled    INTEGER NOT NULL DEFAULT 0 CHECK (shuffled IN (0, 1)),
          playing     INTEGER NOT NULL DEFAULT 0 CHECK (playing IN (0, 1)),
          PRIMARY KEY (device_id, queue, group_id),
          CHECK ((kind = 'list') = (list_id IS NOT NULL)),
          CHECK ((kind = 'list') = (source IS NULL)),
          CHECK ((source IS NULL) = (upstream_id IS NULL))
        );
        CREATE UNIQUE INDEX idx_queue_groups_playing ON queue_groups (device_id, queue)
          WHERE playing = 1;
        INSERT INTO queue_groups (device_id, queue, group_id, kind, source, upstream_id, shuffled,
            playing)
          SELECT device_id, queue, lower(hex(randomblob(16))), kind, source, upstream_id,
            queue = 'music' AND (SELECT shuffle FROM listening_sessions
              WHERE listening_sessions.device_id = playing_from.device_id),
            1
          FROM playing_from;
        UPDATE queue_items_new SET group_id =
            (SELECT group_id FROM queue_groups
             WHERE queue_groups.device_id = queue_items_new.device_id
               AND queue_groups.queue = queue_items_new.queue)
          WHERE segment = 'context';

        -- What keeps going once a queue has run out: a show, whose run goes on.
        CREATE TABLE queue_going (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          kind        TEXT NOT NULL CHECK (kind IN ('show')),
          source      TEXT NOT NULL CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT NOT NULL,
          PRIMARY KEY (device_id, queue)
        );

        CREATE TABLE user_settings_new (
          user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          theme           TEXT NOT NULL DEFAULT 'system'
                            CHECK (theme IN ('system', 'light', 'dark')),
          queue_style     TEXT NOT NULL CHECK (queue_style IN ('youtube', 'spotify', 'auralis')),
          autoplay_music  INTEGER NOT NULL DEFAULT 1 CHECK (autoplay_music IN (0, 1)),
          autoplay_spoken INTEGER NOT NULL DEFAULT 1 CHECK (autoplay_spoken IN (0, 1)),
          first_run_done  INTEGER NOT NULL DEFAULT 0 CHECK (first_run_done IN (0, 1)),
          show_everyone   INTEGER NOT NULL DEFAULT 0 CHECK (show_everyone IN (0, 1)),
          updated_at      INTEGER NOT NULL
        );
        INSERT INTO user_settings_new (user_id, theme, queue_style, autoplay_music, autoplay_spoken,
            first_run_done, show_everyone, updated_at)
          SELECT user_id, theme, queue_style, autoplay_music, autoplay_spoken,
            first_run_done, show_everyone, updated_at
          FROM user_settings;
      `);
      mustEqual(db, 'queue_items', 'queue_items_new');
      mustEqual(db, 'playing_from', 'queue_groups');
      mustEqual(db, 'user_settings', 'user_settings_new');
      db.exec(`
        DROP TABLE queue_items;
        DROP TABLE playing_from;
        DROP TABLE user_settings;
        ALTER TABLE queue_items_new RENAME TO queue_items;
        ALTER TABLE user_settings_new RENAME TO user_settings;
      `);
    },
  },
  {
    id: 56,
    name: 'saved_shuffles',
    up: (db) => {
      // Whether each person keeps an album or a list shuffled (store/shuffles.ts), and when they said
      // so; what a device plays shuffled now is. A queue's group notes what a person took out of it, as
      // JSON, an entry that it is its queue's current item waiting behind another, and a play what
      // whole thing it came with.
      db.exec(`
        CREATE TABLE saved_shuffles (
          user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind        TEXT NOT NULL CHECK (kind IN ('album', 'playlist', 'show', 'book', 'list')),
          source      TEXT CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT,
          list_id     TEXT REFERENCES lists(id) ON DELETE CASCADE,
          shuffled    INTEGER NOT NULL CHECK (shuffled IN (0, 1)),
          changed_at  INTEGER NOT NULL,
          CHECK ((kind = 'list') = (list_id IS NOT NULL)),
          CHECK ((kind = 'list') = (source IS NULL)),
          CHECK ((source IS NULL) = (upstream_id IS NULL))
        );
        CREATE UNIQUE INDEX idx_saved_shuffles_ref
          ON saved_shuffles (user_id, kind, source, upstream_id) WHERE list_id IS NULL;
        CREATE UNIQUE INDEX idx_saved_shuffles_list
          ON saved_shuffles (user_id, list_id) WHERE list_id IS NOT NULL;
        INSERT OR IGNORE INTO saved_shuffles (user_id, kind, source, upstream_id, shuffled, changed_at)
          SELECT listening_sessions.user_id, kind, source, upstream_id, 1, updated_at
          FROM queue_groups JOIN listening_sessions USING (device_id)
          WHERE queue = 'music' AND playing = 1 AND shuffled = 1 AND kind <> 'list';
        ALTER TABLE queue_groups ADD COLUMN taken_out TEXT;
        ALTER TABLE queue_items ADD COLUMN paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1));
        ALTER TABLE play_history ADD COLUMN group_id TEXT;
      `);
    },
  },
  {
    id: 57,
    name: 'runs',
    up: (db) => {
      // A bookmark for each listen of a show or a book (store/runs.ts): the episode or chapter it is
      // on, and for a show when that came out, which is its place there should its server drop it, the
      // episode it began on and which way it goes. And when each thing was last finished, 0 while not
      // known, so a run knows what was heard since it began; and when a queued episode was put there. Ids
      // are Audiobookshelf's.
      //
      // Each person's shows go on where their newest play of each left them: the way they went when the
      // episode heard before it says so, else towards newer ones. As autoplay did till now, those runs
      // pass over whatever was finished before, whose times are not known yet. History says when a play
      // ended, which is after its episode was finished: with no place held, such a run was last heard as
      // that play began, right after the person's play before it, a digest's mark on that one included.
      // So one finished in that play is over once Audiobookshelf tells, and one that was not goes on.
      db.exec(`
        CREATE TABLE runs (
          id            TEXT PRIMARY KEY,
          user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind          TEXT NOT NULL CHECK (kind IN ('show', 'book')),
          title_id      TEXT NOT NULL,
          episode_id    TEXT,
          published_at  INTEGER,
          began_on      TEXT,
          chapter       INTEGER CHECK (chapter >= 0),
          position_ms   INTEGER NOT NULL DEFAULT 0 CHECK (position_ms >= 0),
          direction     TEXT CHECK (direction IN ('newer', 'older')),
          unplayed_only INTEGER NOT NULL DEFAULT 0 CHECK (unplayed_only IN (0, 1)),
          listened      REAL NOT NULL DEFAULT 0 CHECK (listened >= 0),
          started_at    INTEGER NOT NULL,
          heard_at      INTEGER NOT NULL,
          ended_at      INTEGER,
          CHECK ((kind = 'show') = (episode_id IS NOT NULL)),
          CHECK ((kind = 'show') = (began_on IS NOT NULL)),
          CHECK (kind = 'show' OR published_at IS NULL),
          CHECK ((kind = 'show') = (direction IS NOT NULL)),
          CHECK (kind = 'book' OR chapter IS NULL)
        ) STRICT;
        CREATE INDEX idx_runs_title ON runs (user_id, title_id, heard_at);
        ALTER TABLE played_items ADD COLUMN finished_at INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE queue_items ADD COLUMN added_at INTEGER;

        INSERT INTO runs (id, user_id, kind, title_id, episode_id, published_at, began_on, position_ms,
            direction, unplayed_only, started_at, heard_at)
          WITH heard AS (
            SELECT user_id, upstream_id, played_at AS at, NULL AS ms, 0 AS plays
              FROM play_history JOIN listening_sessions USING (device_id)
              WHERE queue = 'spoken' AND source = 'abs' AND list_id IS NULL AND skipped = 0
            UNION ALL
            SELECT user_id, upstream_id, COALESCE(position_at, updated_at), position_ms, 1
              FROM queue_items JOIN listening_sessions USING (device_id)
              WHERE queue = 'spoken' AND source = 'abs' AND segment = 'current' AND list_id IS NULL
          ), spoken AS (
            SELECT heard.*, parent_id AS show, published_at
              FROM heard JOIN index_items
                ON index_items.source = 'abs' AND index_items.upstream_id = heard.upstream_id
              WHERE kind = 'episode' AND parent_id IS NOT NULL
          ), episodes AS (
            SELECT user_id, show, upstream_id AS episode, published_at, MAX(at) AS at, ms, plays
              FROM spoken GROUP BY user_id, show, upstream_id
          ), latest AS (
            SELECT *, LAG(published_at) OVER one AS before,
                ROW_NUMBER() OVER (PARTITION BY user_id, show ORDER BY at DESC, episode DESC) AS n
              FROM episodes
              WINDOW one AS (PARTITION BY user_id, show ORDER BY at, episode)
          )
          SELECT lower(hex(randomblob(16))), user_id, 'show', show, episode, published_at,
              (SELECT upstream_id FROM spoken
                WHERE spoken.user_id = latest.user_id AND spoken.show = latest.show
                ORDER BY at, upstream_id LIMIT 1),
              COALESCE(ms, 0),
              CASE WHEN before > published_at THEN 'older' ELSE 'newer' END,
              1,
              (SELECT MIN(at) FROM spoken
                WHERE spoken.user_id = latest.user_id AND spoken.show = latest.show),
              CASE WHEN ms IS NOT NULL THEN at ELSE
                MIN(at, 1000 + COALESCE((SELECT MAX(played_at)
                  FROM play_history JOIN listening_sessions USING (device_id)
                  WHERE listening_sessions.user_id = latest.user_id AND queue = 'spoken'
                    AND played_at < at + plays), -1000))
              END
            FROM latest WHERE n = 1;
      `);
    },
  },
  {
    id: 58,
    name: 'runs_listed',
    up: (db) => {
      // Whether a run of a book has had its place on the listening list: it joined, or was taken off by
      // hand, and joins no more in that run.
      db.exec(
        'ALTER TABLE runs ADD COLUMN listed INTEGER NOT NULL DEFAULT 0 CHECK (listed IN (0, 1))',
      );
    },
  },
  {
    id: 59,
    name: 'queues_follow_lists',
    up: (db) => {
      // moved marks an entry a person moved within what it came with: an edit of its list leaves it. Of
      // an import, waiting holds the songs found that the queues playing the list were not given yet,
      // and replaced, while a finished one runs again, the songs the list had before (both JSON).
      db.exec(`
        ALTER TABLE queue_items ADD COLUMN moved INTEGER NOT NULL DEFAULT 0 CHECK (moved IN (0, 1));
        ALTER TABLE list_imports ADD COLUMN waiting TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE list_imports ADD COLUMN replaced TEXT NOT NULL DEFAULT '[]';
      `);
    },
  },
  {
    id: 60,
    name: 'unnamed_groups',
    up: (db) => {
      // Several loose songs or episodes added at once are a group too, of no kind.
      db.exec(`
        CREATE TABLE queue_groups_new (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          group_id    TEXT NOT NULL,
          kind        TEXT CHECK (kind IN ('album', 'playlist', 'show', 'book', 'list')),
          source      TEXT CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT,
          list_id     TEXT,
          shuffled    INTEGER NOT NULL DEFAULT 0 CHECK (shuffled IN (0, 1)),
          playing     INTEGER NOT NULL DEFAULT 0 CHECK (playing IN (0, 1)),
          taken_out   TEXT,
          PRIMARY KEY (device_id, queue, group_id),
          CHECK ((kind IS 'list') = (list_id IS NOT NULL)),
          CHECK ((kind IS NULL OR kind = 'list') = (source IS NULL)),
          CHECK ((source IS NULL) = (upstream_id IS NULL))
        );
        INSERT INTO queue_groups_new SELECT device_id, queue, group_id, kind, source, upstream_id,
          list_id, shuffled, playing, taken_out FROM queue_groups ORDER BY rowid;
        DROP TABLE queue_groups;
        ALTER TABLE queue_groups_new RENAME TO queue_groups;
        CREATE UNIQUE INDEX idx_queue_groups_playing ON queue_groups (device_id, queue)
          WHERE playing = 1;
      `);
    },
  },
  {
    // Which Audiobookshelf episode a channel's video is, once the index has read one: until then it is
    // an episode of Auralis's own (libraryIndex/awaited.ts).
    id: 64,
    name: 'arrived_videos',
    up: (db) => {
      db.exec('ALTER TABLE youtube_videos ADD COLUMN episode_id TEXT');
    },
  },
  {
    id: 65,
    name: 'speeds',
    // How fast each person plays a book, or a show's episodes, and when they said so (library/speeds.ts).
    up: (db) =>
      db.exec(`
        CREATE TABLE speeds (
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title_id   TEXT NOT NULL,
          rate       REAL NOT NULL CHECK (rate BETWEEN 0.5 AND 3),
          changed_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, title_id)
        ) STRICT;
      `),
  },
  {
    // The chapters Audible gives a book (chapters/kept.ts), as JSON, for the files whose own chapters
    // `files` stands for and whose length is `duration`: null where it has none that fit them.
    id: 66,
    name: 'book_chapters',
    up: (db) =>
      db.exec(`
        CREATE TABLE book_chapters (
          book_id  TEXT PRIMARY KEY,
          files    TEXT NOT NULL,
          duration REAL NOT NULL,
          chapters TEXT,
          asked_at INTEGER NOT NULL
        ) STRICT;
      `),
  },
  {
    // What the random order of a show's episodes is made of, in the person's sort of it and in each run
    // that goes that way; null in any other order. One with a seed is random, whatever its sort or its
    // direction says.
    id: 67,
    name: 'random_episodes',
    up: (db) => {
      db.exec(`
        ALTER TABLE episode_sorts ADD COLUMN seed INTEGER;
        ALTER TABLE runs ADD COLUMN seed INTEGER;
      `);
    },
  },
  {
    // Listening that no open play reports, by when it was, until Audiobookshelf has it as a session of
    // its own under `id` (store/lateListens.ts). item_id is the book's or the episode's own id.
    id: 68,
    name: 'late_listens',
    up: (db) =>
      db.exec(`
        CREATE TABLE late_listens (
          id         TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          device_id  TEXT NOT NULL,
          item_id    TEXT NOT NULL,
          started_at INTEGER NOT NULL,
          ended_at   INTEGER NOT NULL,
          began_from REAL NOT NULL CHECK (began_from >= 0),
          position   REAL NOT NULL CHECK (position >= 0),
          listened   REAL NOT NULL CHECK (listened >= 0),
          told       INTEGER NOT NULL DEFAULT 0 CHECK (told IN (0, 1)),
          tried_at   INTEGER NOT NULL
        ) STRICT;
        CREATE INDEX late_listens_item ON late_listens (user_id, item_id, ended_at);
      `),
  },
  {
    id: 69,
    name: 'mixes',
    up: (db) => {
      // A list may be a mix, of books and shows, and a list may keep a queue going. mix_turns orders a
      // mix's titles by when each one's turn last ended: turned counts up from 1, and down from -1 for a
      // turn begun and not over. A run of
      // list_id is that digest's own, no listen of the person's. SQLite changes a check only by
      // rebuilding the table, and dropping lists empties what refers to it (foreign keys stay on in a
      // migration's transaction), so all of that is kept aside and put back.
      const children = ['list_items', 'list_imports', 'saved_shuffles'];
      for (const child of children) {
        db.exec(`CREATE TEMP TABLE keep_${child} AS SELECT * FROM ${child} ORDER BY rowid`);
      }
      db.exec(`
        CREATE TEMP TABLE keep_listening_sessions AS SELECT * FROM listening_sessions;

        CREATE TABLE lists_new (
          id         TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind       TEXT NOT NULL
                       CHECK (kind IN ('listening', 'playlist', 'digest', 'music', 'mix')),
          name       TEXT NOT NULL,
          all_shows  INTEGER NOT NULL DEFAULT 0 CHECK (all_shows IN (0, 1)),
          play_order TEXT CHECK (play_order IN ('oldest', 'newest')),
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          CHECK ((play_order IS NOT NULL) = (kind = 'digest')),
          CHECK (all_shows = 0 OR kind = 'digest')
        );
        INSERT INTO lists_new (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
          SELECT id, user_id, kind, name, all_shows, play_order, created_at, updated_at
          FROM lists ORDER BY rowid;
      `);
      mustEqual(db, 'lists', 'lists_new');
      db.exec(`
        DROP TABLE lists;
        ALTER TABLE lists_new RENAME TO lists;
        CREATE INDEX idx_lists_user_id ON lists(user_id);
        CREATE UNIQUE INDEX idx_lists_the_digest ON lists(user_id) WHERE all_shows = 1;
        UPDATE listening_sessions SET spoken_digest =
          (SELECT spoken_digest FROM keep_listening_sessions AS k
           WHERE k.device_id = listening_sessions.device_id);
      `);
      for (const child of children) {
        db.exec(`DELETE FROM ${child}; INSERT INTO ${child} SELECT * FROM keep_${child}`);
      }
      for (const table of [...children, 'listening_sessions']) {
        mustEqual(db, `keep_${table}`, table);
        db.exec(`DROP TABLE keep_${table}`);
      }

      db.exec(`
        CREATE TABLE queue_going_new (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          kind        TEXT NOT NULL CHECK (kind IN ('show', 'list')),
          source      TEXT CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT,
          list_id     TEXT,
          PRIMARY KEY (device_id, queue),
          CHECK ((kind = 'list') = (list_id IS NOT NULL)),
          CHECK ((kind = 'list') = (source IS NULL)),
          CHECK ((source IS NULL) = (upstream_id IS NULL))
        );
        INSERT INTO queue_going_new (device_id, queue, kind, source, upstream_id)
          SELECT device_id, queue, kind, source, upstream_id FROM queue_going;
      `);
      mustEqual(db, 'queue_going', 'queue_going_new');
      db.exec(`
        DROP TABLE queue_going;
        ALTER TABLE queue_going_new RENAME TO queue_going;

        CREATE TABLE mix_turns (
          list_id  TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
          title_id TEXT NOT NULL,
          turned   INTEGER NOT NULL CHECK (turned <> 0),
          PRIMARY KEY (list_id, title_id)
        ) STRICT;

        ALTER TABLE runs ADD COLUMN list_id TEXT REFERENCES lists(id) ON DELETE CASCADE;
      `);
    },
  },
  {
    id: 70,
    name: 'digests_as_mixes',
    up: digestsAsMixes,
  },
  {
    // Whether Clear left each queue with its current item alone, so that nothing follows it by itself.
    id: 71,
    name: 'cleared_queues',
    up: (db) =>
      db.exec(`
        ALTER TABLE listening_sessions ADD COLUMN cleared_music INTEGER NOT NULL DEFAULT 0
          CHECK (cleared_music IN (0, 1));
        ALTER TABLE listening_sessions ADD COLUMN cleared_spoken INTEGER NOT NULL DEFAULT 0
          CHECK (cleared_spoken IN (0, 1));
      `),
  },
  {
    // A person's YouTube account, its id kept only as a keyed hash (null when unknown), and for each video of their channels the place last seen on each
    // side: a position in seconds, or finished; both null for nothing there.
    id: 72,
    name: 'youtube_accounts',
    up: (db) =>
      db.exec(`
        CREATE TABLE youtube_accounts (
          user_id            TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          cookies_ciphertext TEXT NOT NULL,
          account_hash       TEXT,
          state              TEXT NOT NULL CHECK (state IN ('connected', 'expired')),
          connected_at       INTEGER NOT NULL,
          last_synced_at     INTEGER
        ) STRICT;
        CREATE TABLE youtube_places (
          user_id          TEXT NOT NULL REFERENCES youtube_accounts(user_id) ON DELETE CASCADE,
          video_id         TEXT NOT NULL,
          youtube_position REAL,
          youtube_finished INTEGER CHECK (youtube_finished IN (0, 1)),
          own_position     REAL,
          own_finished     INTEGER CHECK (own_finished IN (0, 1)),
          PRIMARY KEY (user_id, video_id)
        ) STRICT, WITHOUT ROWID;
      `),
  },
  {
    // Which of a title's runs each device is on, as one before the latest may be gone on with there
    // while another device plays the latest.
    id: 73,
    name: 'device_runs',
    up: (db) =>
      db.exec(`
        CREATE TABLE device_runs (
          device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          title_id  TEXT NOT NULL,
          run_id    TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
          PRIMARY KEY (device_id, title_id)
        ) STRICT, WITHOUT ROWID;
        CREATE INDEX idx_device_runs_run ON device_runs (run_id);
      `),
  },
  {
    // When each thing was first finished. A listen of a show under way passes over finished episodes from
    // now on, unless it is known to have begun on one.
    id: 74,
    name: 'relistens',
    up: (db) =>
      db.exec(`
        ALTER TABLE played_items ADD COLUMN first_at INTEGER NOT NULL DEFAULT 0;
        UPDATE played_items SET first_at = finished_at;
        UPDATE runs SET unplayed_only = 1
          WHERE kind = 'show' AND ended_at IS NULL AND NOT EXISTS (
            SELECT 1 FROM played_items p
              WHERE p.user_id = runs.user_id AND p.source = 'abs' AND p.item_id = runs.began_on
                AND p.finished_at <= runs.started_at);
      `),
  },
  {
    // How an entry came on its list (`CAME` in store/lists.ts), as an import run again keeps the person's own.
    id: 75,
    name: 'list_items_came',
    up: (db) =>
      db.exec(`
        ALTER TABLE list_items ADD COLUMN came INTEGER NOT NULL DEFAULT 1 CHECK (came IN (0, 1, 2));
        UPDATE list_items SET came = 0 WHERE list_id IN (SELECT list_id FROM list_imports);
      `),
  },
  {
    // The shows whose last follower unsubscribed, and when (library/leftShows.ts).
    id: 76,
    name: 'left_shows',
    up: (db) =>
      db.exec(`
        CREATE TABLE left_shows (
          source  TEXT NOT NULL CHECK (source IN ('abs')),
          item_id TEXT NOT NULL,
          left_at INTEGER NOT NULL,
          PRIMARY KEY (source, item_id)
        ) STRICT, WITHOUT ROWID;
      `),
  },
  {
    // The radio of a song may keep a queue going. SQLite changes a check only by rebuilding the table.
    id: 78,
    name: 'radio_going',
    up: (db) => {
      db.exec(`
        CREATE TABLE queue_going_new (
          device_id   TEXT NOT NULL REFERENCES listening_sessions(device_id) ON DELETE CASCADE,
          queue       TEXT NOT NULL CHECK (queue IN ('music', 'spoken')),
          kind        TEXT NOT NULL CHECK (kind IN ('show', 'list', 'radio')),
          source      TEXT CHECK (source IN ('abs', 'jellyfin', 'ytmusic')),
          upstream_id TEXT,
          list_id     TEXT,
          PRIMARY KEY (device_id, queue),
          CHECK ((kind = 'list') = (list_id IS NOT NULL)),
          CHECK ((kind = 'list') = (source IS NULL)),
          CHECK ((source IS NULL) = (upstream_id IS NULL))
        );
        INSERT INTO queue_going_new (device_id, queue, kind, source, upstream_id, list_id)
          SELECT device_id, queue, kind, source, upstream_id, list_id FROM queue_going;
      `);
      mustEqual(db, 'queue_going', 'queue_going_new');
      db.exec(`
        DROP TABLE queue_going;
        ALTER TABLE queue_going_new RENAME TO queue_going;
      `);
    },
  },
  {
    // Covers found for the library's albums Jellyfin has none for (covers/kept.ts); no image: none found.
    id: 79,
    name: 'album_covers',
    up: (db) =>
      db.exec(`
        CREATE TABLE album_covers (
          source   TEXT NOT NULL CHECK (source = 'jellyfin'),
          album_id TEXT NOT NULL PRIMARY KEY,
          asked_by TEXT NOT NULL,
          asked_at INTEGER NOT NULL,
          failed   INTEGER NOT NULL CHECK (failed IN (0, 1)),
          mime     TEXT,
          image    BLOB,
          CHECK ((mime IS NULL) = (image IS NULL)),
          FOREIGN KEY (source, album_id)
            REFERENCES index_items(source, upstream_id) ON DELETE CASCADE
        ) STRICT;
      `),
  },
  {
    // In Progress, the mix Auralis keeps of what a person is in the middle of: one each.
    id: 80,
    name: 'in_progress_mix',
    up: (db) =>
      db.exec(`
        ALTER TABLE lists ADD COLUMN in_progress INTEGER NOT NULL DEFAULT 0
          CHECK (in_progress IN (0, 1) AND (in_progress = 0 OR kind = 'mix'));
        CREATE UNIQUE INDEX idx_lists_in_progress ON lists(user_id) WHERE in_progress = 1;
      `),
  },
  {
    // The radio of an episode: the episodes it names (store/feedEpisodes.ts), its run, and which entries it picked.
    id: 81,
    name: 'spoken_radio',
    up: (db) =>
      db.exec(`
        CREATE TABLE feed_episodes (
          id           TEXT PRIMARY KEY,
          show_id      TEXT NOT NULL,
          show_title   TEXT NOT NULL,
          feed_url     TEXT NOT NULL,
          itunes_id    TEXT,
          guid         TEXT NOT NULL,
          title        TEXT NOT NULL,
          description  TEXT,
          published_at INTEGER,
          duration     REAL NOT NULL CHECK (duration > 0),
          audio_url    TEXT NOT NULL,
          mime         TEXT NOT NULL,
          art_url      TEXT,
          seen_at      INTEGER NOT NULL
        ) STRICT;
        CREATE INDEX idx_feed_episodes_show ON feed_episodes(show_id);
        ALTER TABLE listening_sessions ADD COLUMN spoken_radio TEXT;
        ALTER TABLE queue_items ADD COLUMN radio INTEGER NOT NULL DEFAULT 0 CHECK (radio IN (0, 1));
        ALTER TABLE play_history ADD COLUMN radio INTEGER NOT NULL DEFAULT 0 CHECK (radio IN (0, 1));
      `),
  },
  {
    // When what Audiobookshelf was last told of each item was made (store/toldPlaces.ts).
    id: 82,
    name: 'told_places',
    up: (db) =>
      db.exec(`
        CREATE TABLE told_places (
          user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          item_id     TEXT NOT NULL,
          last_update INTEGER NOT NULL,
          made_at     INTEGER NOT NULL,
          PRIMARY KEY (user_id, item_id)
        ) STRICT, WITHOUT ROWID;
      `),
  },
  {
    // A fourth source of songs played: those counted here as they play, for a player that does not tell of
    // them by itself, which a device is known by. A CHECK cannot be altered, so both tables are built again.
    id: 83,
    name: 'played_in_auralis',
    up: (db) =>
      db.exec(`
        CREATE TABLE new_play_imports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('spotify', 'youtube', 'airwyrm', 'auralis')),
          label TEXT NOT NULL,
          at INTEGER NOT NULL
        );
        INSERT INTO new_play_imports SELECT id, user_id, source, label, at FROM play_imports;
        CREATE TABLE new_imported_plays (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('spotify', 'youtube', 'airwyrm', 'auralis')),
          at INTEGER NOT NULL,
          track_id TEXT NOT NULL,
          title TEXT NOT NULL,
          artist TEXT NOT NULL,
          song TEXT NOT NULL,
          played_ms INTEGER,
          skipped INTEGER NOT NULL CHECK (skipped IN (0, 1)),
          import_id INTEGER NOT NULL REFERENCES new_play_imports(id) ON DELETE CASCADE,
          planned INTEGER NOT NULL DEFAULT 0 CHECK (planned IN (0, 1)),
          album TEXT,
          PRIMARY KEY (user_id, source, at, track_id)
        ) WITHOUT ROWID;
        INSERT INTO new_imported_plays
          SELECT user_id, source, at, track_id, title, artist, song, played_ms, skipped, import_id,
            planned, album
          FROM imported_plays;
        DROP TABLE imported_plays;
        DROP TABLE play_imports;
        ALTER TABLE new_play_imports RENAME TO play_imports;
        ALTER TABLE new_imported_plays RENAME TO imported_plays;
        CREATE INDEX imported_plays_by_song ON imported_plays (user_id, song);
        CREATE INDEX imported_plays_by_track ON imported_plays (user_id, source, track_id);
        CREATE INDEX imported_plays_by_import ON imported_plays (import_id);
        CREATE UNIQUE INDEX one_import_here ON play_imports (user_id, source)
          WHERE source IN ('airwyrm', 'auralis');
        ALTER TABLE devices ADD COLUMN tells_plays INTEGER NOT NULL DEFAULT 0
          CHECK (tells_plays IN (0, 1));
      `),
  },
  {
    // Which app a device is (auth/clients.ts), beside its kind; of one from before, only the kind is known. The
    // CHECK on a sign-in's client named the two there were, so its table is built again: the list is in the code.
    id: 84,
    name: 'known_clients',
    up: (db) =>
      db.exec(`
        ALTER TABLE devices ADD COLUMN client TEXT NOT NULL DEFAULT 'web';
        UPDATE devices SET client = kind;
        CREATE TABLE new_login_requests (
          state_hash    TEXT PRIMARY KEY,
          binding_hash  TEXT,
          nonce         TEXT NOT NULL,
          verifier      TEXT NOT NULL,
          client        TEXT NOT NULL,
          return_to     TEXT NOT NULL,
          app_challenge TEXT,
          device_id     TEXT,
          expires_at    INTEGER NOT NULL,
          app_state     TEXT
        );
        INSERT INTO new_login_requests
          SELECT state_hash, binding_hash, nonce, verifier, client, return_to, app_challenge, device_id,
            expires_at, app_state
          FROM login_requests;
        DROP TABLE login_requests;
        ALTER TABLE new_login_requests RENAME TO login_requests;
      `),
  },
  {
    // Where a chapter or an episode was left, for a Back to it.
    id: 85,
    name: 'plays_left_at',
    up: (db) =>
      db.exec(`
        ALTER TABLE play_history ADD COLUMN position_ms INTEGER;
        ALTER TABLE play_history ADD COLUMN position_at INTEGER;
      `),
  },
  {
    // Where the chapter a book's run is on lies in the book, as the index has no chapters.
    id: 86,
    name: 'chapters_of_runs',
    up: (db) =>
      db.exec(`
        ALTER TABLE runs ADD COLUMN chapter_start REAL;
        ALTER TABLE runs ADD COLUMN chapter_end REAL;
      `),
  },
  {
    // A digest plays in the one spoken queue, as any mix does, so none is put aside for it. Of autoplay's picks,
    // list_id names the digest whose turn one is.
    id: 87,
    name: 'one_spoken_queue',
    up: oneSpokenQueue,
  },
  {
    // What of a show reached the index up to seen_at is no news to a run of it: at first, what was there when it
    // was last heard. While it plays what came out since, aside_from is where it goes on from, aside_published
    // when that came out, and aside_since after when it was news.
    id: 88,
    name: 'news_in_runs',
    up: (db) =>
      db.exec(`
        ALTER TABLE runs ADD COLUMN seen_at INTEGER;
        ALTER TABLE runs ADD COLUMN aside_from TEXT;
        ALTER TABLE runs ADD COLUMN aside_published INTEGER;
        ALTER TABLE runs ADD COLUMN aside_since INTEGER;
        UPDATE runs SET seen_at = heard_at WHERE kind = 'show';
      `),
  },
  {
    // A podcast is called one everywhere: in the kinds, in the names of tables and columns, and in the two
    // JSON values that have it by name.
    id: 89,
    name: 'podcasts_by_name',
    up: (db) => {
      const kinds = ['index_items', 'saved_shuffles', 'runs', 'queue_groups', 'queue_going'];
      renameKind(db, kinds, 'show', 'podcast');
      db.exec(`
        ALTER TABLE show_unfollows RENAME TO podcast_unfollows;
        ALTER TABLE left_shows RENAME TO left_podcasts;
        ALTER TABLE episode_sorts RENAME COLUMN show_id TO podcast_id;
        ALTER TABLE lists RENAME COLUMN all_shows TO all_podcasts;
        ALTER TABLE feed_episodes RENAME COLUMN show_id TO podcast_id;
        ALTER TABLE feed_episodes RENAME COLUMN show_title TO podcast_title;
        DROP INDEX idx_feed_episodes_show;
        CREATE INDEX idx_feed_episodes_podcast ON feed_episodes(podcast_id);

        UPDATE listening_sessions
          SET spoken_radio = json_set(
            json_remove(spoken_radio, '$.shows'),
            '$.podcasts', json_extract(spoken_radio, '$.shows') -> '$')
          WHERE json_type(spoken_radio, '$.shows') IS NOT NULL;
        UPDATE requests
          SET release = json_set(
            json_remove(release, '$.details.show'),
            '$.details.podcast', json_extract(release, '$.details.show') -> '$')
          WHERE medium = 'podcast' AND json_type(release, '$.details.show') IS NOT NULL;
      `);
    },
  },
];

/** An entry of a queue put aside, as its JSON has it, as far as `digestsAsMixes` reads it. */
interface SavedEntry {
  itemId: string;
  ref: { source: string; id: string };
  chapter?: number;
  list?: string;
  group?: string;
  asked?: string;
  walk?: number;
  replayOf?: number;
  called?: boolean;
  paused?: boolean;
  position?: object;
}

/** A queue put aside, as its JSON has it: one from before a queue had `line` and `going` has neither. */
interface SavedQueueJson {
  current: SavedEntry | null;
  position: object | null;
  user: SavedEntry[];
  context: { items: SavedEntry[] } | null;
  line?: SavedEntry[];
  going?: object | null;
}

/** What autoplay's picks follow, and what a pick is, as a row of `queue_items` or `play_history` has it. */
interface PickedRow {
  item_id: string;
  source: string;
  upstream_id: string;
  chapter: number | null;
}

/**
 * A digest keeps its queue going as a mix does, instead of holding all its episodes. So of each digest's
 * queue, playing or put aside, those of its episodes that only wait leave it: the first ten are the picks
 * that play next, under the ids they have, and the digest's rule finds the rest again. What plays, what Back
 * went past, what is paused or part heard, and all a person put there stays. Each row not of these is
 * compared with what it was, and anything lost, made or changed throws, which rolls it all back.
 */
function digestsAsMixes(db: Database.Database): void {
  /** As many picks as autoplay keeps. */
  const most = 10;
  const tables = db
    .prepare<[], { name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_migrations'`,
    )
    .all()
    .map(({ name }) => name);
  const count = (table: string) =>
    db.prepare<[], { n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`).get()!.n;
  const had = new Map(tables.map((table) => [table, count(table)]));
  const newestPlay = db.prepare<[string], PickedRow>(
    `SELECT '' AS item_id, source, upstream_id, chapter FROM play_history
     WHERE device_id = ? AND queue = 'spoken' AND skipped = 0 ORDER BY seq DESC LIMIT 1`,
  );
  const orThrow = (after: PickedRow | undefined, device: string): PickedRow => {
    if (after === undefined) {
      throw new Error(`digest queue of device ${device}: its episodes wait behind nothing`);
    }
    return after;
  };

  db.exec(`
    CREATE TEMP TABLE digest_devices AS
      SELECT device_id, spoken_digest AS list_id FROM listening_sessions
      WHERE spoken_digest IS NOT NULL;
    CREATE TEMP TABLE keep_items AS SELECT * FROM queue_items;
    CREATE TEMP TABLE keep_going AS SELECT * FROM queue_going;
    CREATE TEMP TABLE keep_picks AS SELECT * FROM autoplay_picks
      WHERE queue <> 'spoken' OR device_id NOT IN (SELECT device_id FROM digest_devices);
    CREATE TEMP TABLE digest_waiting AS
      SELECT device_id, item_id, source, upstream_id, chapter,
        ROW_NUMBER() OVER (PARTITION BY device_id ORDER BY
          CASE segment WHEN 'user' THEN 0 WHEN 'context' THEN 1 ELSE 2 END, ord) - 1 AS ord
      FROM queue_items JOIN digest_devices USING (device_id, list_id)
      WHERE queue = 'spoken' AND segment <> 'current' AND walk IS NULL AND replay_of IS NULL
        AND paused = 0 AND called = 0 AND asked IS NULL AND group_id IS NULL
        AND position_ms IS NULL;
    CREATE TEMP TABLE digest_next AS
      SELECT device_id, ord, item_id, source, upstream_id, chapter
      FROM digest_waiting WHERE ord < ${most};
    DELETE FROM queue_items WHERE EXISTS (SELECT 1 FROM digest_waiting AS w
      WHERE w.device_id = queue_items.device_id AND w.item_id = queue_items.item_id);
    DELETE FROM autoplay_picks
      WHERE queue = 'spoken' AND device_id IN (SELECT device_id FROM digest_devices);
    INSERT INTO queue_going (device_id, queue, kind, list_id)
      SELECT device_id, 'spoken', 'list', list_id FROM digest_devices;
  `);
  // What the picks follow: the last entry queued that is not to be called over, else what plays.
  const last = db.prepare<[string], PickedRow>(
    `SELECT item_id, source, upstream_id, chapter FROM queue_items
     WHERE device_id = ? AND queue = 'spoken'
     ORDER BY called, CASE segment WHEN 'line' THEN 0 WHEN 'context' THEN 1 WHEN 'user' THEN 2 ELSE 3 END,
       ord DESC LIMIT 1`,
  );
  const addPicks = db.prepare(
    `INSERT INTO autoplay_picks (device_id, queue, ord, after_source, after_upstream_id, after_chapter,
       item_id, source, upstream_id, chapter)
     SELECT device_id, 'spoken', ord, ?, ?, ?, item_id, source, upstream_id, chapter
     FROM digest_next WHERE device_id = ?`,
  );
  const playing = db
    .prepare<[], { device: string }>('SELECT DISTINCT device_id AS device FROM digest_next')
    .all();
  for (const { device } of playing) {
    const after = orThrow(last.get(device) ?? newestPlay.get(device), device);
    addPicks.run(after.source, after.upstream_id, after.chapter, device);
  }

  mustEqual(
    db,
    'keep_items',
    `(SELECT * FROM queue_items UNION ALL SELECT * FROM keep_items AS k
      WHERE EXISTS (SELECT 1 FROM digest_waiting AS w
        WHERE w.device_id = k.device_id AND w.item_id = k.item_id))`,
  );
  mustEqual(
    db,
    'keep_going',
    `(SELECT * FROM queue_going
      WHERE queue <> 'spoken' OR device_id NOT IN (SELECT device_id FROM digest_devices))`,
  );
  mustEqual(
    db,
    'keep_picks',
    `(SELECT * FROM autoplay_picks
      WHERE queue <> 'spoken' OR device_id NOT IN (SELECT device_id FROM digest_devices))`,
  );
  mustEqual(
    db,
    'digest_next',
    `(SELECT * FROM autoplay_picks
      WHERE queue = 'spoken' AND device_id IN (SELECT device_id FROM digest_devices))`,
  );

  const moved = (table: string, by: number) => had.set(table, had.get(table)! + by);
  moved('queue_items', -count('digest_waiting'));
  moved('queue_going', count('digest_devices'));
  moved('autoplay_picks', count('keep_picks') + count('digest_next') - had.get('autoplay_picks')!);
  for (const table of ['digest_devices', 'keep_items', 'keep_going', 'keep_picks']) {
    db.exec(`DROP TABLE temp.${table}`);
  }
  db.exec('DROP TABLE temp.digest_next; DROP TABLE temp.digest_waiting');

  setAsideAsMixes(db, most, (device) => orThrow(newestPlay.get(device), device));

  for (const [table, rows] of had) {
    const has = count(table);
    if (has !== rows) throw new Error(`${table}: ${has} rows, not the ${rows} there should be`);
  }
}

/** As `digestsAsMixes`, of the digests' queues put aside, each kept as JSON; your own are left alone. */
function setAsideAsMixes(
  db: Database.Database,
  most: number,
  newestPlay: (device: string) => PickedRow,
): void {
  const queuedIn = ({ user, context, line = [] }: SavedQueueJson) => [
    ...user,
    ...(context?.items ?? []),
    ...line,
  ];
  const saved = db
    .prepare<[], { device: string; owner: string; queue: string }>(
      `SELECT device_id AS device, owner, queue FROM saved_queues WHERE owner <> ''`,
    )
    .all();
  const isDigest = db.prepare("SELECT 1 FROM lists WHERE id = ? AND kind = 'digest'");
  const write = db.prepare(
    'UPDATE saved_queues SET queue = ?, autoplay = ? WHERE device_id = ? AND owner = ?',
  );
  const written = db.prepare<[string, string], { queue: string; autoplay: string | null }>(
    'SELECT queue, autoplay FROM saved_queues WHERE device_id = ? AND owner = ?',
  );
  for (const { device, owner, queue } of saved) {
    const where = `queue of ${owner} put aside on device ${device}`;
    if (isDigest.get(owner) === undefined) throw new Error(`${where}: it is no digest's`);
    const was = JSON.parse(queue) as SavedQueueJson;
    if (was.going != null) throw new Error(`${where}: something keeps it going already`);
    const waits = (item: SavedEntry) =>
      item.list === owner &&
      [item.walk, item.replayOf, item.asked, item.group, item.position].every(
        (one) => one === undefined,
      ) &&
      !item.paused &&
      !item.called;
    const stays = (items: SavedEntry[]) => items.filter((item) => !waits(item));
    const is: SavedQueueJson = {
      ...was,
      user: stays(was.user),
      context: was.context && { ...was.context, items: stays(was.context.items) },
      ...(was.line === undefined ? {} : { line: stays(was.line) }),
      going: { kind: 'list', list: owner },
    };
    const next = queuedIn(was).filter(waits).slice(0, most);
    const entryOf = ({ ref, chapter }: Pick<SavedEntry, 'ref' | 'chapter'>) => ({
      ref,
      ...(chapter === undefined ? {} : { chapter }),
    });
    const behind = () => {
      const left = queuedIn(is);
      const item = left.findLast(({ called }) => !called) ?? is.current ?? left.at(-1);
      if (item !== undefined) return entryOf(item);
      const { source, upstream_id: id, chapter } = newestPlay(device);
      return { ref: { source, id }, ...(chapter === null ? {} : { chapter }) };
    };
    const picks = next.map((item) => ({ itemId: item.itemId, ...entryOf(item) }));
    const autoplay = next.length === 0 ? null : JSON.stringify({ after: behind(), picks });
    write.run(JSON.stringify(is), autoplay, device, owner);

    const kept = written.get(device, owner)!;
    const now = JSON.parse(kept.queue) as SavedQueueJson;
    const picked = (JSON.parse(kept.autoplay ?? '{"picks":[]}') as { picks: SavedEntry[] }).picks;
    const text = (one: unknown) => JSON.stringify(one);
    const idsOf = (items: readonly SavedEntry[]) => items.map(({ itemId }) => itemId);
    const isSame =
      text([now.current, now.position]) === text([was.current, was.position]) &&
      text(queuedIn(now)) === text(stays(queuedIn(was))) &&
      text(idsOf(picked)) === text(idsOf(next)) &&
      queuedIn(now).length + queuedIn(was).filter(waits).length === queuedIn(was).length;
    if (!isSame) throw new Error(`${where}: it is not what it was`);
  }
}

type Row = Record<string, string | number | null>;

/** A spoken queue as the rows of queue_items, queue_groups and queue_going have it, each short of its place. */
interface SpokenRows {
  current: Row | null;
  user: Row[];
  context: Row[];
  line: Row[];
  groups: Row[];
  going: Row | null;
  /** Autoplay's, where they still follow. */
  picks: Row[];
  cleared: boolean;
}

/** A queue put aside, as its JSON has it by the time there are none. */
interface AsideJson {
  current: AsideEntry | null;
  position: { ms: number; takenAt: number } | null;
  user: AsideEntry[];
  context: { group?: string; from: AsideFrom | null; items: AsideEntry[] } | null;
  line?: AsideEntry[];
  going?: AsideFrom | null;
  groups?: { id: string; from: AsideFrom | null; shuffled: boolean; out?: unknown[] }[];
  cleared?: true;
}
interface AsideEntry extends SavedEntry {
  position?: { ms: number; takenAt: number };
  radio?: true;
  heard?: { seconds: number; toldAt: number | null; playId: string | null };
  addedAt?: number;
  moved?: true;
}
/** What autoplay picked for one, and what that follows. */
interface AsidePicks {
  after: SavedPick;
  picks: (SavedPick & { itemId: string })[];
}
type SavedPick = Pick<SavedEntry, 'ref' | 'chapter'>;
interface AsideFrom {
  kind: string;
  ref?: { source: string; id: string };
  list?: string;
}

const waitingIn = ({ user, context, line }: SpokenRows) => [...user, ...context, ...line];
const heldIn = (queue: SpokenRows) => [
  ...(queue.current === null ? [] : [queue.current]),
  ...waitingIn(queue),
];

/**
 * A digest plays in the spoken queue as any mix does: the queue a person had put aside for one is in their
 * spoken queue again, and so is what they had added to a digest's put aside. Its own turns come again by its
 * rule. Only a device with a queue put aside changes. Throws, which rolls it all back, when anything that
 * plays, waited or was theirs is not there after, where it was left, but for what had ended.
 */
function oneSpokenQueue(db: Database.Database): void {
  db.exec(`
    ALTER TABLE autoplay_picks ADD COLUMN list_id TEXT;
    UPDATE autoplay_picks SET list_id = (SELECT spoken_digest FROM listening_sessions AS s
        WHERE s.device_id = autoplay_picks.device_id)
      WHERE queue = 'spoken' AND source IS NOT NULL;
  `);
  const devices = db
    .prepare<[], { device: string; active: string; cleared: number; style: string }>(
      `SELECT s.device_id AS device, s.active, s.cleared_spoken AS cleared,
         COALESCE(u.queue_style, 'youtube') AS style
       FROM listening_sessions AS s LEFT JOIN user_settings AS u ON u.user_id = s.user_id
       WHERE s.device_id IN (SELECT device_id FROM saved_queues)`,
    )
    .all();
  const saved = db.prepare<[string], { owner: string; queue: string; autoplay: string | null }>(
    'SELECT owner, queue, autoplay FROM saved_queues WHERE device_id = ? ORDER BY saved_at, owner',
  );
  const inMusic = db.prepare<[string], { id: string }>(
    "SELECT item_id AS id FROM queue_items WHERE device_id = ? AND queue = 'music'",
  );
  for (const { device, active, cleared, style } of devices) {
    const live = spokenRows(db, device, cleared === 1);
    const taken = new Set([
      ...inMusic.all(device).map(({ id }) => id),
      ...heldIn(live).map(({ item_id: id }) => id as string),
      ...live.groups.map(({ group_id: id }) => id as string),
    ]);
    const aside = saved.all(device).map(({ owner, queue, autoplay }) => ({
      owner,
      queue: asideRows(
        JSON.parse(queue) as AsideJson,
        JSON.parse(autoplay ?? 'null') as AsidePicks | null,
        taken,
      ),
    }));
    const own = aside.find(({ owner }) => owner === '')?.queue ?? null;
    // What it was on and had come to the end of would only play its last seconds again.
    if (own?.current && heldIn(live).length > 0 && hasEnded(db, own.current)) own.current = null;
    if (active === 'spoken') for (const item of own === null ? [] : heldIn(own)) item.called = 0;
    const added = aside.flatMap(({ owner, queue }) =>
      owner === '' ? [] : heldIn(queue).filter(({ list_id: list }) => list === null),
    );
    const brought = aside.flatMap(({ owner, queue }) => (owner === '' ? [] : queue.groups));

    const back = own !== null && heldIn(own).length > 0 ? joined(live, own) : live;
    const all = added.length === 0 ? back : withLast(back, added, brought, style);
    if (all === live) continue;
    const place = ({ source, upstream_id: id, chapter, position_ms: ms }: Row) =>
      [source, id, chapter, ms].join(' ');
    const [had, has] = [
      [...heldIn(live), ...(own === null ? [] : heldIn(own)), ...added],
      heldIn(all),
    ].map((items) => items.map(place).sort());
    if (had!.join('\n') !== has!.join('\n')) {
      throw new Error(`spoken queue of device ${device}: it is not all that it was`);
    }
    writeSpoken(db, device, all);
  }
  db.exec(`
    DROP TABLE saved_queues;
    ALTER TABLE listening_sessions DROP COLUMN spoken_digest;
  `);
}

/** Whether an entry was left within half a minute of its end, which for a chapter is known where a run is on it. */
function hasEnded(db: Database.Database, item: Row): boolean {
  const end = db
    .prepare<[Row], number>(
      `SELECT CASE WHEN @chapter IS NULL THEN duration ELSE
         (SELECT MAX(chapter_end) FROM runs WHERE title_id = @upstream_id AND chapter = @chapter) END
       FROM index_items WHERE source = @source AND upstream_id = @upstream_id AND duration IS NOT NULL`,
    )
    .pluck()
    .get(item);
  return end != null && item.position_ms !== null && Number(item.position_ms) >= (end - 30) * 1000;
}

/** The spoken queue of `device`. */
function spokenRows(db: Database.Database, device: string, cleared: boolean): SpokenRows {
  const rows = (table: string, order: string) =>
    db
      .prepare<[string], Row>(
        `SELECT * FROM ${table} WHERE device_id = ? AND queue = 'spoken' ORDER BY ${order}`,
      )
      .all(device);
  const items = rows('queue_items', 'ord');
  const of = (segment: string) => items.filter((item) => item.segment === segment);
  return {
    current: of('current')[0] ?? null,
    user: of('user'),
    context: of('context'),
    line: of('line'),
    groups: rows('queue_groups', 'rowid'),
    going: rows('queue_going', 'rowid')[0] ?? null,
    picks: [],
    cleared,
  };
}

/** A queue put aside as such rows. No id in it is one of those `taken`, which its own then are too. */
function asideRows(aside: AsideJson, autoplay: AsidePicks | null, taken: Set<string>): SpokenRows {
  const { context, position, groups = [] } = aside;
  const renamed = new Map<string, string>();
  const own = (id: string) => {
    const mine = taken.has(id) ? randomUUID() : id;
    taken.add(mine);
    return mine;
  };
  const from = (of: AsideFrom | null) => ({
    kind: of?.kind ?? null,
    source: of?.ref?.source ?? null,
    upstream_id: of?.ref?.id ?? null,
    list_id: of?.list ?? null,
  });
  const group = (id: string, of: AsideFrom | null, shuffled: boolean, out?: unknown[]): Row => {
    renamed.set(id, own(id));
    return {
      group_id: renamed.get(id)!,
      ...from(of),
      shuffled: Number(shuffled),
      playing: Number(id === playing),
      taken_out: out === undefined ? null : JSON.stringify(out),
    };
  };
  // One from before queues had groups plays from a thing with no id.
  const playing = context === null ? null : (context.group ?? 'playing-from');
  const its = groups.map(({ id, from: of, shuffled, out }) => group(id, of, shuffled, out));
  if (playing !== null && !renamed.has(playing)) its.push(group(playing, context!.from, false));
  // A walk Back began had ended before the queue was put aside.
  const row = (item: AsideEntry): Row => ({
    item_id: own(item.itemId),
    source: item.ref.source,
    upstream_id: item.ref.id,
    chapter: item.chapter ?? null,
    position_ms: item.position?.ms ?? null,
    position_at: item.position?.takenAt ?? null,
    list_id: item.list ?? null,
    radio: Number(item.radio ?? false),
    heard: item.heard?.seconds ?? null,
    heard_told_at: item.heard?.toldAt ?? null,
    heard_play: item.heard?.playId ?? null,
    group_id: item.group === undefined ? null : (renamed.get(item.group) ?? null),
    asked: item.asked ?? null,
    called: Number(item.called ?? false),
    paused: Number(item.paused ?? false),
    added_at: item.addedAt ?? null,
    moved: Number(item.moved ?? false),
  });
  return {
    current: aside.current && row({ ...aside.current, ...(position && { position }) }),
    user: aside.user.map(row),
    context: (context?.items ?? []).map(row),
    line: (aside.line ?? []).map(row),
    groups: its,
    going: aside.going ? from(aside.going) : null,
    picks: (autoplay?.picks ?? []).map(({ itemId, ref, chapter }) => ({
      after_source: autoplay!.after.ref.source,
      after_upstream_id: autoplay!.after.ref.id,
      after_chapter: autoplay!.after.chapter ?? null,
      item_id: itemId,
      source: ref.source,
      upstream_id: ref.id,
      chapter: chapter ?? null,
    })),
    cleared: aside.cleared === true,
  };
}

/**
 * The person's `own` queue as their spoken queue again. What `live`, that of a digest, plays goes on, then what
 * they put there, then what their own was on, paused. Their own keeps going what it did, else the digest does.
 */
function joined(live: SpokenRows, own: SpokenRows): SpokenRows {
  if (heldIn(live).length === 0) return own;
  const isCleared = live.cleared && own.cleared;
  const going = (own.cleared ? null : own.going) ?? (live.cleared ? null : live.going);
  return {
    current: live.current,
    user: [
      ...waitingIn(live),
      ...(own.current === null ? [] : [{ ...own.current, paused: 1 }]),
      ...own.user,
    ],
    context: own.context,
    line: own.line,
    groups: [...live.groups.map((group) => ({ ...group, playing: 0 })), ...own.groups],
    going: isCleared ? live.going : going,
    picks: [],
    cleared: isCleared,
  };
}

/** `queue` with `added` put last in it, and the `groups` they came with. */
function withLast(queue: SpokenRows, added: Row[], groups: Row[], style: string): SpokenRows {
  const list = style === 'auralis' ? 'line' : 'user';
  const last = added.map((item) => ({ ...item, asked: 'last', called: 0, paused: 0, moved: 0 }));
  return {
    ...queue,
    [list]: [...queue[list], ...last],
    groups: [...queue.groups, ...groups.map((group) => ({ ...group, playing: 0 }))],
    picks: [],
    ...(queue.cleared && { cleared: false, going: null }),
  };
}

/** Writes `queue` as the spoken queue of `device`, a revision on, for what follows it to be worked out anew. */
function writeSpoken(db: Database.Database, device: string, queue: SpokenRows): void {
  for (const table of ['queue_items', 'queue_groups', 'queue_going', 'autoplay_picks']) {
    db.prepare(`DELETE FROM ${table} WHERE device_id = ? AND queue = 'spoken'`).run(device);
  }
  const insert = (table: string, row: Row) => {
    const whole: Row = { ...row, device_id: device, queue: 'spoken' };
    const columns = Object.keys(whole);
    db.prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`,
    ).run(whole);
  };
  const { current } = queue;
  if (current !== null) {
    // Back from what the person's own queue was on leads to what played last.
    const last = db
      .prepare<[string], { seq: number }>(
        'SELECT seq FROM play_history WHERE device_id = ? AND skipped = 0 ORDER BY seq DESC LIMIT 1',
      )
      .get(device);
    const after = 'device_id' in current ? current.after! : (last?.seq ?? null);
    insert('queue_items', { ...current, after, segment: 'current', ord: 0 });
  }
  for (const segment of ['user', 'context', 'line'] as const) {
    queue[segment].forEach((item, ord) => insert('queue_items', { ...item, segment, ord }));
  }
  for (const group of queue.groups) insert('queue_groups', group);
  if (queue.going !== null) insert('queue_going', queue.going);
  queue.picks.forEach((pick, ord) => insert('autoplay_picks', { ...pick, ord }));
  db.prepare(
    'UPDATE listening_sessions SET cleared_spoken = ?, autoplay_at = NULL, rev = rev + 1 WHERE device_id = ?',
  ).run(Number(queue.cleared), device);
}

/**
 * Calls the kind `old` `name` in `tables`, whose CHECKs name it. SQLite cannot alter a CHECK, and building
 * index_items again would take with it all that hangs from it, so each definition is changed where SQLite keeps
 * it, as its documentation has it for a CHECK, and then the rows.
 */
function renameKind(
  db: Database.Database,
  tables: readonly string[],
  old: string,
  name: string,
): void {
  const version = db.pragma('schema_version', { simple: true }) as number;
  db.unsafeMode(true);
  try {
    db.pragma('writable_schema = ON');
    const rewrite = db.prepare(
      `UPDATE sqlite_master SET sql = replace(sql, @old, @name)
       WHERE type = 'table' AND name = @table AND instr(sql, @old) > 0`,
    );
    for (const table of tables) {
      const { changes } = rewrite.run({ table, old: `'${old}'`, name: `'${name}'` });
      if (changes !== 1) throw new Error(`${table}: its kinds are not as known`);
    }
    db.pragma(`schema_version = ${version + 1}`);
    db.pragma('writable_schema = RESET');
  } finally {
    db.unsafeMode(false);
  }
  for (const table of tables) {
    db.prepare(`UPDATE ${table} SET kind = ? WHERE kind = ?`).run(name, old);
  }
}

/**
 * Throws, which rolls the migration back, unless `copy` holds exactly the rows of `table`: as many,
 * each the same in every column `table` has. A queue's rows name their place in it, so its order is
 * compared too.
 */
function mustEqual(db: Database.Database, table: string, copy: string): void {
  const columns = db
    .prepare<[string], { name: string }>('SELECT name FROM pragma_table_info(?)')
    .all(table)
    .map(({ name }) => name)
    .join(', ');
  const count = (from: string) =>
    db.prepare<[], { n: number }>(`SELECT COUNT(*) AS n FROM ${from}`).get()!.n;
  const missing = (from: string, other: string) =>
    count(`(SELECT ${columns} FROM ${from} EXCEPT SELECT ${columns} FROM ${other})`);
  const [had, has] = [count(table), count(copy)];
  const [lost, made] = [missing(table, copy), missing(copy, table)];
  if (had !== has || lost > 0 || made > 0) {
    throw new Error(
      `${table}: its copy is not the same: ${had} rows, ${has} copied, ${lost} lost, ${made} new`,
    );
  }
}

/**
 * Lets a request fail with one more reason, after `last`. A CHECK cannot be altered, so requests is
 * built again from its own definition with the new reason, as request_stall did: dropping it empties
 * what refers to it, so those rows are carried across, and the trigger naming it comes off until it
 * is back.
 */
function addRequestReason(db: Database.Database, last: string, added: string): void {
  const { sql } = db
    .prepare<[], { sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'requests'",
    )
    .get()!;
  const reasons = `'${last}')`;
  if (sql.split(reasons).length !== 2) throw new Error('requests: its reasons are not as known');
  const rebuilt = sql
    .replace(/^CREATE TABLE "?requests"?\s*\(/, 'CREATE TABLE requests_rebuilt (')
    .replace(reasons, `'${last}', '${added}')`);
  if (!rebuilt.startsWith('CREATE TABLE requests_rebuilt (')) {
    throw new Error('requests: its definition is not as known');
  }
  const children = ['request_keys', 'arrived_keys', 'request_people'];
  const attached = db
    .prepare<[], { type: string; name: string; sql: string }>(
      `SELECT type, name, sql FROM sqlite_master
       WHERE type IN ('index', 'trigger') AND sql IS NOT NULL
         AND (tbl_name = 'requests' OR name = 'request_people_last_left')`,
    )
    .all();
  for (const child of children)
    db.exec(`CREATE TEMP TABLE keep_${child} AS SELECT * FROM ${child}`);
  db.exec('DROP TRIGGER request_people_last_left');
  db.exec(rebuilt);
  db.exec('INSERT INTO requests_rebuilt SELECT * FROM requests');
  db.exec('DROP TABLE requests');
  db.exec('ALTER TABLE requests_rebuilt RENAME TO requests');
  for (const child of children) {
    db.exec(`DELETE FROM ${child}`);
    db.exec(`INSERT INTO ${child} SELECT * FROM keep_${child}`);
    db.exec(`DROP TABLE keep_${child}`);
  }
  for (const one of attached) db.exec(one.sql);
}

export function runMigrations(
  db: Database.Database,
  list: readonly Migration[] = migrations,
): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (
       id INTEGER PRIMARY KEY,
       name TEXT NOT NULL,
       applied_at INTEGER NOT NULL
     );`,
  );

  const applied = new Set(
    (db.prepare('SELECT id FROM _migrations').all() as { id: number }[]).map((row) => row.id),
  );
  const recordApplied = db.prepare(
    'INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of list) {
    if (applied.has(migration.id)) continue;
    db.transaction(() => {
      migration.up(db);
      recordApplied.run(migration.id, migration.name, Date.now());
    })();
  }
}
