import { and, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userRewatchableListens } from './db/schema';

function listenKey(movieId: number, episodeDate: string): string {
  return `${movieId}|${episodeDate}`;
}

export async function getRewatchableListens(userId: string): Promise<Set<string>> {
  await ensureDatabase();
  const rows = await db
    .select({
      movieId: userRewatchableListens.movieId,
      episodeDate: userRewatchableListens.episodeDate,
    })
    .from(userRewatchableListens)
    .where(eq(userRewatchableListens.userId, userId));
  return new Set(rows.map((row) => listenKey(row.movieId, row.episodeDate)));
}

export function hasHeardEpisode(listens: Set<string>, movieId: number, episodeDate: string): boolean {
  return listens.has(listenKey(movieId, episodeDate));
}

export async function setRewatchableListened(
  userId: string,
  movieId: number,
  episodeDate: string,
  listened: boolean,
): Promise<void> {
  await ensureDatabase();
  if (!listened) {
    await db
      .delete(userRewatchableListens)
      .where(
        and(
          eq(userRewatchableListens.userId, userId),
          eq(userRewatchableListens.movieId, movieId),
          eq(userRewatchableListens.episodeDate, episodeDate),
        ),
      );
    return;
  }

  await db
    .insert(userRewatchableListens)
    .values({ userId, movieId, episodeDate, listenedAt: new Date() })
    .onConflictDoNothing();
}
