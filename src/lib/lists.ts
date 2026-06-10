import { and, desc, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db, ensureDatabase } from './db';
import { bestPictureNominees, listMovies, lists, userPinnedDirectors } from './db/schema';

export async function getUserLists(userId: string) {
  await ensureDatabase();
  return db.select().from(lists).where(eq(lists.userId, userId)).orderBy(desc(lists.createdAt));
}

export async function createUserList(userId: string, name: string) {
  await ensureDatabase();
  const id = nanoid();
  const now = new Date();
  await db.insert(lists).values({ id, userId, name: name.trim(), createdAt: now });
  const rows = await db.select().from(lists).where(eq(lists.id, id)).limit(1);
  return rows[0];
}

export async function getUserList(userId: string, listId: string) {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(lists)
    .where(and(eq(lists.id, listId), eq(lists.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteUserList(userId: string, listId: string): Promise<boolean> {
  await ensureDatabase();
  const list = await getUserList(userId, listId);
  if (!list) return false;
  await db.delete(lists).where(eq(lists.id, listId));
  return true;
}

export async function getListMovieIds(listId: string): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(listMovies)
    .where(eq(listMovies.listId, listId))
    .orderBy(listMovies.sortOrder);
  return rows.map((row) => row.movieId);
}

export async function addMovieToList(listId: string, movieId: number): Promise<void> {
  await ensureDatabase();
  const now = new Date();
  await db
    .insert(listMovies)
    .values({ listId, movieId, addedAt: now, sortOrder: 0 })
    .onConflictDoNothing();
}

export async function removeMovieFromList(listId: string, movieId: number): Promise<void> {
  await ensureDatabase();
  await db.delete(listMovies).where(and(eq(listMovies.listId, listId), eq(listMovies.movieId, movieId)));
}

export async function getPinnedDirectors(userId: string) {
  await ensureDatabase();
  return db
    .select()
    .from(userPinnedDirectors)
    .where(eq(userPinnedDirectors.userId, userId))
    .orderBy(userPinnedDirectors.personName);
}

export async function pinDirector(userId: string, personId: number, personName: string): Promise<void> {
  await ensureDatabase();
  await db
    .insert(userPinnedDirectors)
    .values({ userId, personId, personName, pinnedAt: new Date() })
    .onConflictDoNothing();
}

export async function unpinDirector(userId: string, personId: number): Promise<void> {
  await ensureDatabase();
  await db
    .delete(userPinnedDirectors)
    .where(and(eq(userPinnedDirectors.userId, userId), eq(userPinnedDirectors.personId, personId)));
}

export async function getBestPictureYears(): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .selectDistinct({ year: bestPictureNominees.year })
    .from(bestPictureNominees)
    .orderBy(desc(bestPictureNominees.year));
  return rows.map((row) => row.year);
}

export async function getBestPictureNomineesForYear(year: number) {
  await ensureDatabase();
  return db
    .select()
    .from(bestPictureNominees)
    .where(eq(bestPictureNominees.year, year))
    .orderBy(bestPictureNominees.sortOrder);
}

/** Starter directors users can pin quickly. */
export const FEATURED_DIRECTORS = [
  { id: 525, name: 'Christopher Nolan' },
  { id: 7467, name: 'David Fincher' },
  { id: 137427, name: 'Denis Villeneuve' },
  { id: 5655, name: 'Wes Anderson' },
] as const;
