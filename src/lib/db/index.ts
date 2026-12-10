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
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS list_movies (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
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
  created_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, user_id)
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

      await seedBestPictureNominees(db);
      ready = true;
    })();
  }
  await readyPromise;
}
