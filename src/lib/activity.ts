import { and, desc, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userMovieEntries, userMovieStates } from './db/schema';
import { getMovie } from './tmdb';

export type ActivityCounts = {
  seen: number;
  rated: number;
  reviews: number;
  watches: number;
};

export type ActivityMovie = {
  id: number;
  title: string;
  posterPath: string | null;
  releaseDate: string;
};

export type ActivityEntry = {
  id: string;
  movie: ActivityMovie;
  watchedOn: string | null;
  rating: number | null;
  body: string;
  rewatch: boolean;
  createdAt: Date;
};

export type SeenMovie = ActivityMovie & {
  markedAt: Date;
};

const detailsCache = new Map<number, ActivityMovie | null>();

async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

async function loadMovies(ids: number[]): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => !detailsCache.has(id));
  await mapPool(missing, 6, async (id) => {
    try {
      const movie = await getMovie(id);
      detailsCache.set(id, {
        id,
        title: movie.title,
        posterPath: movie.poster_path,
        releaseDate: movie.release_date,
      });
    } catch {
      detailsCache.set(id, null);
    }
  });
}

function movieFor(id: number): ActivityMovie {
  return (
    detailsCache.get(id) ?? {
      id,
      title: 'Untitled',
      posterPath: null,
      releaseDate: '',
    }
  );
}

export async function getActivityCounts(userId: string): Promise<ActivityCounts> {
  await ensureDatabase();
  const [seenRows, entries] = await Promise.all([
    db
      .select({ movieId: userMovieStates.movieId })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'seen'))),
    db
      .select({
        rating: userMovieEntries.rating,
        body: userMovieEntries.body,
        watchedOn: userMovieEntries.watchedOn,
      })
      .from(userMovieEntries)
      .where(eq(userMovieEntries.userId, userId)),
  ]);

  return {
    seen: seenRows.length,
    rated: entries.filter((entry) => entry.rating !== null).length,
    reviews: entries.filter((entry) => entry.body.trim().length > 0).length,
    watches: entries.filter((entry) => entry.watchedOn).length,
  };
}

export async function getSeenMovies(userId: string): Promise<SeenMovie[]> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'seen')))
    .orderBy(desc(userMovieStates.updatedAt));

  await loadMovies(rows.map((row) => row.movieId));
  return rows.map((row) => ({
    ...movieFor(row.movieId),
    markedAt: row.updatedAt,
  }));
}

async function entriesFor(userId: string): Promise<ActivityEntry[]> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(userMovieEntries)
    .where(eq(userMovieEntries.userId, userId))
    .orderBy(desc(userMovieEntries.createdAt));

  await loadMovies(rows.map((row) => row.movieId));
  return rows.map((row) => ({
    id: row.id,
    movie: movieFor(row.movieId),
    watchedOn: row.watchedOn,
    rating: row.rating,
    body: row.body,
    rewatch: row.rewatch,
    createdAt: row.createdAt,
  }));
}

export async function getRatedEntries(userId: string): Promise<ActivityEntry[]> {
  const entries = await entriesFor(userId);
  return entries.filter((entry) => entry.rating !== null);
}

export async function getReviewEntries(userId: string): Promise<ActivityEntry[]> {
  const entries = await entriesFor(userId);
  return entries.filter((entry) => entry.body.trim().length > 0);
}

export async function getWatchEntries(userId: string): Promise<ActivityEntry[]> {
  const entries = await entriesFor(userId);
  return entries
    .filter((entry) => entry.watchedOn)
    .sort((left, right) => {
      const byDate = (right.watchedOn ?? '').localeCompare(left.watchedOn ?? '');
      return byDate || right.createdAt.getTime() - left.createdAt.getTime();
    });
}
