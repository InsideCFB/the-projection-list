import { and, desc, eq, ne } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userFollows, userMovieEntries, users } from './db/schema';
import { getFollowing } from './follows';
import { getMovie } from './tmdb';

export type FeedMovie = {
  id: number;
  title: string;
  posterPath: string | null;
};

export type FeedItem = {
  id: string;
  actor: {
    id: string;
    username: string;
    displayName: string;
    image: string | null;
  };
  movie: FeedMovie;
  watchedOn: string | null;
  rating: number | null;
  body: string;
  rewatch: boolean;
  createdAt: Date;
};

const FEED_LIMIT = 40;

async function movieFor(id: number): Promise<FeedMovie> {
  try {
    const movie = await getMovie(id);
    return { id, title: movie.title, posterPath: movie.poster_path };
  } catch {
    return { id, title: 'Untitled', posterPath: null };
  }
}

export async function getFollowingFeed(userId: string): Promise<{ followingCount: number; items: FeedItem[] }> {
  await ensureDatabase();
  const following = await getFollowing(userId);
  if (following.length === 0) return { followingCount: 0, items: [] };

  const rows = await db
    .select({
      id: userMovieEntries.id,
      movieId: userMovieEntries.movieId,
      watchedOn: userMovieEntries.watchedOn,
      rating: userMovieEntries.rating,
      body: userMovieEntries.body,
      rewatch: userMovieEntries.rewatch,
      createdAt: userMovieEntries.createdAt,
      userId: users.id,
      username: users.username,
      displayName: users.displayName,
      image: users.image,
    })
    .from(userMovieEntries)
    .innerJoin(userFollows, eq(userFollows.followingId, userMovieEntries.userId))
    .innerJoin(users, eq(users.id, userMovieEntries.userId))
    .where(and(eq(userFollows.followerId, userId), ne(userMovieEntries.userId, userId)))
    .orderBy(desc(userMovieEntries.createdAt))
    .limit(FEED_LIMIT);

  const movies = new Map<number, FeedMovie>();
  await Promise.all(
    [...new Set(rows.map((row) => row.movieId))].map(async (movieId) => {
      movies.set(movieId, await movieFor(movieId));
    }),
  );

  return {
    followingCount: following.length,
    items: rows.map((row) => ({
      id: row.id,
      actor: {
        id: row.userId,
        username: row.username,
        displayName: row.displayName,
        image: row.image,
      },
      movie: movies.get(row.movieId) ?? { id: row.movieId, title: 'Untitled', posterPath: null },
      watchedOn: row.watchedOn,
      rating: row.rating,
      body: row.body,
      rewatch: row.rewatch,
      createdAt: row.createdAt,
    })),
  };
}
