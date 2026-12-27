import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openSession, type SessionQueue } from './listening.js';
import { migrations, runMigrations, type Migration } from './migrations.js';

const appliedIds = (db: Database.Database) =>
  (db.prepare('SELECT id FROM _migrations ORDER BY id').all() as { id: number }[]).map(
    (row) => row.id,
  );

describe('runMigrations', () => {
  it('applies every migration once and records each one', () => {
    const db = new Database(':memory:');

    runMigrations(db);
    runMigrations(db);

    expect(appliedIds(db)).toEqual(migrations.map((m) => m.id));
    db.close();
  });

  it('applies a later migration to a database that already has rows, keeping them', () => {
    const db = new Database(':memory:');
    runMigrations(db);
    const now = Date.now();
    db.prepare(
      `INSERT INTO users (id, username, role, created_at, updated_at)
       VALUES ('user-1', 'kara', 'member', ?, ?)`,
    ).run(now, now);

    const later: Migration = {
      id: Math.max(...migrations.map((m) => m.id)) + 1,
      name: 'probe',
      up: (d) => d.exec("ALTER TABLE users ADD COLUMN probe TEXT NOT NULL DEFAULT 'x'"),
    };
    runMigrations(db, [...migrations, later]);

    expect(db.prepare('SELECT username, probe FROM users').all()).toEqual([
      { username: 'kara', probe: 'x' },
    ]);
    expect(appliedIds(db)).toEqual([...migrations.map((m) => m.id), later.id]);
    db.close();
  });
});

