import { and, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { tmdbCache } from './db/schema';

export type CachedPayload = {
  payload: string;
  fetchedAt: Date;
};

export async function readTmdbCache(bucket: string, key: string): Promise<CachedPayload | null> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(tmdbCache)
    .where(and(eq(tmdbCache.bucket, bucket), eq(tmdbCache.key, key)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { payload: row.payload, fetchedAt: row.fetchedAt };
}

export async function writeTmdbCache(bucket: string, key: string, payload: string): Promise<void> {
  await writeTmdbCacheMany(bucket, [{ key, payload }]);
}

export async function writeTmdbCacheMany(
  bucket: string,
  entries: { key: string; payload: string }[],
): Promise<void> {
  if (entries.length === 0) return;
  await ensureDatabase();
  const fetchedAt = new Date();
  for (const entry of entries) {
    await db
      .insert(tmdbCache)
      .values({ bucket, key: entry.key, payload: entry.payload, fetchedAt })
      .onConflictDoUpdate({
        target: [tmdbCache.bucket, tmdbCache.key],
        set: { payload: entry.payload, fetchedAt },
      });
  }
}
