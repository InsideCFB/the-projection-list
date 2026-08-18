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

export async function getWantMovieIds(userId: string): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .select({ movieId: userMovieStates.movieId })
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'want')));
  return rows.map((row) => row.movieId);
}

export async function getMovieStatusesForUser(
  userId: string,
  movieIds: number[],
): Promise<Map<number, MovieStatus>> {
  const nested = await getMovieStatusesForUsers([userId], movieIds);
  return nested.get(userId) ?? new Map();
}

export async function getMovieStatusesForUsers(
  userIds: string[],
  movieIds: number[],
): Promise<Map<string, Map<number, MovieStatus>>> {
  await ensureDatabase();
  const result = new Map<string, Map<number, MovieStatus>>();
  for (const userId of userIds) {
    result.set(userId, new Map());
  }
  if (userIds.length === 0 || movieIds.length === 0) return result;

  const rows = await db
    .select()
    .from(userMovieStates)
    .where(and(inArray(userMovieStates.userId, userIds), inArray(userMovieStates.movieId, movieIds)));

  for (const row of rows) {
    result.get(row.userId)?.set(row.movieId, row.status);
  }

  return result;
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
