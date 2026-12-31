import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from './schema';
import { seedBestPictureNominees } from './seed';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const dbPath = process.env.DATABASE_PATH ?? join(rootDir, 'data', 'projection-list.db');

mkdirSync(dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL,
  email_verified_at INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS email_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_movie_states (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('seen', 'want')),
  watched_at INTEGER,
  updated_at INTEGER NOT NULL,
  import_source TEXT,
  PRIMARY KEY (user_id, movie_id)
);

CREATE TABLE IF NOT EXISTS lists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  image TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS list_movies (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  added_by TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (list_id, movie_id)
);

CREATE TABLE IF NOT EXISTS user_follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, following_id)
);

CREATE TABLE IF NOT EXISTS list_members (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('invited', 'active')),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'co-owner')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, user_id)
);

CREATE TABLE IF NOT EXISTS list_follows (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, list_id)
);

CREATE TABLE IF NOT EXISTS user_pinned_directors (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL,
  person_name TEXT NOT NULL,
  pinned_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, person_id)
);

CREATE TABLE IF NOT EXISTS user_pinned_actors (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL,
  person_name TEXT NOT NULL,
  pinned_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, person_id)
);

CREATE TABLE IF NOT EXISTS movie_watch_offers (
  movie_id INTEGER NOT NULL,
  region TEXT NOT NULL,
  link TEXT,
  offers_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (movie_id, region)
);

CREATE TABLE IF NOT EXISTS user_streaming_services (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, provider_id)
);

CREATE TABLE IF NOT EXISTS user_site_list_follows (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, slug)
);

CREATE TABLE IF NOT EXISTS user_rewatchable_listens (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  episode_date TEXT NOT NULL,
  listened_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, movie_id, episode_date)
);