describe('the migration that lets a request fail stalled', () => {
  const at = 1_000;
  function withOneOfEach() {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 19),
    );
    db.prepare(
      `INSERT INTO users (id, username, role, created_at, updated_at)
       VALUES ('ana', 'ana', 'member', ?, ?)`,
    ).run(at, at);
    const add = db.prepare(
      `INSERT INTO requests (id, medium, target, status, created_at, updated_at)
       VALUES (?, 'book', '{}', 'requested', ?, ?)`,
    );
    const person = db.prepare(
      'INSERT INTO request_people (request_id, user_id, joined_at) VALUES (?, ?, ?)',
    );
    const key = db.prepare('INSERT INTO request_keys (medium, key, request_id) VALUES (?, ?, ?)');
    for (const id of ['r1', 'r2']) {
      add.run(id, at, at);
      person.run(id, 'ana', at);
      key.run('book', `asin:${id}`, id);
    }
    db.prepare(
      `UPDATE requests SET status = 'inLibrary', result_source = 'abs', result_id = 'i' WHERE id = 'r2'`,
    ).run();
    runMigrations(db);
    return db;
  }

  it('keeps every request, who is on it, and its keys', () => {
    const db = withOneOfEach();
    const rows = (sql: string) => db.prepare(sql).all();
    expect(rows('SELECT id, status, progress_at FROM requests ORDER BY id')).toEqual([
      { id: 'r1', status: 'requested', progress_at: null },
      { id: 'r2', status: 'inLibrary', progress_at: null },
    ]);
    expect(rows('SELECT request_id, user_id FROM request_people ORDER BY request_id')).toEqual([
      { request_id: 'r1', user_id: 'ana' },
      { request_id: 'r2', user_id: 'ana' },
    ]);
    expect(rows('SELECT request_id, key FROM request_keys')).toEqual([
      { request_id: 'r1', key: 'asin:r1' },
    ]);
    expect(rows('SELECT request_id, key FROM arrived_keys')).toEqual([
      { request_id: 'r2', key: 'asin:r2' },
    ]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('takes the new reason, and still refuses one nobody knows', () => {
    const db = withOneOfEach();
    const fail = db.prepare(
      `UPDATE requests SET status = 'failed', failed_step = 'downloading', reason = ? WHERE id = 'r1'`,
    );
    expect(fail.run('downloadStalled').changes).toBe(1);
    expect(() => fail.run('tracker down')).toThrow();
    db.close();
  });

  it('keeps what the table’s triggers and references do', () => {
    const db = withOneOfEach();
    db.prepare(
      `UPDATE requests SET status = 'inLibrary', result_source = 'abs', result_id = 'j' WHERE id = 'r1'`,
    ).run();
    expect(db.prepare(`SELECT key FROM arrived_keys WHERE request_id = 'r1'`).all()).toEqual([
      { key: 'asin:r1' },
    ]);
    db.prepare(`DELETE FROM request_people WHERE request_id = 'r2'`).run();
    expect(db.prepare(`SELECT id FROM requests WHERE id = 'r2'`).get()).toBeUndefined();
    expect(db.prepare(`SELECT 1 FROM arrived_keys WHERE request_id = 'r2'`).get()).toBeUndefined();
    db.close();
  });
});

describe('[M3.albums] the migration that lets a request fail with the wrong release', () => {
  const at = 1_000;
  const everything = 'SELECT * FROM requests ORDER BY id';
  /** Three album requests, with their people and keys, made before migration `until`, then upgraded. */
  function withRequestsBefore(until = 29) {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id < until),
    );
    db.prepare(
      `INSERT INTO users (id, username, role, created_at, updated_at)
       VALUES ('ana', 'ana', 'member', ?, ?)`,
    ).run(at, at);
    const add = db.prepare(
      `INSERT INTO requests (id, medium, target, status, failed_step, reason, progress, release,
         candidates, handle, step_key, version, result_source, result_id, progress_at, held_since,
         auto_starts, created_at, updated_at)
       VALUES (?, 'album', '{"title":"t"}', ?, ?, ?, ?, '{"id":"r"}', '[{"id":"o"}]', ?, ?, 3,
         ?, ?, ?, ?, ?, ?, ?)`,
    );
    add.run(
      'r1',
      'downloading',
      null,
      null,
      0.5,
      '{"hash":"h"}',
      null,
      null,
      null,
      at,
      at,
      2,
      at,
      at,
    );
    add.run(
      'r2',
      'inLibrary',
      null,
      null,
      null,
      null,
      null,
      'jellyfin',
      'j',
      null,
      null,
      0,
      at,
      at,
    );
    add.run(
      'r3',
      'failed',
      'downloading',
      'downloadStalled',
      null,
      null,
      'k',
      null,
      null,
      at,
      null,
      1,
      at,
      at,
    );
    const person = db.prepare(
      'INSERT INTO request_people (request_id, user_id, joined_at) VALUES (?, ?, ?)',
    );
    const key = db.prepare(
      "INSERT INTO request_keys (medium, key, request_id) VALUES ('album', ?, ?)",
    );
    for (const id of ['r1', 'r2', 'r3']) {
      person.run(id, 'ana', at);
      key.run(`mbid:${id}`, id);
    }
    db.prepare(`UPDATE requests SET status = 'inLibrary' WHERE id = 'r2'`).run();
    const before = db.prepare(everything).all();
    runMigrations(db);
    return { db, before };
  }

  it('[M3.albums] keeps every request as it was, who is on it, and its keys', () => {
    const { db, before } = withRequestsBefore();
    const rows = (sql: string) => db.prepare(sql).all();
    expect(rows(everything)).toEqual(before);
    expect(rows('SELECT request_id, user_id FROM request_people ORDER BY request_id')).toEqual([
      { request_id: 'r1', user_id: 'ana' },
      { request_id: 'r2', user_id: 'ana' },
      { request_id: 'r3', user_id: 'ana' },
    ]);
    expect(rows('SELECT request_id, key FROM request_keys ORDER BY request_id')).toEqual([
      { request_id: 'r1', key: 'mbid:r1' },
      { request_id: 'r3', key: 'mbid:r3' },
    ]);
    expect(rows('SELECT request_id, key FROM arrived_keys')).toEqual([
      { request_id: 'r2', key: 'mbid:r2' },
    ]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });

  it('[M3.albums] takes wrongRelease, and still refuses a reason nobody knows', () => {
    const { db } = withRequestsBefore();
    const fail = db.prepare(
      `UPDATE requests SET status = 'failed', failed_step = 'downloading', reason = ?, progress = NULL
       WHERE id = 'r1'`,
    );
    expect(fail.run('wrongRelease').changes).toBe(1);
    expect(() => fail.run('tracker down')).toThrow();
    db.close();
  });

  it('[M3.albums] keeps the working index and what the table’s triggers and references do', () => {
    const { db } = withRequestsBefore();
    const indexes = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'requests'`)
      .all();
    expect(indexes).toContainEqual({ name: 'idx_requests_working' });
    db.prepare(
      `UPDATE requests SET status = 'inLibrary', progress = NULL, result_source = 'jellyfin',
         result_id = 'k' WHERE id = 'r1'`,
    ).run();
    expect(db.prepare(`SELECT key FROM arrived_keys WHERE request_id = 'r1'`).all()).toEqual([
      { key: 'mbid:r1' },
    ]);
    db.prepare(`DELETE FROM request_people WHERE request_id = 'r2'`).run();
    expect(db.prepare(`SELECT id FROM requests WHERE id = 'r2'`).get()).toBeUndefined();
    expect(db.prepare(`SELECT 1 FROM arrived_keys WHERE request_id = 'r2'`).get()).toBeUndefined();
    db.close();
  });

  describe('[M3.podcasts] the migrations that let a podcast request fail privateAddress, noPodcastLibrary or feedUnreachable', () => {
    it('[M3.podcasts] keeps every request made before them, who is on it, and its keys', () => {
      const { db, before } = withRequestsBefore(37);
      expect(db.prepare(everything).all()).toEqual(before);
      expect(db.prepare('SELECT request_id FROM request_people ORDER BY request_id').all()).toEqual(
        [{ request_id: 'r1' }, { request_id: 'r2' }, { request_id: 'r3' }],
      );
      expect(db.prepare('SELECT request_id FROM request_keys ORDER BY request_id').all()).toEqual([
        { request_id: 'r1' },
        { request_id: 'r3' },
      ]);
      expect(db.pragma('foreign_key_check')).toEqual([]);
      db.close();
    });

    it('[M3.podcasts] lets an upgraded request fail with each podcast reason, and still refuses one nobody knows', () => {
      const { db } = withRequestsBefore(37);
      const fail = db.prepare(
        `UPDATE requests SET status = 'failed', failed_step = 'searching', reason = ?, progress = NULL
         WHERE id = 'r1'`,
      );
      for (const reason of ['privateAddress', 'noPodcastLibrary', 'feedUnreachable']) {
        expect(fail.run(reason).changes, reason).toBe(1);
      }
      expect(() => fail.run('feed down')).toThrow();
      db.close();
    });
  });
});

describe('the episode order migration', () => {
  it('has every indexed show read again on the next run, and nothing else', () => {
    const db = new Database(':memory:');
    runMigrations(
      db,
      migrations.filter((m) => m.id < 6),
    );
    const add = db.prepare(
      `INSERT INTO index_items (source, upstream_id, kind, title, creators, series, genres,
         content_hash, version, created_at, updated_at)
       VALUES ('abs', ?, ?, 't', '[]', '[]', '[]', 'h', 1, 1, 1)`,
    );
    const sync = db.prepare(
      `INSERT INTO index_sync (source, upstream_id, upstream_version, checked_at)
       VALUES ('abs', ?, '1', 1)`,
    );
    for (const [id, kind] of [
      ['show-1', 'show'],
      ['book-1', 'book'],
    ]) {
      add.run(id, kind);
      sync.run(id);
    }

    runMigrations(
      db,
      migrations.filter((m) => m.id <= 6),
    );

    expect(db.prepare('SELECT upstream_id FROM index_sync').all()).toEqual([
      { upstream_id: 'book-1' },
    ]);
    expect(db.prepare('SELECT episode_order FROM index_items').all()).toEqual([
      { episode_order: null },
      { episode_order: null },
    ]);
    db.close();
  });
});

describe('the Jellyfin library migration', () => {
  it('has every indexed Jellyfin album read again on the next run, so its tracks gain their library, and nothing else', () => {
    const db = new Database(':memory:');
    runMigrations(
      db,
      migrations.filter((m) => m.id < 8),
    );
    const add = db.prepare(
      `INSERT INTO index_items (source, upstream_id, kind, title, creators, series, genres,
         content_hash, version, created_at, updated_at)
       VALUES (?, ?, ?, 't', '[]', '[]', '[]', 'h', 1, 1, 1)`,
    );
    const sync = db.prepare(
      `INSERT INTO index_sync (source, upstream_id, upstream_version, checked_at)
       VALUES (?, ?, '1', 1)`,
    );
    for (const [source, id, kind] of [
      ['jellyfin', 'album-1', 'album'],
      ['abs', 'book-1', 'book'],
    ]) {
      add.run(source, id, kind);
      sync.run(source, id);
    }

    runMigrations(
      db,
      migrations.filter((m) => m.id <= 8),
    );

    expect(db.prepare('SELECT source, upstream_id FROM index_sync').all()).toEqual([
      { source: 'abs', upstream_id: 'book-1' },
    ]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM index_items').get()).toEqual({ n: 2 });
    db.close();
  });
});

describe('the art migration', () => {
  it('has every indexed item read again on the next run, so it learns whether it has art, and keeps every row', () => {
    const db = new Database(':memory:');
    runMigrations(
      db,
      migrations.filter((m) => m.id < 9),
    );
    const add = db.prepare(
      `INSERT INTO index_items (source, upstream_id, kind, title, creators, series, genres,
         content_hash, version, created_at, updated_at)
       VALUES (?, ?, ?, 't', '[]', '[]', '[]', 'h', 1, 1, 1)`,
    );
    const sync = db.prepare(
      `INSERT INTO index_sync (source, upstream_id, upstream_version, checked_at)
       VALUES (?, ?, '1', 1)`,
    );
    for (const [source, id, kind] of [
      ['jellyfin', 'album-1', 'album'],
      ['abs', 'book-1', 'book'],
    ]) {
      add.run(source, id, kind);
      sync.run(source, id);
    }

    runMigrations(db);

    expect(db.prepare('SELECT COUNT(*) AS n FROM index_sync').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT upstream_id, has_art FROM index_items').all()).toEqual([
      { upstream_id: 'album-1', has_art: 0 },
      { upstream_id: 'book-1', has_art: 0 },
    ]);
    db.close();
  });
});

describe('the lyrics migrations', () => {
  it('has every indexed item read again to learn whether it has lyrics, adds the cache, and applies once', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 11),
    );
    db.prepare(
      `INSERT INTO index_items (source, upstream_id, kind, title, creators, series, genres,
         content_hash, version, created_at, updated_at)
       VALUES ('jellyfin', 'track-1', 'track', 't', '[]', '[]', '[]', 'h', 1, 1, 1)`,
    ).run();
    db.prepare(
      `INSERT INTO index_sync (source, upstream_id, upstream_version, checked_at)
       VALUES ('jellyfin', 'track-1', '1', 1)`,
    ).run();

    runMigrations(db);

    expect(appliedIds(db)).toEqual(expect.arrayContaining([12, 13]));
    expect(db.prepare('SELECT COUNT(*) AS n FROM index_sync').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT upstream_id, has_lyrics FROM index_items').all()).toEqual([
      { upstream_id: 'track-1', has_lyrics: 0 },
    ]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM lyrics').get()).toEqual({ n: 0 });
    db.prepare(
      `INSERT INTO lyrics (source, upstream_id, status, origin, lines, item_version, resolved_at)
       VALUES ('jellyfin', 'track-1', 'none', NULL, '[]', 1, 1)`,
    ).run();
    const applied = appliedIds(db);
    runMigrations(db);
    expect(appliedIds(db)).toEqual(applied);
    expect(db.prepare('SELECT COUNT(*) AS n FROM lyrics').get()).toEqual({ n: 1 });
    db.close();
  });
});

describe('the search index migration', () => {
  it('creates the search tables on a SQLite with FTS5, and reopening applies nothing', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');

    runMigrations(db);

    expect(() => db.exec('CREATE VIRTUAL TABLE probe USING fts5(text)')).not.toThrow();
    expect(db.prepare('SELECT COUNT(*) AS n FROM search_items').get()).toEqual({ n: 0 });
    const applied = appliedIds(db);
    runMigrations(db);
    expect(appliedIds(db)).toEqual(applied);
    db.close();
  });

  it('refuses a SQLite built without FTS5, before creating anything', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id < 10),
    );
    const noFts5 = new Proxy(db, {
      get(target, key) {
        const value = Reflect.get(target, key, target) as unknown;
        if (key !== 'prepare') return typeof value === 'function' ? value.bind(target) : value;
        return (sql: string) =>
          sql.includes('pragma_module_list') ? { get: () => undefined } : target.prepare(sql);
      },
    });

    expect(() => migrations.find((m) => m.id === 10)!.up(noFts5)).toThrow(
      'search needs SQLite built with FTS5',
    );
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'search%'").all()).toEqual(
      [],
    );
    db.close();
  });
});

describe('the lists migration', () => {
  it('adds lists, played marks and saved queues on top of 13, keeping every session and play', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 13),
    );
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('user-1', 'kara', 'member', 1, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at)
        VALUES ('device-1', 'user-1', 'web', 'Laptop', 1, 1);
      INSERT INTO listening_sessions (device_id, user_id, active, rev, updated_at)
        VALUES ('device-1', 'user-1', 'spoken', 3, 1);
      INSERT INTO play_history (device_id, seq, queue, source, upstream_id, played_at)
        VALUES ('device-1', 0, 'spoken', 'abs', 'episode-1', 1);
    `);

    runMigrations(
      db,
      migrations.filter((m) => m.id <= 14),
    );

    expect(appliedIds(db).at(-1)).toBe(14);
    expect(db.prepare('SELECT rev, spoken_digest FROM listening_sessions').all()).toEqual([
      { rev: 3, spoken_digest: null },
    ]);
    expect(db.prepare('SELECT upstream_id, list_id FROM play_history').all()).toEqual([
      { upstream_id: 'episode-1', list_id: null },
    ]);
    for (const table of ['lists', 'list_items', 'played_marks', 'saved_queues']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
    const applied = appliedIds(db);
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 14),
    );
    expect(appliedIds(db)).toEqual(applied);
    db.close();
  });

  it('allows one The Digest per person, and an order only on a digest', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('user-1', 'kara', 'member', 1, 1);
    `);
    const add = db.prepare(
      `INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
       VALUES (?, 'user-1', ?, 'n', ?, ?, 1, 1)`,
    );

    add.run('digest-1', 'digest', 1, 'oldest');
    add.run('digest-2', 'digest', 0, 'newest');
    add.run('list-1', 'listening', 0, null);

    expect(() => add.run('digest-3', 'digest', 1, 'oldest')).toThrow(/UNIQUE/);
    expect(() => add.run('playlist-1', 'playlist', 0, 'oldest')).toThrow(/CHECK/);
    expect(() => add.run('digest-4', 'digest', 0, null)).toThrow(/CHECK/);
    expect(() => add.run('list-2', 'listening', 1, null)).toThrow(/CHECK/);
    db.close();
  });
});

describe('the settings migration', () => {
  it("keeps each person's queue style from the session they changed last, then drops it from sessions", () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 14),
    );
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at) VALUES
        ('user-1', 'kara', 'member', 1, 1),
        ('user-2', 'otto', 'member', 1, 1),
        ('user-3', 'ilse', 'member', 1, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at) VALUES
        ('device-1', 'user-1', 'web', 'Laptop', 1, 1),
        ('device-2', 'user-1', 'android', 'Phone', 1, 1),
        ('device-3', 'user-2', 'web', 'Laptop', 1, 1);
      INSERT INTO listening_sessions (device_id, user_id, active, queue_style, rev, updated_at) VALUES
        ('device-1', 'user-1', 'music', 'youtube', 1, 10),
        ('device-2', 'user-1', 'music', 'spotify', 4, 20),
        ('device-3', 'user-2', 'spoken', 'youtube', 2, 30);
    `);

    runMigrations(db);

    expect(
      db
        .prepare(
          `SELECT user_id, theme, queue_style, autoplay_music, autoplay_spoken, first_run_done,
             updated_at FROM user_settings ORDER BY user_id`,
        )
        .all(),
    ).toEqual([
      {
        user_id: 'user-1',
        theme: 'system',
        queue_style: 'spotify',
        autoplay_music: 1,
        autoplay_spoken: 1,
        first_run_done: 0,
        updated_at: 20,
      },
      {
        user_id: 'user-2',
        theme: 'system',
        queue_style: 'youtube',
        autoplay_music: 1,
        autoplay_spoken: 1,
        first_run_done: 0,
        updated_at: 30,
      },
    ]);
    const columns = (
      db.prepare('PRAGMA table_info(listening_sessions)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(columns).not.toContain('queue_style');
    expect(
      db.prepare('SELECT device_id, rev FROM listening_sessions ORDER BY device_id').all(),
    ).toEqual([
      { device_id: 'device-1', rev: 1 },
      { device_id: 'device-2', rev: 4 },
      { device_id: 'device-3', rev: 2 },
    ]);
    db.close();
  });

  it('keeps the queue style of the lowest device id when two sessions changed at the same time', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 14),
    );
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at) VALUES
        ('user-1', 'kara', 'member', 1, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at) VALUES
        ('device-b', 'user-1', 'android', 'Phone', 1, 1),
        ('device-a', 'user-1', 'web', 'Laptop', 1, 1);
      INSERT INTO listening_sessions (device_id, user_id, active, queue_style, rev, updated_at) VALUES
        ('device-b', 'user-1', 'music', 'spotify', 3, 20),
        ('device-a', 'user-1', 'music', 'youtube', 1, 20);
    `);

    runMigrations(db);

    expect(db.prepare('SELECT user_id, queue_style, updated_at FROM user_settings').all()).toEqual([
      { user_id: 'user-1', queue_style: 'youtube', updated_at: 20 },
    ]);
    db.close();
  });
});

describe('[M3.ytmusic/e] the migration that lets a streamed song sit in a queue', () => {
  const TABLES = [
    'listening_sessions',
    'queue_items',
    'playing_from',
    'play_history',
    'autoplay_picks',
    'radio_tracks',
  ];
  const STREAM_MIGRATION = 24;

  function withOneOfEach() {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id < STREAM_MIGRATION),
    );
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('ana', 'ana', 'member', 1, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at)
        VALUES ('d', 'ana', 'web', 'd', 1, 1);
      INSERT INTO listening_sessions
        (device_id, user_id, active, rev, updated_at, radio_seed_source, radio_seed_id)
        VALUES ('d', 'ana', 'music', 3, 1, 'jellyfin', 'seed');
      INSERT INTO queue_items (device_id, queue, segment, ord, item_id, source, upstream_id)
        VALUES ('d', 'music', 'current', 0, 'i', 'jellyfin', 'a');
      INSERT INTO playing_from (device_id, queue, kind, source, upstream_id)
        VALUES ('d', 'music', 'album', 'jellyfin', 'a');
      INSERT INTO play_history (device_id, seq, queue, source, upstream_id, played_at)
        VALUES ('d', 1, 'music', 'jellyfin', 'a', 1);
      INSERT INTO autoplay_picks (device_id, queue, after_source, after_upstream_id)
        VALUES ('d', 'music', 'jellyfin', 'a');
      INSERT INTO radio_tracks (device_id, ord, source, upstream_id)
        VALUES ('d', 0, 'jellyfin', 'a');
      INSERT INTO saved_queues (device_id, owner, queue, saved_at) VALUES ('d', '', '{}', 1);
    `);
    runMigrations(
      db,
      migrations.filter((m) => m.id <= STREAM_MIGRATION),
    );
    return db;
  }
  const count = (db: Database.Database, table: string) =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  it.each(TABLES)('[M3.ytmusic/e] %s takes a ytmusic ref', (table) => {
    const db = withOneOfEach();
    const { sql } = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) as { sql: string };
    expect(sql).not.toMatch(/IN \('abs', 'jellyfin'\)/);
    db.close();
  });

  it('[M3.ytmusic/e] a streamed song is written to each of them, and something else still is not', () => {
    const db = withOneOfEach();
    const song = (source: string) =>
      db
        .prepare(
          `INSERT INTO queue_items (device_id, queue, segment, ord, item_id, source, upstream_id)
           VALUES ('d', 'music', 'user', ?, ?, ?, 'lYBUbBu4W08')`,
        )
        .run(Math.floor(Math.random() * 1e6), source + Math.random(), source);
    expect(() => song('ytmusic')).not.toThrow();
    expect(() => song('spotify')).toThrow(/CHECK/);
    db.exec(`
      UPDATE listening_sessions SET radio_seed_source = 'ytmusic';
      UPDATE playing_from SET source = 'ytmusic';
      UPDATE play_history SET source = 'ytmusic';
      UPDATE autoplay_picks SET after_source = 'ytmusic', source = 'ytmusic', upstream_id = 'x';
      UPDATE radio_tracks SET source = 'ytmusic';
    `);
    db.close();
  });

  it('[M3.ytmusic/e] every row survives it, and a device going still takes them all', () => {
    const db = withOneOfEach();
    for (const table of [...TABLES, 'saved_queues']) expect(count(db, table)).toBe(1);
    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE name = 'idx_listening_sessions_user_id'")
      .all();
    expect(indexes).toHaveLength(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.prepare("DELETE FROM devices WHERE id = 'd'").run();
    for (const table of [...TABLES, 'saved_queues']) expect(count(db, table)).toBe(0);
    db.close();
  });
});

