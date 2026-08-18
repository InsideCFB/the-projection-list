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
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS movies (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  overview TEXT NOT NULL DEFAULT '',
  poster_path TEXT,
  backdrop_path TEXT,
  release_date TEXT NOT NULL DEFAULT '',
  vote_average REAL NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  popularity REAL NOT NULL DEFAULT 0,
  runtime INTEGER,
  genres_json TEXT NOT NULL DEFAULT '[]',
  tagline TEXT,
  tmdb_status TEXT NOT NULL DEFAULT '',
  last_refreshed INTEGER
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_movie_states (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('seen', 'want')),
  watched_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, movie_id)
);

CREATE TABLE IF NOT EXISTS lists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS list_members (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'collaborator')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, user_id)
);

CREATE TABLE IF NOT EXISTS list_movies (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  movie_id INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (list_id, movie_id)
);

CREATE TABLE IF NOT EXISTS user_pinned_directors (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL,
  person_name TEXT NOT NULL,
  pinned_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, person_id)
);

CREATE TABLE IF NOT EXISTS best_picture_nominees (
  year INTEGER NOT NULL,
  movie_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (year, movie_id)
);
`;

function tableColumns(table: string): Set<string> {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

function applyAdditiveMigrations(): void {
  const listMovieCols = tableColumns('list_movies');
  if (listMovieCols.size > 0 && !listMovieCols.has('added_by_user_id')) {
    sqlite.exec('ALTER TABLE list_movies ADD COLUMN added_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL');
  }

  sqlite.exec(`
    INSERT OR IGNORE INTO list_members (list_id, user_id, role, joined_at)
    SELECT id, user_id, 'owner', created_at FROM lists
  `);
}

let ready = false;
let readyPromise: Promise<void> | null = null;

export async function ensureDatabase(): Promise<void> {
  if (ready) return;
  if (!readyPromise) {
    readyPromise = (async () => {
      sqlite.exec(MIGRATION_SQL);
      applyAdditiveMigrations();
      await seedBestPictureNominees(db);
      ready = true;
    })();
  }
  await readyPromise;
}
