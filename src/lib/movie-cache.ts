import { inArray } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { movies, type MovieRow } from './db/schema';
import {
  fetchMovieDetails,
  type MovieDetails,
  type MovieSummary,
} from './tmdb';

const DETAILS_STALE_MS = 14 * 24 * 60 * 60 * 1000;

function parseGenres(json: string): { id: number; name: string }[] {
  try {
    const parsed = JSON.parse(json) as { id: number; name: string }[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function movieRowToDetails(row: MovieRow): MovieDetails {
  return {
    id: row.id,
    title: row.title,
    overview: row.overview,
    poster_path: row.posterPath,
    backdrop_path: row.backdropPath,
    release_date: row.releaseDate,
    vote_average: row.voteAverage,
    vote_count: row.voteCount,
    popularity: row.popularity,
    runtime: row.runtime,
    genres: parseGenres(row.genresJson),
    tagline: row.tagline,
    status: row.tmdbStatus,
  };
}

function detailsValues(movie: MovieDetails, refreshedAt: Date) {
  return {
    id: movie.id,
    title: movie.title,
    overview: movie.overview ?? '',
    posterPath: movie.poster_path,
    backdropPath: movie.backdrop_path,
    releaseDate: movie.release_date ?? '',
    voteAverage: movie.vote_average ?? 0,
    voteCount: movie.vote_count ?? 0,
    popularity: movie.popularity ?? 0,
    runtime: movie.runtime,
    genresJson: JSON.stringify(movie.genres ?? []),
    tagline: movie.tagline,
    tmdbStatus: movie.status ?? '',
    lastRefreshed: refreshedAt,
  };
}

function summaryValues(movie: MovieSummary) {
  return {
    id: movie.id,
    title: movie.title,
    overview: movie.overview ?? '',
    posterPath: movie.poster_path,
    backdropPath: movie.backdrop_path,
    releaseDate: movie.release_date ?? '',
    voteAverage: movie.vote_average ?? 0,
    voteCount: movie.vote_count ?? 0,
    popularity: movie.popularity ?? 0,
  };
}

function hasFullDetails(row: MovieRow): boolean {
  return row.lastRefreshed != null && row.runtime != null;
}

function isStale(row: MovieRow): boolean {
  if (!row.lastRefreshed) return true;
  return Date.now() - row.lastRefreshed.getTime() > DETAILS_STALE_MS;
}

export async function getCachedMovie(id: number): Promise<MovieRow | null> {
  await ensureDatabase();
  const rows = await db.select().from(movies).where(inArray(movies.id, [id])).limit(1);
  return rows[0] ?? null;
}

export async function getCachedMovies(ids: number[]): Promise<Map<number, MovieRow>> {
  await ensureDatabase();
  if (ids.length === 0) return new Map();
  const rows = await db.select().from(movies).where(inArray(movies.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function cacheMovieDetails(movie: MovieDetails): Promise<void> {
  await ensureDatabase();
  const values = detailsValues(movie, new Date());
  await db
    .insert(movies)
    .values(values)
    .onConflictDoUpdate({
      target: movies.id,
      set: {
        title: values.title,
        overview: values.overview,
        posterPath: values.posterPath,
        backdropPath: values.backdropPath,
        releaseDate: values.releaseDate,
        voteAverage: values.voteAverage,
        voteCount: values.voteCount,
        popularity: values.popularity,
        runtime: values.runtime,
        genresJson: values.genresJson,
        tagline: values.tagline,
        tmdbStatus: values.tmdbStatus,
        lastRefreshed: values.lastRefreshed,
      },
    });
}

export async function cacheMovieSummaries(summaries: MovieSummary[]): Promise<void> {
  await ensureDatabase();
  if (summaries.length === 0) return;

  for (const movie of summaries) {
    const values = summaryValues(movie);
    await db
      .insert(movies)
      .values(values)
      .onConflictDoUpdate({
        target: movies.id,
        set: {
          title: values.title,
          overview: values.overview,
          posterPath: values.posterPath,
          backdropPath: values.backdropPath,
          releaseDate: values.releaseDate,
          voteAverage: values.voteAverage,
          voteCount: values.voteCount,
          popularity: values.popularity,
        },
      });
  }
}

export async function getMovie(id: number): Promise<MovieDetails> {
  const cached = await getCachedMovie(id);
  if (cached && hasFullDetails(cached) && !isStale(cached)) {
    return movieRowToDetails(cached);
  }

  const fresh = await fetchMovieDetails(id);
  await cacheMovieDetails(fresh);
  return fresh;
}

export async function getMoviesByIds(ids: number[]): Promise<MovieDetails[]> {
  const unique = [...new Set(ids)];
  const cached = await getCachedMovies(unique);
  const missing = unique.filter((id) => !cached.has(id));

  if (missing.length > 0) {
    await Promise.all(
      missing.map(async (id) => {
        try {
          const fresh = await fetchMovieDetails(id);
          await cacheMovieDetails(fresh);
        } catch {
          /* TMDB miss — skip */
        }
      }),
    );
  }

  const latest = missing.length > 0 ? await getCachedMovies(unique) : cached;

  return ids
    .map((id) => {
      const row = latest.get(id);
      return row ? movieRowToDetails(row) : null;
    })
    .filter((movie): movie is MovieDetails => movie !== null);
}