describe('[M3.spotify] the Spotify tracks migration', () => {
  it('adds the empty track cache on top of everything before it, and applies once', () => {
    const db = new Database(':memory:');
    runMigrations(
      db,
      migrations.filter((m) => m.name !== 'spotify_tracks'),
    );
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'spotify_tracks'").get()).toBe(
      undefined,
    );
    runMigrations(db);
    const columns = (
      db.prepare('PRAGMA table_info(spotify_tracks)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(columns).toEqual(['id', 'title', 'artists', 'album', 'duration_ms', 'isrc', 'at']);
    runMigrations(db);
    const applied = db
      .prepare("SELECT COUNT(*) AS n FROM _migrations WHERE name = 'spotify_tracks'")
      .get();
    expect(applied).toEqual({ n: 1 });
  });
});

describe('[M3.spotify] the Spotify matches migration', () => {
  it('adds the empty match cache on top of everything before it, and applies once', () => {
    const db = new Database(':memory:');
    runMigrations(
      db,
      migrations.filter((m) => m.name !== 'spotify_matches'),
    );
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'spotify_matches'").get()).toBe(
      undefined,
    );
    runMigrations(db);
    const columns = (
      db.prepare('PRAGMA table_info(spotify_matches)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(columns).toEqual(['spotify_track_id', 'youtube_id', 'reason', 'near', 'at']);
    runMigrations(db);
    const applied = db
      .prepare("SELECT COUNT(*) AS n FROM _migrations WHERE name = 'spotify_matches'")
      .get();
    expect(applied).toEqual({ n: 1 });
  });
});

describe('the migrations that let a list be of one more kind', () => {
  it('keep every list, all that refers to one and the digest a session plays, for songs and for a mix', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id < migrations.find((l) => l.name === 'music_lists')!.id),
    );
    const mixes = migrations.findIndex((m) => m.name === 'mixes');
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('user-1', 'kara', 'member', 1, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at)
        VALUES ('device-1', 'user-1', 'web', 'Laptop', 1, 1);
      INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
        VALUES ('digest-1', 'user-1', 'digest', 'The Digest', 1, 'oldest', 1, 1),
               ('list-1', 'user-1', 'playlist', 'Commute', 0, NULL, 2, 3);
      INSERT INTO list_items (list_id, ord, source, upstream_id)
        VALUES ('list-1', 0, 'abs', 'episode-2'), ('list-1', 1, 'abs', 'episode-1');
      INSERT INTO listening_sessions (device_id, user_id, active, rev, updated_at, spoken_digest)
        VALUES ('device-1', 'user-1', 'spoken', 3, 1, 'digest-1');
    `);
    const before = (sql: string) => db.prepare(sql).all();
    const lists = before('SELECT * FROM lists ORDER BY id');
    const items = before('SELECT * FROM list_items ORDER BY list_id, ord');

    runMigrations(db, migrations.slice(0, mixes));

    expect(db.prepare('SELECT * FROM lists ORDER BY id').all()).toEqual(lists);
    expect(db.prepare('SELECT * FROM list_items ORDER BY list_id, ord').all()).toEqual(items);
    expect(db.prepare('SELECT rev, spoken_digest FROM listening_sessions').all()).toEqual([
      { rev: 3, spoken_digest: 'digest-1' },
    ]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.exec(`
      INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
        VALUES ('music-1', 'user-1', 'music', 'All Out 80s', 0, NULL, 4, 4);
      INSERT INTO list_items (list_id, ord, source, upstream_id)
        VALUES ('music-1', 0, 'ytmusic', 'aaaaaaaaaaa');
      INSERT INTO list_imports (list_id, user_id, source, playlist_id, state, done, total,
          unmatched, imported_at)
        VALUES ('music-1', 'user-1', 'spotify', '37i9dQZF1DX4UtSsGT1Sbe', 'reading', 0, 150, '[]', 4);
    `);
    expect(() =>
      db.exec(`INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at,
        updated_at) VALUES ('music-2', 'user-1', 'music', 'n', 0, 'oldest', 4, 4)`),
    ).toThrow(/CHECK/);
    // One import of a playlist per person; deleting the list drops its import.
    expect(() =>
      db.exec(`INSERT INTO list_imports (list_id, user_id, source, playlist_id, state, done,
          total, unmatched, imported_at)
        VALUES ('list-1', 'user-1', 'spotify', '37i9dQZF1DX4UtSsGT1Sbe', 'done', 0, 0, '[]', 4)`),
    ).toThrow(/UNIQUE/);

    db.exec(`
      INSERT INTO saved_shuffles (user_id, kind, source, upstream_id, list_id, shuffled, changed_at)
        VALUES ('user-1', 'list', NULL, NULL, 'music-1', 1, 5),
               ('user-1', 'album', 'jellyfin', 'album-1', NULL, 0, 6);
      INSERT INTO queue_going (device_id, queue, kind, source, upstream_id)
        VALUES ('device-1', 'spoken', 'show', 'abs', 'show-1');
      INSERT INTO runs (id, user_id, kind, title_id, episode_id, began_on, direction, started_at,
          heard_at)
        VALUES ('own', 'user-1', 'show', 'show-1', 'episode-1', 'episode-1', 'newer', 1, 1);
    `);
    const kept = () =>
      [
        'SELECT * FROM lists ORDER BY rowid',
        'SELECT * FROM list_items ORDER BY list_id, ord',
        'SELECT * FROM list_imports',
        'SELECT * FROM saved_shuffles ORDER BY rowid',
        'SELECT * FROM listening_sessions',
        'SELECT device_id, queue, kind, source, upstream_id FROM queue_going',
        'SELECT id, title_id, episode_id FROM runs',
      ].map(before);
    const all = kept();
    expect(all.map((rows) => rows.length)).toEqual([3, 3, 1, 2, 1, 1, 1]);

    runMigrations(db);

    expect(kept()).toEqual(all);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    const list = db.prepare(
      `INSERT INTO lists (id, user_id, kind, name, play_order, created_at, updated_at)
       VALUES (?, 'user-1', ?, 'n', ?, 5, 5)`,
    );
    list.run('mix-1', 'mix', null);
    expect(() => list.run('mix-2', 'mix', 'oldest')).toThrow(/CHECK/);
    expect(() => list.run('mix-2', 'radio', null)).toThrow(/CHECK/);
    const goes = db.prepare(
      "UPDATE queue_going SET kind = ?, source = ?, upstream_id = ?, list_id = ? WHERE queue = 'spoken'",
    );
    expect(goes.run('list', null, null, 'mix-1').changes).toBe(1);
    expect(() => goes.run('list', 'abs', 'show-1', null)).toThrow(/CHECK/);
    expect(() => goes.run('show', null, null, 'mix-1')).toThrow(/CHECK/);

    // What is a list's own goes with it, and nothing else.
    db.exec(`
      INSERT INTO mix_turns (list_id, title_id, turned) VALUES ('mix-1', 'show-1', 1);
      INSERT INTO runs (id, user_id, kind, title_id, episode_id, began_on, direction, started_at,
          heard_at, list_id)
        VALUES ('its', 'user-1', 'show', 'show-1', 'episode-1', 'episode-1', 'newer', 1, 1, 'mix-1');
      DELETE FROM lists WHERE id IN ('music-1', 'mix-1');
    `);
    const left = ['list_imports', 'saved_shuffles', 'mix_turns', 'runs', 'lists'].map(
      (table) => before(`SELECT * FROM ${table}`).length,
    );
    expect(left).toEqual([0, 1, 0, 1, 2]);
    db.close();
  });
});

describe('the session commands migration', () => {
  it('carries every session over: its queues and history whole, each pick with an id, unshuffled and not repeating', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const at = migrations.findIndex((m) => m.name === 'session_commands');
    runMigrations(db, migrations.slice(0, at));
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('user-1', 'kara', 'member', 1, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at)
        VALUES ('phone', 'user-1', 'web', 'Phone', 1, 1), ('laptop', 'user-1', 'web', 'Laptop', 1, 1);
      INSERT INTO listening_sessions (device_id, user_id, active, rev, updated_at)
        VALUES ('phone', 'user-1', 'music', 3, 1), ('laptop', 'user-1', 'music', 0, 1);
      INSERT INTO queue_items (device_id, queue, segment, ord, item_id, source, upstream_id, walk)
        VALUES ('phone', 'music', 'current', 0, 'a', 'jellyfin', 'song-3', NULL),
               ('phone', 'music', 'user', 0, 'b', 'jellyfin', 'song-4', 0);
      INSERT INTO play_history (device_id, seq, queue, source, upstream_id, played_at, after)
        VALUES ('phone', 6, 'music', 'jellyfin', 'song-1', 10, NULL),
               ('phone', 7, 'music', 'ytmusic', 'song-2', 20, 6);
      INSERT INTO autoplay_picks (device_id, queue, after_source, after_upstream_id, after_chapter,
          source, upstream_id, chapter)
        VALUES ('phone', 'music', 'jellyfin', 'song-3', NULL, 'ytmusic', 'song-5', NULL),
               ('phone', 'spoken', 'abs', 'book-1', 9, NULL, NULL, NULL);
      INSERT INTO saved_queues (device_id, owner, queue, autoplay, saved_at)
        VALUES ('phone', '', '{"current":null,"position":null,"user":[],"context":null}',
                '{"after":{"ref":{"source":"abs","id":"book-1"},"chapter":2},"next":{"ref":{"source":"abs","id":"book-1"},"chapter":3}}', 5),
               ('phone', 'digest', '{"current":null,"position":null,"user":[],"context":null}',
                '{"after":{"ref":{"source":"abs","id":"episode-1"}},"next":null}', 6);
    `);

    runMigrations(db);

    const phone = openSession(db, 'user-1', 'phone')!;
    const id = expect.stringMatching(/^[0-9a-f-]{36}$/) as string;
    const book = { source: 'abs', id: 'book-1' };
    expect(phone).toMatchObject({ rev: 3, shuffle: false, repeat: 'off', musicFrom: 8 });
    expect(phone.queues.music).toEqual({
      current: { itemId: 'a', ref: { source: 'jellyfin', id: 'song-3' } },
      position: null,
      user: [{ itemId: 'b', ref: { source: 'jellyfin', id: 'song-4' }, walk: 0 }],
      context: null,
      line: [],
      going: null,
      groups: [],
    });
    expect(phone.history).toEqual([
      { seq: 6, queue: 'music', ref: { source: 'jellyfin', id: 'song-1' }, playedAt: 10 },
      { seq: 7, queue: 'music', ref: { source: 'ytmusic', id: 'song-2' }, playedAt: 20, after: 6 },
    ]);
    expect(phone.autoplay).toEqual({
      music: {
        after: { ref: { source: 'jellyfin', id: 'song-3' } },
        picks: [{ itemId: id, ref: { source: 'ytmusic', id: 'song-5' } }],
      },
      spoken: { after: { ref: book, chapter: 9 }, picks: [] },
    });
    expect(phone.saved.map((q) => q.autoplay)).toEqual([
      { after: { ref: book, chapter: 2 }, picks: [{ itemId: id, ref: book, chapter: 3 }] },
      { after: { ref: { source: 'abs', id: 'episode-1' } }, picks: [] },
    ]);
    expect(openSession(db, 'user-1', 'laptop')!.musicFrom).toBe(0);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
  });
});

