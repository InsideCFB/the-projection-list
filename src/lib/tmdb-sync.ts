import { eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { appMeta, movies } from './db/schema';
import { cacheMovieDetails } from './movie-cache';
import { fetchMovieDetails, getMovieChangeIds } from './tmdb';

const SYNC_INTERVAL_MS = 20 * 60 * 60 * 1000;

export async function getMeta(key: string): Promise<string | null> {
  await ensureDatabase();
  const rows = await db.select().from(appMeta).where(eq(appMeta.key, key)).limit(1);
  return rows[0]?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await ensureDatabase();
  await db
    .insert(appMeta)
    .values({ key, value })
    .onConflictDoUpdate({
      target: appMeta.key,
      set: { value },
    });
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function mapPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await fn(current);
    }
  });
  await Promise.all(workers);
}

export async function syncChangedMovies(days = 1): Promise<{ changed: number; updated: number }> {
  await ensureDatabase();

  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  const changedIds = await getMovieChangeIds(isoDate(start), isoDate(end));
  if (changedIds.length === 0) {
    await setMeta('last_tmdb_sync_at', String(Date.now()));
    return { changed: 0, updated: 0 };
  }

  const localRows = await db.select({ id: movies.id }).from(movies);
  const localSet = new Set(localRows.map((row) => row.id));
  const toRefresh = changedIds.filter((id) => localSet.has(id));

  let updated = 0;
  await mapPool(toRefresh, 5, async (id) => {
    try {
      const details = await fetchMovieDetails(id);
      await cacheMovieDetails(details);
      updated += 1;
    } catch (error) {
      console.error(`Failed to refresh movie ${id}`, error);
    }
  });

  await setMeta('last_tmdb_sync_at', String(Date.now()));
  return { changed: changedIds.length, updated };
}

let syncInFlight = false;

export function maybeSyncTmdbInBackground(): void {
  if (syncInFlight) return;
  syncInFlight = true;

  void (async () => {
    try {
      const last = await getMeta('last_tmdb_sync_at');
      if (last && Date.now() - Number(last) < SYNC_INTERVAL_MS) return;
      await syncChangedMovies(1);
    } catch (error) {
      console.error('Background TMDB sync failed', error);
    } finally {
      syncInFlight = false;
    }
  })();
}
