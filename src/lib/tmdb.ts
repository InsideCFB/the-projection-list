import { TMDB_READ_ACCESS_TOKEN } from 'astro:env/server';

const API_BASE = 'https://api.themoviedb.org/3';
export const IMAGE_BASE = 'https://image.tmdb.org/t/p';

export type MovieSummary = {
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  vote_count: number;
  popularity: number;
};

export type MovieDetails = MovieSummary & {
  runtime: number | null;
  genres: { id: number; name: string }[];
  tagline: string | null;
  status: string;
};

type PaginatedMovies = {
  results: MovieSummary[];
  page: number;
  total_pages: number;
  total_results: number;
};

async function tmdbFetch<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TMDB_READ_ACCESS_TOKEN}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`TMDB request failed (${response.status}): ${path}`);
  }

  return response.json() as Promise<T>;
}

export function posterUrl(
  path: string | null,
  size: 'w342' | 'w500' | 'w780' | 'w1280' | 'original' = 'w500',
): string | null {
  if (!path) return null;
  return `${IMAGE_BASE}/${size}${path}`;
}

export function yearFromDate(date: string): string | null {
  if (!date) return null;
  return date.slice(0, 4);
}

export function formatRuntime(minutes: number | null): string | null {
  if (!minutes) return null;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins}m`;
  return `${hours}h ${mins}m`;
}

export async function getPopularMovies(page = '1'): Promise<PaginatedMovies> {
  return tmdbFetch<PaginatedMovies>('/movie/popular', { page });
}

export async function getNowPlayingMovies(page = '1'): Promise<PaginatedMovies> {
  return tmdbFetch<PaginatedMovies>('/movie/now_playing', { page });
}

export async function searchMovies(query: string, page = '1'): Promise<PaginatedMovies> {
  return tmdbFetch<PaginatedMovies>('/search/movie', { query, page, include_adult: 'false' });
}

export async function fetchMovieDetails(id: number): Promise<MovieDetails> {
  return tmdbFetch<MovieDetails>(`/movie/${id}`);
}

type ChangesPage = {
  results: { id: number }[];
  page: number;
  total_pages: number;
};

/** TMDB-wide IDs that changed between two YYYY-MM-DD dates (inclusive, max 14 days). */
export async function getMovieChangeIds(startDate: string, endDate: string): Promise<number[]> {
  const ids: number[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    const data = await tmdbFetch<ChangesPage>('/movie/changes', {
      start_date: startDate,
      end_date: endDate,
      page: String(page),
    });
    ids.push(...data.results.map((row) => row.id));
    totalPages = data.total_pages;
    page += 1;
  }

  return ids;
}

export type PersonSummary = {
  id: number;
  name: string;
  profile_path: string | null;
};

export type DirectedMovie = MovieSummary & {
  credit_id: string;
};

type PersonMovieCredits = {
  cast: MovieSummary[];
  crew: (MovieSummary & { job: string; department: string; credit_id: string })[];
};

export async function getPerson(id: number): Promise<PersonSummary & { biography: string }> {
  return tmdbFetch(`/person/${id}`);
}

export async function getPersonDirectedMovies(personId: number): Promise<DirectedMovie[]> {
  const credits = await tmdbFetch<PersonMovieCredits>(`/person/${personId}/movie_credits`);
  return credits.crew
    .filter((credit) => credit.job === 'Director')
    .map((credit) => ({
      id: credit.id,
      title: credit.title,
      overview: credit.overview,
      poster_path: credit.poster_path,
      backdrop_path: credit.backdrop_path,
      release_date: credit.release_date,
      vote_average: credit.vote_average,
      vote_count: credit.vote_count,
      popularity: credit.popularity,
      credit_id: credit.credit_id,
    }))
    .sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));
}

export async function searchPeople(query: string): Promise<PersonSummary[]> {
  const data = await tmdbFetch<{ results: PersonSummary[] }>('/search/person', {
    query,
    include_adult: 'false',
  });
  return data.results;
}

type DiscoverOptions = {
  region?: string;
  minVoteCount?: number;
  maxPages?: number;
  /** Wide theatrical US releases (better pool for major-release filtering). */
  wideTheatrical?: boolean;
};

export async function getMoviesReleasingBetween(
  startDate: string,
  endDate: string,
  options: DiscoverOptions = {},
): Promise<MovieSummary[]> {
  const region = options.region ?? 'US';
  const minVoteCount = options.minVoteCount ?? 1;
  const maxPages = options.maxPages ?? 20;
  const wideTheatrical = options.wideTheatrical ?? false;

  const movies: MovieSummary[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= maxPages) {
    const params: Record<string, string> = {
      region,
      sort_by: wideTheatrical ? 'popularity.desc' : 'primary_release_date.asc',
      include_adult: 'false',
      'vote_count.gte': String(minVoteCount),
      page: String(page),
    };

    if (wideTheatrical) {
      params['release_date.gte'] = startDate;
      params['release_date.lte'] = endDate;
      params.with_release_type = '3';
    } else {
      params['primary_release_date.gte'] = startDate;
      params['primary_release_date.lte'] = endDate;
    }

    const data = await tmdbFetch<PaginatedMovies>('/discover/movie', params);

    movies.push(...data.results.filter((movie) => movie.release_date));
    totalPages = data.total_pages;
    page += 1;
  }

  const seen = new Set<number>();
  return movies.filter((movie) => {
    if (seen.has(movie.id)) return false;
    seen.add(movie.id);
    return true;
  });
}
