import { and, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db, ensureDatabase } from './db';
import { userMovieEntries } from './db/schema';

export type MovieLog = {
  id: string;
  movieId: number;
  watchedOn: string | null;
  rating: number | null;
  body: string;
  rewatch: boolean;
  createdAt: Date;
};

const MAX_REVIEW_LENGTH = 4000;

function localDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function parseWatchDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return value;
}

export function parseRating(value: string): number | null {
  if (!value) return null;
  const rating = Number(value);
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return null;
  return rating;
}

export async function getMovieLogs(userId: string, movieId: number): Promise<MovieLog[]> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(userMovieEntries)
    .where(and(eq(userMovieEntries.userId, userId), eq(userMovieEntries.movieId, movieId)));

  return rows
    .map((row) => ({
      id: row.id,
      movieId: row.movieId,
      watchedOn: row.watchedOn,
      rating: row.rating,
      body: row.body,
      rewatch: row.rewatch,
      createdAt: row.createdAt,
    }))
    .sort((a, b) => {
      const aKey = a.watchedOn ?? localDay(a.createdAt);
      const bKey = b.watchedOn ?? localDay(b.createdAt);
      return bKey.localeCompare(aKey) || b.createdAt.getTime() - a.createdAt.getTime();
    });
}

export async function addMovieLog(
  userId: string,
  movieId: number,
  input: {
    watchedOn: string | null;
    rating: number | null;
    body: string;
    rewatch?: boolean;
    importSource?: string | null;
  },
): Promise<void> {
  const body = input.body.trim().slice(0, MAX_REVIEW_LENGTH);
  if (!input.watchedOn && input.rating === null && !body) return;
  await ensureDatabase();
  await db.insert(userMovieEntries).values({
    id: nanoid(),
    userId,
    movieId,
    watchedOn: input.watchedOn,
    rating: input.rating,
    body,
    rewatch: input.rewatch === true,
    importSource: input.importSource ?? null,
    createdAt: new Date(),
  });
}

export async function updateMovieLog(
  userId: string,
  movieId: number,
  entryId: string,
  input: {
    watchedOn: string | null;
    rating: number | null;
    body: string;
    rewatch?: boolean;
  },
): Promise<void> {
  const body = input.body.trim().slice(0, MAX_REVIEW_LENGTH);
  if (!input.watchedOn && input.rating === null && !body) return;
  await ensureDatabase();
  await db
    .update(userMovieEntries)
    .set({
      watchedOn: input.watchedOn,
      rating: input.rating,
      body,
      rewatch: input.rewatch === true,
    })
    .where(
      and(
        eq(userMovieEntries.id, entryId),
        eq(userMovieEntries.userId, userId),
        eq(userMovieEntries.movieId, movieId),
      ),
    );
}

export async function deleteMovieLog(userId: string, movieId: number, entryId: string): Promise<void> {
  await ensureDatabase();
  await db
    .delete(userMovieEntries)
    .where(
      and(
        eq(userMovieEntries.id, entryId),
        eq(userMovieEntries.userId, userId),
        eq(userMovieEntries.movieId, movieId),
      ),
    );
}
