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

export async function getSeenUserIdsByMovie(
  userIds: string[],
  movieIds: number[],
): Promise<Map<number, Set<string>>> {
  await ensureDatabase();
  const seenByMovie = new Map<number, Set<string>>();
  if (userIds.length === 0 || movieIds.length === 0) return seenByMovie;

  const rows = await db
    .select({ userId: userMovieStates.userId, movieId: userMovieStates.movieId })
    .from(userMovieStates)
    .where(
      and(
        inArray(userMovieStates.userId, userIds),
        inArray(userMovieStates.movieId, movieIds),
        eq(userMovieStates.status, 'seen'),
      ),
    );

  for (const row of rows) {
    const seenBy = seenByMovie.get(row.movieId) ?? new Set<string>();
    seenBy.add(row.userId);
    seenByMovie.set(row.movieId, seenBy);
  }

  return seenByMovie;
}

export async function setMovieStatus(
  userId: string,
  movieId: number,
  status: MovieStatus | null,
  importSource: string | null = null,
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
      importSource,
    })
    .onConflictDoUpdate({
      target: [userMovieStates.userId, userMovieStates.movieId],
      set: {
        status,
        watchedAt: status === 'seen' ? now : null,
        updatedAt: now,
        importSource,
      },
    });
}

/** A hand-saved log keeps the seen mark even if an import created it. */
export async function clearStatusImport(userId: string, movieId: number): Promise<void> {
  await ensureDatabase();
  await db
    .update(userMovieStates)
    .set({ importSource: null })
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.movieId, movieId)));
}