describe('the index files migration', () => {
  it('keeps every indexed item, with no files yet, and has each read again', () => {
    const db = new Database(':memory:');
    const at = migrations.findIndex((m) => m.name === 'index_files');
    runMigrations(db, migrations.slice(0, at));
    db.exec(`
      INSERT INTO index_items (source, upstream_id, kind, title, creators, series, genres, version,
          content_hash, created_at, updated_at)
        VALUES ('abs', 'book-1', 'book', 'A book', '[]', '[]', '[]', 1, 'hash', 1, 1);
      INSERT INTO index_sync (source, upstream_id, upstream_version, checked_at)
        VALUES ('abs', 'book-1', '1', 1);
    `);

    runMigrations(db);

    expect(db.prepare('SELECT upstream_id, files FROM index_items').all()).toEqual([
      { upstream_id: 'book-1', files: '[]' },
    ]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM index_sync').get()).toEqual({ n: 0 });
    db.close();
  });
});

describe('[M3.spotifyfile] the file imports migration', () => {
  it('keeps every import made before it, each from a link', () => {
    const db = new Database(':memory:');
    runMigrations(
      db,
      migrations.filter((m) => m.name !== 'file_imports'),
    );
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('user-1', 'kara', 'member', 1, 1);
      INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
        VALUES ('music-1', 'user-1', 'music', 'All Out 80s', 0, NULL, 4, 4);
      INSERT INTO list_imports (list_id, user_id, source, playlist_id, state, done, total,
          unmatched, imported_at)
        VALUES ('music-1', 'user-1', 'spotify', '37i9dQZF1DX4UtSsGT1Sbe', 'done', 150, 150, '[]', 4);
    `);
    const before = db.prepare('SELECT * FROM list_imports').get() as object;
    runMigrations(db);
    expect(db.prepare('SELECT * FROM list_imports').get()).toEqual({ ...before, entries: null });
    db.close();
  });
});

describe('the queue layers migration', () => {
  const at = migrations.findIndex((m) => m.name === 'queue_layers');
  const layers = migrations[at]!;
  const rows = (db: Database.Database, sql: string) => db.prepare(sql).all();
  const QUEUED = `SELECT device_id, queue, segment, ord, item_id, source, upstream_id, chapter,
    position_ms, position_at, walk, replay_of, after, list_id, again, heard, heard_told_at,
    heard_play, place FROM queue_items ORDER BY device_id, queue, segment, ord`;
  /** What the migration carries over, and what it leaves alone, each as it reads before and after. */
  const KEPT = {
    queued: QUEUED,
    sessions: 'SELECT * FROM listening_sessions ORDER BY device_id',
    history: `SELECT device_id, seq, queue, source, upstream_id, chapter, played_at, after, list_id,
      skipped FROM play_history ORDER BY device_id, seq`,
    picks: 'SELECT * FROM autoplay_picks ORDER BY device_id, queue, ord',
    saved: 'SELECT * FROM saved_queues ORDER BY device_id, owner',
    settings: `SELECT user_id, theme, queue_style, autoplay_music, autoplay_spoken, first_run_done,
      show_everyone, updated_at FROM user_settings ORDER BY user_id`,
    played: 'SELECT user_id, source, item_id FROM played_items ORDER BY user_id, item_id',
    sorts: 'SELECT * FROM episode_sorts ORDER BY user_id, show_id',
  };
  const keptIn = (db: Database.Database) =>
    Object.fromEntries(Object.entries(KEPT).map(([name, sql]) => [name, rows(db, sql)]));

  const [own, digest] = ['own', 'digest'].map((name) =>
    JSON.stringify({
      current: {
        itemId: '00000000-0000-4000-8000-000000000001',
        ref: { source: 'abs', id: name },
        chapter: 2,
      },
      position: { ms: 61_000, takenAt: 9 },
      user: [
        {
          itemId: '00000000-0000-4000-8000-000000000002',
          ref: { source: 'abs', id: name },
          chapter: 3,
          position: { ms: 5, takenAt: 8 },
        },
      ],
      context: { from: { kind: 'book', ref: { source: 'abs', id: name } }, items: [] },
    }),
  );

  /**
   * Version 54 as people leave it. kara's phone, in Spotify style: music on an album, shuffled and all
   * repeating, a walk of Back's at the front of it, and a book half heard. Her laptop, playing a digest
   * with her own queue and another digest's put aside. otto's phone, in the first style, and a tablet
   * that never played.
   */
  function version54() {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 54),
    );
    db.exec(`
      INSERT INTO users (id, username, role, created_at, updated_at)
        VALUES ('kara', 'kara', 'member', 1, 1), ('otto', 'otto', 'member', 1, 1);
      INSERT INTO user_settings (user_id, theme, queue_style, autoplay_music, autoplay_spoken,
          first_run_done, updated_at, show_everyone)
        VALUES ('kara', 'dark', 'spotify', 1, 0, 1, 7, 0), ('otto', 'light', 'youtube', 0, 1, 0, 8, 1);
      INSERT INTO devices (id, user_id, kind, name, created_at, last_seen_at)
        VALUES ('phone', 'kara', 'android', 'Phone', 1, 1), ('laptop', 'kara', 'web', 'Laptop', 1, 1),
               ('ottos', 'otto', 'android', 'Phone', 1, 1), ('tablet', 'otto', 'web', 'Tablet', 1, 1);
      INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
        VALUES ('science', 'kara', 'digest', 'Science', 0, 'newest', 1, 1),
               ('news', 'kara', 'digest', 'News', 0, 'oldest', 1, 1);
      INSERT INTO listening_sessions (device_id, user_id, active, switch_after_current, rev,
          updated_at, spoken_digest, shuffle, repeat, music_from, autoplay_at)
        VALUES ('phone', 'kara', 'music', 'spoken', 12, 5, NULL, 1, 'queue', 3, 4),
               ('laptop', 'kara', 'spoken', NULL, 3, 6, 'science', 0, 'off', 0, NULL),
               ('ottos', 'otto', 'music', NULL, 4, 7, NULL, 0, 'one', 0, NULL),
               ('tablet', 'otto', 'music', NULL, 0, 8, NULL, 0, 'off', 0, NULL);
      INSERT INTO queue_items (device_id, queue, segment, ord, item_id, source, upstream_id, chapter,
          position_ms, position_at, walk, replay_of, after, list_id, again, heard, heard_told_at,
          heard_play, place)
        VALUES
          ('phone', 'music', 'current', 0, 'm0', 'jellyfin', 'a1', NULL, 9000, 5, NULL, 0, NULL, NULL,
            NULL, 9.5, 5, 'play-1', NULL),
          ('phone', 'music', 'user', 0, 'm1', 'jellyfin', 'a2', NULL, NULL, NULL, -1, 1, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL),
          ('phone', 'music', 'user', 1, 'm2', 'jellyfin', 'a3', NULL, 4000, 4, 0, NULL, NULL, NULL,
            NULL, 4, 4, NULL, NULL),
          ('phone', 'music', 'user', 2, 'm3', 'ytmusic', 'added', NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL, 0),
          ('phone', 'music', 'context', 0, 'm4', 'jellyfin', 'a5', NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL, 1),
          ('phone', 'music', 'context', 1, 'm5', 'jellyfin', 'a4', NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL, 0),
          ('phone', 'music', 'context', 2, 'm6', 'jellyfin', 'a1', NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, 2, NULL, NULL, NULL, NULL),
          ('phone', 'spoken', 'current', 0, 's0', 'abs', 'book', 2, 61000, 3, NULL, NULL, 1, NULL,
            NULL, 30, 3, 'play-0', NULL),
          ('phone', 'spoken', 'user', 0, 's1', 'abs', 'book', 3, 125000, 2, NULL, NULL, NULL, NULL,
            NULL, 12.5, 2, NULL, NULL),
          ('phone', 'spoken', 'user', 1, 's2', 'abs', 'book', 4, NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL),
          ('laptop', 'spoken', 'current', 0, 'd0', 'abs', 'e1', NULL, 7000, 6, NULL, NULL, NULL,
            'science', NULL, NULL, NULL, NULL, NULL),
          ('laptop', 'spoken', 'user', 0, 'd1', 'abs', 'e2', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL),
          ('laptop', 'spoken', 'user', 1, 'd2', 'abs', 'e3', NULL, NULL, NULL, NULL, NULL, NULL,
            'science', NULL, NULL, NULL, NULL, NULL),
          ('ottos', 'music', 'current', 0, 'o0', 'jellyfin', 'a1', NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL, NULL),
          ('ottos', 'music', 'user', 0, 'o1', 'jellyfin', 'a2', NULL, NULL, NULL, NULL, NULL, NULL,
            NULL, NULL, NULL, NULL, NULL, NULL);
      INSERT INTO playing_from (device_id, queue, kind, source, upstream_id)
        VALUES ('phone', 'music', 'album', 'jellyfin', 'a'), ('phone', 'spoken', 'book', 'abs', 'book'),
               ('ottos', 'music', 'playlist', 'jellyfin', 'p');
      INSERT INTO play_history (device_id, seq, queue, source, upstream_id, chapter, played_at, after,
          list_id, skipped)
        VALUES ('phone', 0, 'music', 'jellyfin', 'a1', NULL, 1, NULL, NULL, 0),
               ('phone', 1, 'music', 'jellyfin', 'a2', NULL, 2, 0, NULL, 0),
               ('phone', 2, 'music', 'jellyfin', 'a6', NULL, 2, NULL, NULL, 1),
               ('laptop', 0, 'spoken', 'abs', 'e0', NULL, 3, NULL, 'science', 0);
      INSERT INTO autoplay_picks (device_id, queue, ord, after_source, after_upstream_id,
          after_chapter, item_id, source, upstream_id, chapter)
        VALUES ('phone', 'spoken', 0, 'abs', 'book', 4,
                '00000000-0000-4000-8000-000000000009', 'abs', 'book', 5);
      INSERT INTO played_items (user_id, source, item_id)
        VALUES ('kara', 'abs', 'e0'), ('otto', 'abs', 'e1');
      INSERT INTO episode_sorts (user_id, show_id, sort) VALUES ('kara', 'show', 'oldest');
    `);
    const save = db.prepare(
      `INSERT INTO saved_queues (device_id, owner, queue, autoplay, saved_at)
       VALUES ('laptop', ?, ?, NULL, ?)`,
    );
    save.run('', own, 1);
    save.run('news', digest, 2);
    return db;
  }

  it('brings every queue, walk, position, put-aside queue and setting through as it was', () => {
    const db = version54();
    const before = keptIn(db);

    runMigrations(db);

    expect(keptIn(db)).toEqual(before);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(
      rows(db, "SELECT name FROM sqlite_master WHERE name LIKE '%\\_new' ESCAPE '\\'"),
    ).toEqual([]);

    const phone = openSession(db, 'kara', 'phone')!;
    expect(phone).toMatchObject({
      rev: 12,
      switchAfterCurrent: 'spoken',
      queueStyle: 'spotify',
      autoplayOn: { music: true, spoken: false },
      shuffle: true,
      repeat: 'queue',
      musicFrom: 3,
    });
    const jf = (id: string) => ({ source: 'jellyfin', id });
    const [group] = phone.queues.music.groups;
    expect(phone.queues.music).toEqual({
      current: {
        itemId: 'm0',
        ref: jf('a1'),
        replayOf: 0,
        heard: { seconds: 9.5, toldAt: 5, playId: 'play-1' },
      },
      position: { ms: 9000, takenAt: 5 },
      user: [
        { itemId: 'm1', ref: jf('a2'), walk: -1, replayOf: 1 },
        {
          itemId: 'm2',
          ref: jf('a3'),
          walk: 0,
          position: { ms: 4000, takenAt: 4 },
          heard: { seconds: 4, toldAt: 4, playId: null },
        },
        { itemId: 'm3', ref: { source: 'ytmusic', id: 'added' }, place: 0 },
      ],
      context: {
        group: group!.id,
        from: { kind: 'album', ref: jf('a') },
        items: [
          { itemId: 'm4', ref: jf('a5'), place: 1, group: group!.id },
          { itemId: 'm5', ref: jf('a4'), place: 0, group: group!.id },
          { itemId: 'm6', ref: jf('a1'), again: 2, group: group!.id },
        ],
      },
      line: [],
      going: null,
      groups: [{ id: group!.id, from: { kind: 'album', ref: jf('a') }, shuffled: true }],
    });
    const book = { source: 'abs', id: 'book' };
    expect(phone.queues.spoken).toMatchObject({
      current: { itemId: 's0', ref: book, chapter: 2, after: 1 },
      position: { ms: 61_000, takenAt: 3 },
      user: [
        { itemId: 's1', chapter: 3, position: { ms: 125_000, takenAt: 2 } },
        { itemId: 's2', chapter: 4 },
      ],
      context: { from: { kind: 'book', ref: book }, items: [] },
      groups: [{ from: { kind: 'book', ref: book }, shuffled: false }],
    });

    const laptop = openSession(db, 'kara', 'laptop')!;
    expect(laptop.spokenDigest).toBe('science');
    expect(laptop.queues.spoken.user.map(({ itemId, list }) => [itemId, list])).toEqual([
      ['d1', undefined],
      ['d2', 'science'],
    ]);
    const nothingMore = { line: [], going: null, groups: [] };
    const whole = (json: string) => {
      const queue = JSON.parse(json) as SessionQueue;
      const context = { ...queue.context, group: expect.any(String) as string };
      return { ...queue, context, ...nothingMore };
    };
    expect(laptop.saved.map(({ owner, queue }) => [owner, queue])).toEqual([
      [null, whole(own!)],
      ['news', whole(digest!)],
    ]);
    expect(openSession(db, 'otto', 'ottos')!.queues.music.context).toMatchObject({
      from: { kind: 'playlist', ref: jf('p') },
      items: [],
    });
    expect(openSession(db, 'otto', 'tablet')!.queues.music.current).toBeNull();
    db.close();
  });

  it('lets a person choose Auralis style, and still no style nobody knows', () => {
    const db = version54();
    runMigrations(db);
    const choose = db.prepare("UPDATE user_settings SET queue_style = ? WHERE user_id = 'kara'");
    expect(choose.run('auralis').changes).toBe(1);
    expect(() => choose.run('apple')).toThrow(/CHECK/);
    db.close();
  });

  it.each([
    ['loses a queued entry', 'FROM queue_items;', "FROM queue_items WHERE item_id <> 'm4';"],
    [
      'swaps two queued entries',
      'SELECT device_id, queue, segment, ord, item_id,',
      `SELECT device_id, queue, segment, ord,
         CASE item_id WHEN 'm4' THEN 'm5' WHEN 'm5' THEN 'm4' ELSE item_id END,`,
    ],
    [
      'moves an entry to another list',
      'SELECT device_id, queue, segment, ord, item_id,',
      "SELECT device_id, queue, CASE item_id WHEN 'o1' THEN 'line' ELSE segment END, ord, item_id,",
    ],
    [
      'forgets where an entry was left',
      'chapter, position_ms, position_at, walk, replay_of, after, list_id, again, heard,\n            heard_told_at, heard_play, place\n          FROM',
      'chapter, NULL, NULL, walk, replay_of, after, list_id, again, heard,\n            heard_told_at, heard_play, place\n          FROM',
    ],
    [
      'loses what a queue plays from',
      'FROM playing_from;',
      "FROM playing_from WHERE queue = 'music';",
    ],
    [
      'loses a person’s settings',
      'FROM user_settings;',
      "FROM user_settings WHERE user_id = 'otto';",
    ],
  ])('stops, leaving version 54 as it was, when its copy %s', (_what, copied, broken) => {
    const db = version54();
    const before = keptIn(db);
    const schema = rows(db, 'SELECT * FROM sqlite_master ORDER BY name');
    const froms = rows(db, 'SELECT * FROM playing_from ORDER BY device_id, queue');
    let changed = 0;
    const badly = (d: Database.Database) =>
      new Proxy(d, {
        get(target, key) {
          const value = Reflect.get(target, key, target) as unknown;
          if (key !== 'exec') return typeof value === 'function' ? value.bind(target) : value;
          return (sql: string) => {
            if (sql.includes(copied)) changed += 1;
            return target.exec(sql.replace(copied, broken));
          };
        },
      });
    const list = [
      ...migrations.filter((m) => m.id <= 54),
      { ...layers, up: (d: Database.Database) => layers.up(badly(d)) },
    ];

    expect(() => runMigrations(db, list)).toThrow(/its copy is not the same/);

    expect(changed).toBe(1);
    expect(appliedIds(db).at(-1)).toBe(54);
    expect(rows(db, 'SELECT * FROM sqlite_master ORDER BY name')).toEqual(schema);
    expect(keptIn(db)).toEqual(before);
    expect(rows(db, 'SELECT * FROM playing_from ORDER BY device_id, queue')).toEqual(froms);
    // Whole still, it goes through once the copy is right.
    runMigrations(db);
    expect(keptIn(db)).toEqual(before);
    db.close();
  });

  it('[M2.layers/a] the saved shuffles: what is played from shuffled now is kept shuffled, queues as they were', () => {
    const db = version54();
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 55),
    );
    // Playing in order, and one shuffled that nothing plays from.
    db.exec(`
      UPDATE queue_groups SET shuffled = 0 WHERE device_id = 'ottos';
      INSERT INTO queue_groups (device_id, queue, group_id, kind, source, upstream_id, shuffled, playing)
        VALUES ('ottos', 'music', 'waits', 'album', 'jellyfin', 'b', 1, 0);
    `);
    const before = keptIn(db);
    const groups =
      'SELECT device_id, group_id, shuffled, playing FROM queue_groups ORDER BY device_id, group_id';
    const grouped = rows(db, groups);

    runMigrations(db);

    expect(keptIn(db)).toEqual(before);
    expect(rows(db, groups)).toEqual(grouped);
    expect(rows(db, 'SELECT * FROM saved_shuffles')).toEqual([
      {
        user_id: 'kara',
        kind: 'album',
        source: 'jellyfin',
        upstream_id: 'a',
        list_id: null,
        shuffled: 1,
        changed_at: 5,
      },
    ]);
    db.close();
  });

  it('[M2.layers/a] things with no name: every group stays as it was, and one of no kind goes in', () => {
    const db = version54();
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 59),
    );
    db.exec(`UPDATE queue_groups SET taken_out = '[]' WHERE device_id = 'phone';`);
    const add = `INSERT INTO queue_groups (device_id, queue, group_id, kind, source, upstream_id, list_id)
      VALUES ('phone', 'music', ?, ?, ?, ?, ?)`;
    db.prepare(add).run('of a list', 'list', null, null, 'news');
    const groups = 'SELECT * FROM queue_groups ORDER BY rowid';
    const before = rows(db, groups);
    expect(before.length).toBeGreaterThan(2);

    runMigrations(db);

    expect(rows(db, groups)).toEqual(before);
    db.prepare(add).run('of none', null, null, null, null);
    for (const [kind, source, id, list] of [
      ['list', null, null, null],
      [null, 'jellyfin', 'a', null],
      [null, null, null, 'news'],
      ['album', null, null, null],
    ]) {
      expect(() => db.prepare(add).run('odd', kind, source, id, list)).toThrow(/CHECK/);
    }
    const twice = db.prepare(`UPDATE queue_groups SET playing = 1 WHERE queue = 'music'`);
    expect(() => twice.run()).toThrow(/UNIQUE/);
    db.close();
  });

  it('[M2.layers/c] the runs: each show goes on where its newest play left it, the way it went', () => {
    const db = version54();
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 56),
    );
    const episodes = db.prepare(
      `INSERT INTO index_items (source, upstream_id, kind, parent_id, title, creators,
         series, genres, published_at, content_hash, version, created_at, updated_at)
         VALUES ('abs', ?, ?, ?, 'x', '[]', '[]', '[]', ?, 'x', 1, 1, 1)`,
    );
    episodes.run('back', 'show', null, null);
    episodes.run('on', 'show', null, null);
    for (const n of [1, 2, 3, 4]) {
      episodes.run(`b${n}`, 'episode', 'back', n);
      episodes.run(`o${n}`, 'episode', 'on', n);
    }
    const heard = db.prepare(
      `INSERT INTO play_history (device_id, seq, queue, source, upstream_id, played_at, list_id, skipped)
       VALUES (?, ?, 'spoken', 'abs', ?, ?, ?, ?)`,
    );
    // Back from 4 to 2, over two devices; the digest's and the one passed over say nothing.
    heard.run('phone', 10, 'b4', 100, null, 0);
    heard.run('laptop', 10, 'b3', 110, null, 0);
    heard.run('phone', 11, 'b1', 130, 'news', 0);
    heard.run('phone', 12, 'b1', 140, null, 1);
    db.exec(`
      UPDATE queue_items SET upstream_id = 'b2', chapter = NULL, position_ms = 7000, position_at = 120
        WHERE device_id = 'phone' AND queue = 'spoken' AND segment = 'current';
    `);
    // On from 1 to 3 by otto, and 4 alone by kara.
    heard.run('ottos', 10, 'o1', 50, null, 0);
    heard.run('ottos', 11, 'o3', 60, null, 0);
    heard.run('phone', 13, 'o4', 70, null, 0);

    runMigrations(
      db,
      migrations.filter((m) => m.id <= 57),
    );

    const run = { kind: 'show', chapter: null, unplayed_only: 1, listened: 0, ended_at: null };
    expect(rows(db, 'SELECT * FROM runs ORDER BY title_id, user_id')).toEqual([
      {
        ...run,
        id: expect.stringMatching(/^[0-9a-f]{32}$/),
        user_id: 'kara',
        title_id: 'back',
        episode_id: 'b2',
        published_at: 2,
        began_on: 'b4',
        position_ms: 7000,
        direction: 'older',
        started_at: 100,
        heard_at: 120,
      },
      {
        ...run,
        id: expect.any(String),
        user_id: 'kara',
        title_id: 'on',
        episode_id: 'o4',
        published_at: 4,
        began_on: 'o4',
        position_ms: 0,
        direction: 'newer',
        started_at: 70,
        heard_at: 70,
      },
      {
        ...run,
        id: expect.any(String),
        user_id: 'otto',
        title_id: 'on',
        episode_id: 'o3',
        published_at: 3,
        began_on: 'o1',
        position_ms: 0,
        direction: 'newer',
        started_at: 50,
        heard_at: 60,
      },
    ]);
    expect(rows(db, 'SELECT DISTINCT finished_at FROM played_items')).toEqual([{ finished_at: 0 }]);
    db.close();
  });

  it('[M2.layers/d] a run already going: its book has not joined the listening list yet', () => {
    const db = version54();
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 57),
    );
    db.exec(`
      INSERT INTO runs (id, user_id, kind, title_id, chapter, position_ms, listened, started_at, heard_at)
        VALUES ('r', 'kara', 'book', 'b', 1, 5000, 900, 10, 20);
    `);

    runMigrations(db);

    expect(rows(db, "SELECT listened, listed FROM runs WHERE id = 'r'")).toEqual([
      { listened: 900, listed: 0 },
    ]);
    expect(() => db.exec("UPDATE runs SET listed = 2 WHERE id = 'r'")).toThrow(/CHECK/);
    db.close();
  });

  it('[M2.layers/e] what is queued was moved by nobody yet, and no import has songs to give', () => {
    const db = version54();
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 58),
    );
    const queued = rows(db, 'SELECT * FROM queue_items ORDER BY device_id, queue, segment, ord');
    expect(queued.length).toBeGreaterThan(0);
    db.exec(`
      INSERT INTO lists (id, user_id, kind, name, all_shows, created_at, updated_at)
        VALUES ('songs', 'kara', 'music', 'Songs', 0, 1, 1);
      INSERT INTO list_imports (list_id, user_id, source, playlist_id, state, done, total, unmatched,
          imported_at)
        VALUES ('songs', 'kara', 'spotify', 'p', 'done', 1, 1, '[]', 1);
    `);

    runMigrations(db);

    expect(rows(db, 'SELECT * FROM queue_items ORDER BY device_id, queue, segment, ord')).toEqual(
      queued.map((row) => ({ ...(row as object), moved: 0 })),
    );
    expect(rows(db, 'SELECT waiting, replaced FROM list_imports')).toEqual([
      { waiting: '[]', replaced: '[]' },
    ]);
    db.close();
  });

  it('runs before a migration with a lower id, which still runs once it is there', () => {
    const db = version54();
    runMigrations(db, [...migrations.filter((m) => m.id <= 54), layers]);
    const late: Migration = {
      id: 51,
      name: 'late',
      up: (d) => d.exec('CREATE TABLE late (id INTEGER)'),
    };
    runMigrations(db, [...migrations.filter((m) => m.id <= 54), late, layers]);
    expect(appliedIds(db).slice(-6)).toEqual([50, 51, 52, 53, 54, 55]);
    expect(rows(db, 'SELECT * FROM late')).toEqual([]);
    db.close();
  });
});