CREATE TABLE IF NOT EXISTS user_movie_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  watched_on TEXT,
  rating INTEGER,
  body TEXT NOT NULL DEFAULT '',
  rewatch INTEGER NOT NULL DEFAULT 0,
  import_source TEXT,
  created_at INTEGER NOT NULL,
  CHECK (rating IS NULL OR (rating >= 1 AND rating <= 10)),
  CHECK (watched_on IS NOT NULL OR rating IS NOT NULL OR length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS user_movie_entries_user_movie
  ON user_movie_entries (user_id, movie_id);

CREATE TABLE IF NOT EXISTS tmdb_cache (
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  payload TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (bucket, key)
);

CREATE TABLE IF NOT EXISTS letterboxd_films (
  uri TEXT PRIMARY KEY,
  movie_id INTEGER NOT NULL,
  resolved_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS best_picture_nominees (
  year INTEGER NOT NULL,
  movie_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  won INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (year, movie_id)
);
`;

let ready = false;
let readyPromise: Promise<void> | null = null;

export async function ensureDatabase(): Promise<void> {
  if (ready) return;
  if (!readyPromise) {
    readyPromise = (async () => {
      const hadSiteListFollows = Boolean(
        sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user_site_list_follows'").get(),
      );
      sqlite.exec(MIGRATION_SQL);
      if (!hadSiteListFollows) {
        const now = Math.floor(Date.now() / 1000);
        const existingUsers = sqlite.prepare('SELECT id FROM users').all() as { id: string }[];
        const followBestPicture = sqlite.prepare(
          'INSERT INTO user_site_list_follows (user_id, slug, created_at) VALUES (?, ?, ?)',
        );
        for (const person of existingUsers) followBestPicture.run(person.id, 'best-picture', now);
      }
      const nomineeColumns = sqlite.prepare('PRAGMA table_info(best_picture_nominees)').all() as {
        name: string;
      }[];
      if (!nomineeColumns.some((column) => column.name === 'won')) {
        sqlite.exec('ALTER TABLE best_picture_nominees ADD COLUMN won INTEGER NOT NULL DEFAULT 0');
      }

      const userColumns = sqlite.prepare('PRAGMA table_info(users)').all() as { name: string }[];
      if (!userColumns.some((column) => column.name === 'username')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN username TEXT');
      }
      const people = sqlite.prepare('SELECT id, display_name, username FROM users').all() as {
        id: string;
        display_name: string;
        username: string | null;
      }[];
      const taken = new Set(
        people.flatMap((person) => (person.username ? [person.username.toLowerCase()] : [])),
      );
      const setUsername = sqlite.prepare('UPDATE users SET username = ? WHERE id = ?');
      for (const person of people) {
        if (person.username) continue;
        let base = person.display_name.toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (base.length < 3) base = `${base}user`.slice(0, 20);
        base = base.slice(0, 20);
        let candidate = base;
        let suffix = 2;
        while (taken.has(candidate)) {
          const extra = String(suffix);
          candidate = `${base.slice(0, 20 - extra.length)}${extra}`;
          suffix += 1;
        }
        taken.add(candidate);
        setUsername.run(candidate, person.id);
      }
      sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users(username)');

      const namedColumns = sqlite.prepare('PRAGMA table_info(users)').all() as { name: string }[];
      if (!namedColumns.some((column) => column.name === 'first_name')) {
        sqlite.exec("ALTER TABLE users ADD COLUMN first_name TEXT NOT NULL DEFAULT ''");
      }
      if (!namedColumns.some((column) => column.name === 'last_name')) {
        sqlite.exec("ALTER TABLE users ADD COLUMN last_name TEXT NOT NULL DEFAULT ''");
      }
      if (!namedColumns.some((column) => column.name === 'email_verified_at')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN email_verified_at INTEGER');
        sqlite.exec('UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL');
      }
      if (!namedColumns.some((column) => column.name === 'is_admin')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
      }
      if (!namedColumns.some((column) => column.name === 'list_order')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN list_order TEXT');
      }
      if (!namedColumns.some((column) => column.name === 'image')) {
        sqlite.exec('ALTER TABLE users ADD COLUMN image TEXT');
      }
      sqlite.prepare('UPDATE users SET is_admin = 1 WHERE username = ?').run('will_lancaster');

      const entryColumns = sqlite.prepare('PRAGMA table_info(user_movie_entries)').all() as { name: string }[];
      if (!entryColumns.some((column) => column.name === 'rewatch')) {
        sqlite.exec('ALTER TABLE user_movie_entries ADD COLUMN rewatch INTEGER NOT NULL DEFAULT 0');
      }
      if (!entryColumns.some((column) => column.name === 'import_source')) {
        sqlite.exec('ALTER TABLE user_movie_entries ADD COLUMN import_source TEXT');
      }

      const stateColumns = sqlite.prepare('PRAGMA table_info(user_movie_states)').all() as { name: string }[];
      if (!stateColumns.some((column) => column.name === 'import_source')) {
        sqlite.exec('ALTER TABLE user_movie_states ADD COLUMN import_source TEXT');
      }

      const listColumns = sqlite.prepare('PRAGMA table_info(lists)').all() as { name: string }[];
      if (!listColumns.some((column) => column.name === 'visibility')) {
        sqlite.exec("ALTER TABLE lists ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'");
      }
      if (!listColumns.some((column) => column.name === 'description')) {
        sqlite.exec("ALTER TABLE lists ADD COLUMN description TEXT NOT NULL DEFAULT ''");
      }

      const listMovieColumns = sqlite.prepare('PRAGMA table_info(list_movies)').all() as { name: string }[];
      if (!listMovieColumns.some((column) => column.name === 'added_by')) {
        sqlite.exec('ALTER TABLE list_movies ADD COLUMN added_by TEXT');
      }

      if (!listColumns.some((column) => column.name === 'image')) {
        sqlite.exec('ALTER TABLE lists ADD COLUMN image TEXT');
      }

      const memberColumns = sqlite.prepare('PRAGMA table_info(list_members)').all() as { name: string }[];
      if (!memberColumns.some((column) => column.name === 'role')) {
        sqlite.exec("ALTER TABLE list_members ADD COLUMN role TEXT NOT NULL DEFAULT 'member'");
      }

      // Episode dates moved back one day when the feed's UTC stamp was still the
      // previous evening in the US. Keep "heard" marks on the corrected date.
      const episodeDateMoves: Array<[number, string, string]> = [
        [10096, '2026-09-29', '2026-09-28'],
        [62, '2026-06-01', '2026-05-31'],
        [377, '2026-10-27', '2026-10-26'],
        [9772, '2026-11-10', '2026-11-09'],
        [8489, '2026-07-07', '2026-07-06'],
        [18172, '2026-11-03', '2026-11-02'],
        [2768, '2022-11-01', '2022-10-31'],
        [8469, '2026-05-26', '2026-05-25'],
        [9563, '2017-08-07', '2017-08-06'],
        [9563, '2026-12-08', '2026-12-07'],
        [402, '2026-04-14', '2026-04-13'],
        [19819, '2017-08-07', '2017-08-06'],
        [496, '2026-05-19', '2026-05-18'],
        [11456, '2026-06-23', '2026-06-22'],
        [601, '2022-05-17', '2022-05-16'],
        [21721, '2026-04-07', '2026-04-06'],
        [1103, '2020-04-29', '2020-04-28'],
        [9377, '2020-04-21', '2020-04-20'],
        [13416, '2024-12-31', '2024-12-30'],
        [4488, '2026-10-13', '2026-10-12'],
        [620, '2026-04-28', '2026-04-27'],
        [949, '2017-08-07', '2017-08-06'],
        [8488, '2026-07-21', '2026-07-20'],
        [270303, '2026-10-20', '2026-10-19'],
        [9390, '2017-08-07', '2017-08-06'],
        [951, '2026-04-21', '2026-04-20'],
        [2118, '2026-03-31', '2026-03-30'],
        [22803, '2026-09-22', '2026-09-21'],
        [60308, '2017-08-07', '2017-08-06'],
        [19494, '2026-11-17', '2026-11-16'],
        [14362, '2025-06-03', '2025-06-02'],
        [2990, '2026-06-30', '2026-06-29'],
        [609, '2024-10-08', '2024-10-07'],
        [1369, '2026-09-15', '2026-09-14'],
        [5548, '2025-08-05', '2025-08-04'],
        [857, '2022-09-06', '2022-09-05'],
        [11363, '2026-07-14', '2026-07-13'],
        [1637, '2026-08-18', '2026-08-17'],
        [9718, '2026-09-08', '2026-09-07'],
        [9087, '2020-11-03', '2020-11-02'],
        [238, '2019-01-08', '2019-01-07'],
        [9272, '2026-06-26', '2026-06-25'],
        [11087, '2026-06-15', '2026-06-14'],
        [290250, '2026-03-24', '2026-03-23'],
        [2493, '2018-04-12', '2018-04-11'],
        [30497, '2026-10-06', '2026-10-05'],
        [544, '2026-05-05', '2026-05-04'],
        [861, '2020-04-07', '2020-04-06'],
        [7446, '2026-05-12', '2026-05-11'],
        [36955, '2024-07-16', '2024-07-15'],
        [2655, '2026-01-14', '2026-01-13'],
        [10158, '2017-08-07', '2017-08-06'],
      ];
      const heardOnDate = sqlite.prepare(
        'SELECT user_id FROM user_rewatchable_listens WHERE movie_id = ? AND episode_date = ?',
      );
      const heardAlready = sqlite.prepare(
        'SELECT 1 FROM user_rewatchable_listens WHERE user_id = ? AND movie_id = ? AND episode_date = ?',
      );
      const moveHeard = sqlite.prepare(
        'UPDATE user_rewatchable_listens SET episode_date = ? WHERE user_id = ? AND movie_id = ? AND episode_date = ?',
      );
      const dropHeard = sqlite.prepare(
        'DELETE FROM user_rewatchable_listens WHERE user_id = ? AND movie_id = ? AND episode_date = ?',
      );
      for (const [movieId, fromDate, toDate] of episodeDateMoves) {
        const rows = heardOnDate.all(movieId, fromDate) as { user_id: string }[];
        for (const row of rows) {
          if (heardAlready.get(row.user_id, movieId, toDate)) dropHeard.run(row.user_id, movieId, fromDate);
          else moveHeard.run(toDate, row.user_id, movieId, fromDate);
        }
      }

      await seedBestPictureNominees(db);
      ready = true;
    })();
  }
  await readyPromise;
}
