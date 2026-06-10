import { and, eq, inArray } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userMovieStates, type MovieStatus } from './db/schema';

export async function getMovieStatus(
  userId: string,
  movieId: number,
): Promise<{ status: MovieStatus; watchedAt: Date | null } | null> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.movieId, movieId)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  return { status: row.status, watchedAt: row.watchedAt };
}

export async function getMovieStatusesForUser(
  userId: string,
  movieIds: number[],
): Promise<Map<number, MovieStatus>> {
  await ensureDatabase();
  if (movieIds.length === 0) return new Map();

  const rows = await db
    .select()
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), inArray(userMovieStates.movieId, movieIds)));

  return new Map(rows.map((row) => [row.movieId, row.status]));
}

export async function setMovieStatus(
  userId: string,
  movieId: number,
  status: MovieStatus | null,
): Promise<void> {
  await ensureDatabase();
  const now = new Date();

  if (!status) {
    await db
      .delete(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.movieId, movieId)));
    return;
  }

  await db
    .insert(userMovieStates)
    .values({
      userId,
      movieId,
      status,
      watchedAt: status === 'seen' ? now : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userMovieStates.userId, userMovieStates.movieId],
      set: {
        status,
        watchedAt: status === 'seen' ? now : null,
        updatedAt: now,
      },
    });
}
