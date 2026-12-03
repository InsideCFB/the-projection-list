import { and, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userStreamingServices } from './db/schema';
import { streamingMatchIds, streamingServiceById } from './streaming-services';
import { getWatchOffers } from './watch';

export async function getUserStreamingServiceIds(userId: string): Promise<Set<number>> {
  await ensureDatabase();
  const rows = await db
    .select({ providerId: userStreamingServices.providerId })
    .from(userStreamingServices)
    .where(eq(userStreamingServices.userId, userId));
  return new Set(rows.map((row) => row.providerId));
}

export async function setUserStreamingService(
  userId: string,
  providerId: number,
  selected: boolean,
): Promise<void> {
  if (!streamingServiceById(providerId)) return;
  await ensureDatabase();
  if (!selected) {
    await db
      .delete(userStreamingServices)
      .where(and(eq(userStreamingServices.userId, userId), eq(userStreamingServices.providerId, providerId)));
    return;
  }

  await db
    .insert(userStreamingServices)
    .values({ userId, providerId, createdAt: new Date() })
    .onConflictDoNothing();
}

/** Movies whose US stream row includes a service this user selected. Null when they have not picked any. */
export async function movieIdsOnUserServices(userId: string, movieIds: number[]): Promise<Set<number> | null> {
  const matchIds = streamingMatchIds(await getUserStreamingServiceIds(userId));
  if (matchIds.size === 0) return null;

  const hits = new Set<number>();
  const pending = [...new Set(movieIds)];

  async function next(): Promise<void> {
    const movieId = pending.shift();
    if (movieId === undefined) return;
    const offers = await getWatchOffers(movieId);
    if (offers?.stream.some((offer) => matchIds.has(offer.providerId))) hits.add(movieId);
    await next();
  }

  await Promise.all(Array.from({ length: Math.min(6, pending.length) }, () => next()));
  return hits;
}
