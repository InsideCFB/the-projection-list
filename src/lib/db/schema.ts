import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  firstName: text('first_name').notNull().default(''),
  lastName: text('last_name').notNull().default(''),
  displayName: text('display_name').notNull(),
  emailVerifiedAt: integer('email_verified_at', { mode: 'timestamp' }),
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  /** Comma-separated lists-page order: watchlist, mine, directors, actors, site. */
  listOrder: text('list_order'),
  /** jpg, png, or webp when this user has a profile picture. */
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

/** Single-use links for confirming an email or resetting a password. */
export const emailTokens = sqliteTable('email_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose', { enum: ['verify', 'reset'] }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
});

/** One saved log for a movie: a watch date, a rating, a review, or any mix. */
export const userMovieEntries = sqliteTable('user_movie_entries', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  movieId: integer('movie_id').notNull(),
  watchedOn: text('watched_on'),
  /** Half-stars from 1 (½) through 10 (5). Null when this log has no rating. */
  rating: integer('rating'),
  body: text('body').notNull().default(''),
  /** This watch was not the first time they saw the movie. */
  rewatch: integer('rewatch', { mode: 'boolean' }).notNull().default(false),
  /** Set when a site import created this log. Empty for logs saved by hand. */
  importSource: text('import_source'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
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
    /** Set when a site import created this seen or watchlist mark. */
    importSource: text('import_source'),
  },
  (table) => [primaryKey({ columns: [table.userId, table.movieId] })],
);

export const lists = sqliteTable('lists', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  visibility: text('visibility', { enum: ['private', 'public'] }).notNull().default('private'),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const userFollows = sqliteTable(
  'user_follows',
  {
    followerId: text('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followingId: text('following_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.followerId, table.followingId] })],
);

export const listMembers = sqliteTable(
  'list_members',
  {
    listId: text('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['invited', 'active'] }).notNull(),
    role: text('role', { enum: ['member', 'co-owner'] }).notNull().default('member'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.listId, table.userId] })],
);

export const listFollows = sqliteTable(
  'list_follows',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    listId: text('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.listId] })],
);

export const listMovies = sqliteTable(
  'list_movies',
  {
    listId: text('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').notNull(),
    addedAt: integer('added_at', { mode: 'timestamp' }).notNull(),
    addedBy: text('added_by'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.listId, table.movieId] })],
);

export const userPinnedActors = sqliteTable(
  'user_pinned_actors',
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

/** JustWatch availability for one movie in one country. Refreshed about once a day. */
export const movieWatchOffers = sqliteTable(
  'movie_watch_offers',
  {
    movieId: integer('movie_id').notNull(),
    region: text('region').notNull(),
    link: text('link'),
    offersJson: text('offers_json').notNull(),
    fetchedAt: integer('fetched_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.movieId, table.region] })],
);

/** One Rewatchables episode this user has heard. Separate from whether they have seen the movie. */
export const userRewatchableListens = sqliteTable(
  'user_rewatchable_listens',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').notNull(),
    episodeDate: text('episode_date').notNull(),
    listenedAt: integer('listened_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.movieId, table.episodeDate] })],
);

/** A streaming service this user says they have. Provider ids match TMDB. */
export const userStreamingServices = sqliteTable(
  'user_streaming_services',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    providerId: integer('provider_id').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.providerId] })],
);

/** A Film Stax list the user chose to keep on their lists page. */
export const userSiteListFollows = sqliteTable(
  'user_site_list_follows',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.slug] })],
);

/** A TMDB response saved so the same movie, month, or filmography is not requested again. */
export const tmdbCache = sqliteTable(
  'tmdb_cache',
  {
    bucket: text('bucket').notNull(),
    key: text('key').notNull(),
    payload: text('payload').notNull(),
    fetchedAt: integer('fetched_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.bucket, table.key] })],
);

/** Letterboxd film page to the movie id used on this site. */
export const letterboxdFilms = sqliteTable('letterboxd_films', {
  uri: text('uri').primaryKey(),
  movieId: integer('movie_id').notNull(),
  resolvedAt: integer('resolved_at', { mode: 'timestamp' }).notNull(),
});

/** Curated system data — Best Picture nominees by year. */
export const bestPictureNominees = sqliteTable(
  'best_picture_nominees',
  {
    year: integer('year').notNull(),
    movieId: integer('movie_id').notNull(),
    title: text('title').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    won: integer('won', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.year, table.movieId] })],
);

export type User = typeof users.$inferSelect;
export type MovieStatus = 'seen' | 'want';
