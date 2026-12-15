import type { APIRoute } from 'astro';
import { posterUrl, searchMovies, searchPeople, yearFromDate, type MovieSummary, type PersonSearchResult } from '../../../lib/tmdb';

type Suggestion = {
  id: number;
  title: string;
  detail: string;
  image: string | null;
  href: string;
};

type SuggestPayload = {
  query: string;
  movies: Suggestion[];
  directors: Suggestion[];
  actors: Suggestion[];
};

const KINDS = new Set(['all', 'movies', 'directors', 'actors']);
const cache = new Map<string, { at: number; payload: SuggestPayload }>();
const CACHE_MS = 60_000;
const CACHE_MAX = 80;

function empty(query: string): SuggestPayload {
  return { query, movies: [], directors: [], actors: [] };
}

function remember(key: string, payload: SuggestPayload): SuggestPayload {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), payload });
  return payload;
}

function rankMovies(movies: MovieSummary[], query: string): MovieSummary[] {
  const needle = query.toLowerCase();
  return movies
    .map((movie, index) => {
      const title = movie.title.toLowerCase();
      const word = title.split(/[\s-]+/).some((part) => part.startsWith(needle));
      const closeness = word ? 2 : title.includes(needle) ? 1 : 0;
      return { movie, score: closeness * 1_000_000 + movie.popularity - index * 0.001 };
    })
    .sort((a, b) => b.score - a.score)
    .map((item) => item.movie);
}

function movieSuggestion(movie: { id: number; title: string; release_date: string; poster_path: string | null }): Suggestion {
  return {
    id: movie.id,
    title: movie.title,
    detail: yearFromDate(movie.release_date) ?? '',
    image: posterUrl(movie.poster_path, 'w92'),
    href: `/movie/${movie.id}`,
  };
}

function personSuggestion(person: PersonSearchResult, href: string): Suggestion {
  return {
    id: person.id,
    title: person.name,
    detail: person.knownFor.join(', '),
    image: posterUrl(person.profile_path, 'w92'),
    href,
  };
}

export const GET: APIRoute = async ({ url }) => {
  const query = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const kind = url.searchParams.get('kind') ?? 'all';
  if (!KINDS.has(kind)) {
    return Response.json({ error: 'Unknown search' }, { status: 400 });
  }
  if (query.length < 2) {
    return Response.json(empty(query));
  }

  const key = `${kind}\n${query.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return Response.json(cached.payload, { headers: { 'Cache-Control': 'private, max-age=30' } });
  }

  try {
    const wantMovies = kind === 'all' || kind === 'movies';
    const wantPeople = kind !== 'movies';
    const [movieData, people] = await Promise.all([
      wantMovies ? searchMovies(query) : Promise.resolve(null),
      wantPeople ? searchPeople(query, 80) : Promise.resolve([]),
    ]);

    const movieLimit = kind === 'movies' ? 8 : 5;
    const personLimit = kind === 'all' ? 4 : 8;
    const movies = rankMovies(movieData?.results ?? [], query).slice(0, movieLimit).map(movieSuggestion);
    const directors = people
      .filter((person) => person.knownForDepartment === 'Directing')
      .slice(0, kind === 'actors' ? 0 : personLimit)
      .map((person) => personSuggestion(person, `/lists/directors/${person.id}`));
    const actors = people
      .filter((person) => person.knownForDepartment === 'Acting')
      .slice(0, kind === 'directors' ? 0 : personLimit)
      .map((person) => personSuggestion(person, `/lists/actors/${person.id}`));

    const payload = remember(key, {
      query,
      movies,
      directors: kind === 'actors' ? [] : directors,
      actors: kind === 'directors' ? [] : actors,
    });
    return Response.json(payload, { headers: { 'Cache-Control': 'private, max-age=30' } });
  } catch {
    return Response.json(empty(query));
  }
};
