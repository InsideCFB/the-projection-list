import { and, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userMovieStates } from './db/schema';
import { discoverFamiliarMovies, posterUrl, yearFromDate, type MovieSummary } from './tmdb';

export type SwipeCard = {
  id: number;
  title: string;
  year: string | null;
  poster: string | null;
};

const yearCache = new Map<string, { at: number; movies: MovieSummary[] }>();
const CACHE_MS = 10 * 60 * 1000;

function randomInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/** Mostly 1980 and later. Older decades show up, but only as a small share. */
function pickYear(now = new Date()): { year: number; votes: number } {
  const latest = now.getFullYear();
  const roll = Math.random();
  if (roll < 0.78) return { year: randomInt(1980, latest), votes: 500 };
  if (roll < 0.95) return { year: randomInt(1965, 1979), votes: 1000 };
  return { year: randomInt(1946, 1964), votes: 2000 };
}

async function familiarMovies(year: number, votes: number): Promise<MovieSummary[]> {
  const key = `${year}:${votes}`;
  const cached = yearCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.movies;
  const movies = await discoverFamiliarMovies(year, votes);
  yearCache.set(key, { at: Date.now(), movies });
  return movies;
}

export async function nextSwipeMovie(userId: string, skip: number[]): Promise<SwipeCard | null> {
  await ensureDatabase();
  const seenRows = await db
    .select({ movieId: userMovieStates.movieId })
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'seen')));
  const blocked = new Set<number>([...seenRows.map((row) => row.movieId), ...skip]);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { year, votes } = pickYear();
    const movies = await familiarMovies(year, votes);
    const choices = movies.filter((movie) => !blocked.has(movie.id));
    if (choices.length === 0) continue;
    const movie = choices[randomInt(0, choices.length - 1)]!;
    return {
      id: movie.id,
      title: movie.title,
      year: yearFromDate(movie.release_date),
      poster: posterUrl(movie.poster_path, 'w500'),
    };
  }

  return null;
}
