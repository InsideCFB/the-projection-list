import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
});

/** Cached TMDB records — only movies the app has actually touched. */
export const movies = sqliteTable('movies', {
  id: integer('id').primaryKey(),
  title: text('title').notNull(),
  overview: text('overview').notNull().default(''),
  posterPath: text('poster_path'),
  backdropPath: text('backdrop_path'),
  releaseDate: text('release_date').notNull().default(''),
  voteAverage: real('vote_average').notNull().default(0),
  voteCount: integer('vote_count').notNull().default(0),
  popularity: real('popularity').notNull().default(0),
  runtime: integer('runtime'),
  genresJson: text('genres_json').notNull().default('[]'),
  tagline: text('tagline'),
  tmdbStatus: text('tmdb_status').notNull().default(''),
  lastRefreshed: integer('last_refreshed', { mode: 'timestamp' }),
});

export const appMeta = sqliteTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** One row per user per movie — seen state is global across all lists. */
export const userMovieStates = sqliteTable(
  'user_movie_states',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').notNull(),
    status: text('status', { enum: ['seen', 'want'] }).notNull(),
    watchedAt: integer('watched_at', { mode: 'timestamp' }),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.movieId] })],
);

export const lists = sqliteTable('lists', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const listMembers = sqliteTable(
  'list_members',
  {
    listId: text('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'collaborator'] }).notNull(),
    joinedAt: integer('joined_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.listId, table.userId] })],
);

export const listMovies = sqliteTable(
  'list_movies',
  {
    listId: text('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').notNull(),
    addedAt: integer('added_at', { mode: 'timestamp' }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    addedByUserId: text('added_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [primaryKey({ columns: [table.listId, table.movieId] })],
);

export const userPinnedDirectors = sqliteTable(
  'user_pinned_directors',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    personId: integer('person_id').notNull(),
    personName: text('person_name').notNull(),
    pinnedAt: integer('pinned_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.personId] })],
);

/** Curated system data — Best Picture nominees by year. */
export const bestPictureNominees = sqliteTable(
  'best_picture_nominees',
  {
    year: integer('year').notNull(),
    movieId: integer('movie_id').notNull(),
    title: text('title').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.year, table.movieId] })],
);

export type User = typeof users.$inferSelect;
export type MovieRow = typeof movies.$inferSelect;
export type MovieStatus = 'seen' | 'want';
export type ListRole = 'owner' | 'collaborator';
export type List = typeof lists.$inferSelect;
