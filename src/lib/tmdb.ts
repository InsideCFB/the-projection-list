import { TMDB_READ_ACCESS_TOKEN } from 'astro:env/server';
import { readTmdbCache, writeTmdbCache, writeTmdbCacheMany } from './movie-cache';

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

const DAY = 24 * 60 * 60 * 1000;
const HOME_TTL = 6 * 60 * 60 * 1000;
const MOVIE_TTL = 30 * DAY;
const FILMOGRAPHY_TTL = 14 * DAY;

function ageMs(fetchedAt: Date): number {
  return Date.now() - fetchedAt.getTime();
}

function parsePayload<T>(payload: string): T | null {
  try {
    return JSON.parse(payload) as T;
  } catch {
    return null;
  }
}

/** Bump when a saved movie must be fetched again. 1 let the calendar overwrite release years. */
const MOVIE_CACHE_REVISION = 2;

type StoredMovie = MovieDetails & { cacheRevision?: number };

function movieIsFresh(
  movie: { release_date?: string; cacheRevision?: number },
  fetchedAt: Date,
  revisioned = false,
): boolean {
  if (revisioned && movie.cacheRevision !== MOVIE_CACHE_REVISION) return false;
  const today = new Date().toISOString().slice(0, 10);
  const ttl = !movie.release_date || movie.release_date >= today ? DAY : MOVIE_TTL;
  return ageMs(fetchedAt) < ttl;
}

function asMovieDetails(movie: MovieSummary & Partial<MovieDetails>): StoredMovie {
  return {
    id: movie.id,
    title: movie.title,
    overview: movie.overview ?? '',
    poster_path: movie.poster_path ?? null,
    backdrop_path: movie.backdrop_path ?? null,
    release_date: movie.release_date ?? '',
    vote_average: movie.vote_average ?? 0,
    vote_count: movie.vote_count ?? 0,
    popularity: movie.popularity ?? 0,
    runtime: movie.runtime ?? null,
    genres: movie.genres ?? [],
    tagline: movie.tagline ?? null,
    status: movie.status ?? '',
    cacheRevision: MOVIE_CACHE_REVISION,
  };
}

async function readFresh<T>(bucket: string, key: string, ttl: number): Promise<T | null> {
  const stored = await readTmdbCache(bucket, key);
  if (!stored || ageMs(stored.fetchedAt) >= ttl) return null;
  return parsePayload<T>(stored.payload);
}

async function remember(bucket: string, key: string, value: unknown): Promise<void> {
  try {
    await writeTmdbCache(bucket, key, JSON.stringify(value));
  } catch {
    // A failed save still leaves the page usable. The next visit tries again.
  }
}

async function rememberMovies(movies: Array<MovieSummary & Partial<MovieDetails>>): Promise<void> {
  if (movies.length === 0) return;
  try {
    await writeTmdbCacheMany(
      'movie',
      movies.map((movie) => ({ key: String(movie.id), payload: JSON.stringify(asMovieDetails(movie)) })),
    );
  } catch {
    // Same as remember: showing the movies matters more than saving them this time.
  }
}

export function posterUrl(
  path: string | null,
  size: 'w92' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original' = 'w500',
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

export async function getNowPlayingMovies(page = '1'): Promise<PaginatedMovies> {
  if (page === '1') {
    const stored = await readFresh<PaginatedMovies>('home', 'now-playing', HOME_TTL);
    if (stored) return stored;
  }
  const data = await tmdbFetch<PaginatedMovies>('/movie/now_playing', { page, region: 'US' });
  await rememberMovies(data.results);
  if (page === '1') await remember('home', 'now-playing', data);
  return data;
}

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Notable wide US theatrical openings over the next few months, soonest first. */
export async function getUpcomingTheatricalMovies(limit = 8): Promise<MovieSummary[]> {
  const start = new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + 120);
  const today = isoDate(start);
  const stored = await readFresh<MovieSummary[]>('home', `upcoming:${limit}`, HOME_TTL);
  if (stored) return stored;

  const data = await tmdbFetch<PaginatedMovies>('/discover/movie', {
    region: 'US',
    sort_by: 'popularity.desc',
    include_adult: 'false',
    'release_date.gte': today,
    'release_date.lte': isoDate(end),
    with_release_type: '3',
    page: '1',
  });

  const picked = data.results
    .filter((movie) => movie.release_date >= today && (movie.vote_count >= 20 || movie.popularity >= 10))
    .sort((a, b) => a.release_date.localeCompare(b.release_date))
    .slice(0, limit);
  await rememberMovies(picked);
  await remember('home', `upcoming:${limit}`, picked);
  return picked;
}

export async function searchMovies(query: string, page = '1', year?: string): Promise<PaginatedMovies> {
  const params: Record<string, string> = { query, page, include_adult: 'false' };
  if (year) params.year = year;
  const data = await tmdbFetch<PaginatedMovies>('/search/movie', params);
  await rememberMovies(data.results);
  return data;
}

export async function getMovie(id: number): Promise<MovieDetails> {
  const stored = await readTmdbCache('movie', String(id));
  const saved = stored ? parsePayload<StoredMovie>(stored.payload) : null;
  if (saved && stored && movieIsFresh(saved, stored.fetchedAt, true)) return asMovieDetails(saved);
  try {
    const movie = await tmdbFetch<MovieDetails>(`/movie/${id}`);
    await rememberMovies([movie]);
    return movie;
  } catch (error) {
    if (saved) return asMovieDetails(saved);
    throw error;
  }
}

export type MovieVideo = {
  id: string;
  name: string;
  type: 'Trailer' | 'Teaser' | 'Clip';
  url: string;
  thumbnail: string;
  publishedAt: string;
};

export type MovieCredit = {
  id: number;
  name: string;
  role: string;
  profilePath: string | null;
  link: 'director' | 'actor' | null;
};

export type MovieCrewGroup = {
  label: string;
  people: MovieCredit[];
};

export type MoviePage = MovieDetails & {
  crew: MovieCrewGroup[];
  cast: MovieCredit[];
  studios: string[];
  countries: string[];
  /** Official YouTube trailer chosen for the top-of-page link. */
  trailer: MovieVideo | null;
  videos: {
    trailers: MovieVideo[];
    teasers: MovieVideo[];
    clips: MovieVideo[];
  };
};

type TmdbVideo = {
  id?: string;
  key?: string;
  name?: string;
  site?: string;
  type?: string;
  official?: boolean;
  iso_639_1?: string | null;
  published_at?: string;
};

type MoviePageResponse = MovieDetails & {
  production_companies?: { name: string }[];
  production_countries?: { name: string }[];
  credits?: {
    cast: { id: number; name: string; character?: string; order?: number; profile_path?: string | null }[];
    crew: { id: number; name: string; job: string; profile_path?: string | null }[];
  };
  videos?: { results?: TmdbVideo[] };
};

function trailerScore(video: TmdbVideo): number {
  const name = video.name?.trim() ?? '';
  const lower = name.toLowerCase();
  let score = 100;
  if (video.official) score += 40;
  const language = video.iso_639_1 ?? '';
  if (language === 'en' || language === '') score += 20;
  if (/review|interview|oscar|bafta|anniversary|4k|blu-ray|black\s*&?\s*white|\bb&w\b|tv spot|press conference/i.test(lower)) {
    score -= 80;
  }
  if (/\bteaser\b/i.test(lower)) score -= 30;
  if (/^official trailer$/i.test(name)) score += 80;
  else if (/official trailer/i.test(lower)) score += 35;
  if (/main trailer/i.test(lower)) score += 45;
  if (/theatrical trailer/i.test(lower)) score += 25;
  if (/^trailer$/i.test(name)) score += 20;
  return score;
}

const REAL_TEASER_NAME = /\b(teaser|trailer|super bowl|big game|first look|reveal)\b/i;
const PROMO_TEASER_NAME =
  /\b(ticket|tickets|cinema|cinemas|theatre|theater|birthday|bestie|besties|promo|tv spot|short video|fancam|fan cam|video)\b|on sale|see it again|book your|don'?t forget|days to go|days away|now playing|^happy\b/i;

/** TMDB files ticket reminders and social clips as teasers. Keep titled teasers, plus the earliest plain ones. */
function keptTeasers(videos: MovieVideo[]): MovieVideo[] {
  const named: MovieVideo[] = [];
  const plain: MovieVideo[] = [];
  for (const video of videos) {
    if (REAL_TEASER_NAME.test(video.name)) {
      named.push(video);
      continue;
    }
    const promo = /[.!?…]/.test(video.name) || PROMO_TEASER_NAME.test(video.name) || video.name.trim().split(/\s+/).length > 5;
    if (!promo) plain.push(video);
  }
  plain.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  const seen = new Set<string>();
  return [...named, ...plain.slice(0, 2)]
    .filter((video) => (seen.has(video.url) ? false : seen.add(video.url)))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

function toMovieVideo(video: TmdbVideo, type: MovieVideo['type']): MovieVideo | null {
  const key = video.key?.trim();
  if (!key || video.site !== 'YouTube') return null;
  const id = encodeURIComponent(key);
  return {
    id: video.id || key,
    name: video.name?.trim() || type,
    type,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    publishedAt: video.published_at ?? '',
  };
}

function chooseMovieVideos(results: TmdbVideo[] | undefined): Pick<MoviePage, 'trailer' | 'videos'> {
  const seen = new Set<string>();
  const items: { raw: TmdbVideo; video: MovieVideo }[] = [];
  for (const raw of results ?? []) {
    if (raw.type !== 'Trailer' && raw.type !== 'Teaser' && raw.type !== 'Clip') continue;
    const video = toMovieVideo(raw, raw.type);
    if (!video || seen.has(video.url)) continue;
    seen.add(video.url);
    items.push({ raw, video });
  }

  let main: { raw: TmdbVideo; video: MovieVideo } | null = null;
  for (const item of items) {
    if (item.video.type !== 'Trailer') continue;
    if (!main) {
      main = item;
      continue;
    }
    const score = trailerScore(item.raw);
    const best = trailerScore(main.raw);
    const published = item.video.publishedAt || '9999';
    const bestPublished = main.video.publishedAt || '9999';
    if (score > best || (score === best && published < bestPublished)) main = item;
  }

  const byNewest = (a: MovieVideo, b: MovieVideo) => b.publishedAt.localeCompare(a.publishedAt);
  const rest = (type: MovieVideo['type']) =>
    items
      .filter((item) => item.video.type === type)
      .map((item) => item.video)
      .sort(byNewest);

  return {
    trailer: main?.video ?? null,
    videos: {
      trailers: rest('Trailer'),
      teasers: keptTeasers(rest('Teaser')),
      clips: rest('Clip'),
    },
  };
}

const CREW_SECTIONS: { label: string; jobs: string[]; limit: number }[] = [
  { label: 'Directed by', jobs: ['Director', 'Co-Director'], limit: 8 },
  {
    label: 'Writing',
    jobs: ['Writer', 'Screenplay', 'Story', 'Novel', 'Characters', 'Adaptation', 'Book', 'Theatre Play', 'Comic Book', 'Graphic Novel', 'Author', 'Original Story'],
    limit: 12,
  },
  { label: 'Produced by', jobs: ['Producer', 'Executive Producer'], limit: 12 },
  { label: 'Cinematography', jobs: ['Director of Photography'], limit: 6 },
  { label: 'Editing', jobs: ['Editor'], limit: 6 },
  { label: 'Music', jobs: ['Original Music Composer'], limit: 6 },
  { label: 'Production Design', jobs: ['Production Design'], limit: 6 },
  { label: 'Costume Design', jobs: ['Costume Design'], limit: 6 },
  { label: 'Casting', jobs: ['Casting'], limit: 6 },
];

function crewGroups(crew: NonNullable<MoviePageResponse['credits']>['crew']): MovieCrewGroup[] {
  const groups: MovieCrewGroup[] = [];
  for (const section of CREW_SECTIONS) {
    const people = new Map<number, MovieCredit & { jobs: string[] }>();
    for (const job of section.jobs) {
      for (const member of crew) {
        if (member.job !== job || !member.name) continue;
        const existing = people.get(member.id);
        if (existing) {
          if (!existing.jobs.includes(job)) existing.jobs.push(job);
          if (!existing.profilePath && member.profile_path) existing.profilePath = member.profile_path;
          continue;
        }
        people.set(member.id, {
          id: member.id,
          name: member.name,
          role: job,
          profilePath: member.profile_path ?? null,
          link: section.label === 'Directed by' ? 'director' : null,
          jobs: [job],
        });
      }
    }
    const list = [...people.values()].slice(0, section.limit);
    if (list.length === 0) continue;
    groups.push({
      label: section.label,
      people: list.map((person) => ({
        id: person.id,
        name: person.name,
        role: person.jobs.join(', '),
        profilePath: person.profilePath,
        link: person.link,
      })),
    });
  }
  return groups;
}

export async function getMoviePage(id: number): Promise<MoviePage> {
  const stored = await readTmdbCache('movie-page', String(id));
  const saved = stored ? parsePayload<MoviePage>(stored.payload) : null;
  if (saved && stored && movieIsFresh(saved, stored.fetchedAt)) return saved;

  try {
    const page = await fetchMoviePage(id);
    await rememberMovies([page]);
    await remember('movie-page', String(id), page);
    return page;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

async function fetchMoviePage(id: number): Promise<MoviePage> {
  const movie = await tmdbFetch<MoviePageResponse>(`/movie/${id}`, {
    append_to_response: 'credits,videos',
    include_video_language: 'en,null',
  });

  const cast = (movie.credits?.cast ?? [])
    .filter((member) => member.name && !/^(self|himself|herself)\b/i.test(member.character ?? ''))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .slice(0, 24)
    .map((member) => ({
      id: member.id,
      name: member.name,
      role: member.character?.trim() ?? '',
      profilePath: member.profile_path ?? null,
      link: 'actor' as const,
    }));

  return {
    ...movie,
    crew: crewGroups(movie.credits?.crew ?? []),
    cast,
    studios: (movie.production_companies ?? []).map((company) => company.name).filter(Boolean),
    countries: (movie.production_countries ?? []).map((country) => country.name).filter(Boolean),
    ...chooseMovieVideos(movie.videos?.results),
  };
}

export type WatchOffer = {
  providerId: number;
  name: string;
  logoUrl: string | null;
};

export type WatchOffers = {
  region: string;
  link: string | null;
  /** Upcoming or current US theatrical run. Null once that window has passed. */
  theaters: string | null;
  stream: WatchOffer[];
  rent: WatchOffer[];
  buy: WatchOffer[];
};

type WatchProvider = {
  logo_path: string | null;
  provider_id: number;
  provider_name: string;
  display_priority?: number;
};

type WatchProviderResponse = {
  results: Record<
    string,
    {
      link?: string;
      flatrate?: WatchProvider[];
      rent?: WatchProvider[];
      buy?: WatchProvider[];
    }
  >;
};

type ReleaseDatesResponse = {
  results: {
    iso_3166_1: string;
    release_dates: { type: number; release_date: string }[];
  }[];
};

const WIDE_THEATRICAL = 3;
const LIMITED_THEATRICAL = 2;
const THEATRICAL_DAYS = 42;

function todayInUS(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatTheaterDate(isoDate: string, today: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const label = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return isoDate.slice(0, 4) === today.slice(0, 4) ? label : `${label}, ${year}`;
}

function theatricalLabel(
  releases: ReleaseDatesResponse['results'][number]['release_dates'],
  today: string,
): string | null {
  const pick = (type: number): 'upcoming' | 'current' | null => {
    const dates = releases
      .filter((release) => release.type === type && release.release_date)
      .map((release) => release.release_date.slice(0, 10))
      .sort();
    if (dates.some((date) => date <= today && today <= addDays(date, THEATRICAL_DAYS))) return 'current';
    if (dates.some((date) => date > today)) return 'upcoming';
    return null;
  };

  const wide = pick(WIDE_THEATRICAL);
  const limited = pick(LIMITED_THEATRICAL);
  const phase = wide ?? limited;
  if (!phase) return null;

  const type = wide ? WIDE_THEATRICAL : LIMITED_THEATRICAL;
  const dates = releases
    .filter((release) => release.type === type && release.release_date)
    .map((release) => release.release_date.slice(0, 10))
    .sort();
  const date =
    phase === 'current'
      ? [...dates].reverse().find((item) => item <= today && today <= addDays(item, THEATRICAL_DAYS))
      : dates.find((item) => item > today);
  if (!date) return null;

  if (phase === 'current') return wide ? 'In theaters' : 'In theaters · Limited';
  const when = formatTheaterDate(date, today);
  return wide ? `Opens ${when}` : `Limited release ${when}`;
}

function mapWatchOffers(providers: WatchProvider[] | undefined): WatchOffer[] {
  const seen = new Set<number>();
  return [...(providers ?? [])]
    .sort((a, b) => (a.display_priority ?? 0) - (b.display_priority ?? 0))
    .filter((provider) => {
      if (seen.has(provider.provider_id)) return false;
      seen.add(provider.provider_id);
      return Boolean(provider.provider_name);
    })
    .map((provider) => ({
      providerId: provider.provider_id,
      name: provider.provider_name,
      logoUrl: provider.logo_path ? `${IMAGE_BASE}/w92${provider.logo_path}` : null,
    }));
}

export async function getMovieWatchProviders(movieId: number, region: string): Promise<WatchOffers> {
  const [data, releases] = await Promise.all([
    tmdbFetch<WatchProviderResponse>(`/movie/${movieId}/watch/providers`),
    tmdbFetch<ReleaseDatesResponse>(`/movie/${movieId}/release_dates`),
  ]);
  const country = data.results[region];
  const countryReleases = releases.results.find((entry) => entry.iso_3166_1 === region)?.release_dates ?? [];
  return {
    region,
    link: country?.link ?? null,
    theaters: theatricalLabel(countryReleases, todayInUS()),
    stream: mapWatchOffers(country?.flatrate),
    rent: mapWatchOffers(country?.rent),
    buy: mapWatchOffers(country?.buy),
  };
}

export type PersonSummary = {
  id: number;
  name: string;
  profile_path: string | null;
};

export type PersonSearchResult = PersonSummary & {
  knownForDepartment: string | null;
  knownFor: string[];
};

export type CreditMovie = MovieSummary & {
  credit_id: string;
};

type PersonCredit = MovieSummary & {
  job?: string;
  department?: string;
  credit_id: string;
  video?: boolean;
  character?: string;
};

type PersonMovieCredits = {
  cast: PersonCredit[];
  crew: PersonCredit[];
};

/** Feature films, not shorts. TMDB also files short-film anthologies as movies. */
const MIN_FEATURE_RUNTIME = 60;
const TV_MOVIE_GENRE_ID = 10770;
const FILMOGRAPHY_CACHE_MS = 60 * 60 * 1000;

const directedMoviesCache = new Map<number, { at: number; movies: CreditMovie[] }>();
const actingMoviesCache = new Map<number, { at: number; movies: CreditMovie[] }>();
const profilePathCache = new Map<number, string | null>();
const creditsCache = new Map<number, { at: number; credits: PersonMovieCredits }>();
const creditsInflight = new Map<number, Promise<PersonMovieCredits>>();
const featureIdCache = new Map<string, { at: number; ids: Set<number> }>();

export async function getPerson(id: number): Promise<PersonSummary & { biography: string }> {
  return tmdbFetch(`/person/${id}`);
}

export async function getProfilePaths(personIds: number[]): Promise<Map<number, string | null>> {
  const unique = [...new Set(personIds)];
  const entries = await Promise.all(
    unique.map(async (id) => {
      if (profilePathCache.has(id)) return [id, profilePathCache.get(id) ?? null] as const;
      try {
        const person = await getPerson(id);
        profilePathCache.set(id, person.profile_path);
        return [id, person.profile_path] as const;
      } catch {
        return [id, null] as const;
      }
    }),
  );
  return new Map(entries);
}

function toCreditMovie(credit: PersonCredit): CreditMovie {
  return {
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
  };
}

function isNonPerformance(character: string | undefined): boolean {
  const value = (character ?? '').trim();
  if (!value) return true;
  return /^(self|himself|herself)\b/i.test(value) || /archive footage/i.test(value);
}

async function getPersonMovieCredits(personId: number): Promise<PersonMovieCredits> {
  const cached = creditsCache.get(personId);
  if (cached && Date.now() - cached.at < FILMOGRAPHY_CACHE_MS) return cached.credits;

  const existing = creditsInflight.get(personId);
  if (existing) return existing;

  const pending = tmdbFetch<PersonMovieCredits>(`/person/${personId}/movie_credits`)
    .then((credits) => {
      creditsCache.set(personId, { at: Date.now(), credits });
      creditsInflight.delete(personId);
      return credits;
    })
    .catch((error: unknown) => {
      creditsInflight.delete(personId);
      throw error;
    });
  creditsInflight.set(personId, pending);
  return pending;
}

/** Feature-length movies for this person, without asking about each title one by one. */
async function discoverFeatureIds(personId: number, role: 'cast' | 'crew'): Promise<Set<number>> {
  const cacheKey = `${role}:${personId}`;
  const cached = featureIdCache.get(cacheKey);
  if (cached && Date.now() - cached.at < FILMOGRAPHY_CACHE_MS) return cached.ids;

  const params: Record<string, string> = {
    [role === 'cast' ? 'with_cast' : 'with_crew']: String(personId),
    'with_runtime.gte': String(MIN_FEATURE_RUNTIME),
    without_genres: String(TV_MOVIE_GENRE_ID),
    include_adult: 'true',
    sort_by: 'primary_release_date.desc',
  };
  const first = await tmdbFetch<PaginatedMovies>('/discover/movie', { ...params, page: '1' });
  const totalPages = Math.min(Math.max(first.total_pages || 1, 1), 15);
  const rest =
    totalPages > 1
      ? await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) =>
            tmdbFetch<PaginatedMovies>('/discover/movie', { ...params, page: String(index + 2) }),
          ),
        )
      : [];
  const ids = new Set([first, ...rest].flatMap((page) => page.results.map((movie) => movie.id)));
  featureIdCache.set(cacheKey, { at: Date.now(), ids });
  return ids;
}

function selectCreditMovies(credits: PersonCredit[], featureIds: Set<number>, acting = false): CreditMovie[] {
  const unique = new Map<number, PersonCredit>();
  for (const credit of credits) {
    if (credit.video) continue;
    if (acting && isNonPerformance(credit.character)) continue;
    if (!featureIds.has(credit.id)) continue;
    if (!unique.has(credit.id)) unique.set(credit.id, credit);
  }

  const movies = [...unique.values()].map(toCreditMovie);
  movies.sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));
  return movies;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Upcoming features can be added after a filmography was saved. Check the newest page, not the whole career. */
async function discoverUpcomingIds(personId: number, role: 'cast' | 'crew'): Promise<Set<number>> {
  const page = await tmdbFetch<PaginatedMovies>('/discover/movie', {
    [role === 'cast' ? 'with_cast' : 'with_crew']: String(personId),
    'with_runtime.gte': String(MIN_FEATURE_RUNTIME),
    without_genres: String(TV_MOVIE_GENRE_ID),
    'primary_release_date.gte': todayIso(),
    include_adult: 'true',
    sort_by: 'primary_release_date.asc',
    page: '1',
  });
  return new Set(page.results.map((movie) => movie.id));
}

async function withUpcoming(
  movies: CreditMovie[],
  personId: number,
  role: 'cast' | 'crew',
): Promise<CreditMovie[]> {
  try {
    const [credits, upcomingIds] = await Promise.all([
      getPersonMovieCredits(personId),
      discoverUpcomingIds(personId, role),
    ]);
    const pool = role === 'cast' ? credits.cast : credits.crew.filter((credit) => credit.job === 'Director');
    const additions = selectCreditMovies(pool, upcomingIds, role === 'cast');
    const byId = new Map(movies.map((movie) => [movie.id, movie]));
    let changed = false;
    for (const movie of additions) {
      if (byId.has(movie.id)) continue;
      byId.set(movie.id, movie);
      changed = true;
    }
    if (!changed) return movies;
    return [...byId.values()].sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));
  } catch {
    return movies;
  }
}

function cachedFilmography(
  cache: Map<number, { at: number; movies: CreditMovie[] }>,
  personId: number,
): CreditMovie[] | null {
  const cached = cache.get(personId);
  if (!cached || Date.now() - cached.at >= FILMOGRAPHY_CACHE_MS) return null;
  return cached.movies;
}

async function savedFilmography(key: string): Promise<CreditMovie[] | null> {
  const stored = await readTmdbCache('filmography', key);
  if (!stored || ageMs(stored.fetchedAt) >= FILMOGRAPHY_TTL) return null;
  return parsePayload<CreditMovie[]>(stored.payload);
}

export async function getPersonDirectedMovies(personId: number): Promise<CreditMovie[]> {
  const cached = cachedFilmography(directedMoviesCache, personId);
  if (cached) return cached;
  const saved = await savedFilmography(`director:${personId}`);
  if (saved) {
    const movies = await withUpcoming(saved, personId, 'crew');
    directedMoviesCache.set(personId, { at: Date.now(), movies });
    if (movies.length !== saved.length) await remember('filmography', `director:${personId}`, movies);
    return movies;
  }

  try {
    const [credits, featureIds] = await Promise.all([
      getPersonMovieCredits(personId),
      discoverFeatureIds(personId, 'crew'),
    ]);
    const movies = selectCreditMovies(
      credits.crew.filter((credit) => credit.job === 'Director'),
      featureIds,
    );
    directedMoviesCache.set(personId, { at: Date.now(), movies });
    await remember('filmography', `director:${personId}`, movies);
    return movies;
  } catch (error) {
    const stale = await readTmdbCache('filmography', `director:${personId}`);
    const movies = stale ? parsePayload<CreditMovie[]>(stale.payload) : null;
    if (movies) return movies;
    throw error;
  }
}

export async function getPersonActingMovies(personId: number): Promise<CreditMovie[]> {
  const cached = cachedFilmography(actingMoviesCache, personId);
  if (cached) return cached;
  const saved = await savedFilmography(`actor:${personId}`);
  if (saved) {
    const movies = await withUpcoming(saved, personId, 'cast');
    actingMoviesCache.set(personId, { at: Date.now(), movies });
    if (movies.length !== saved.length) await remember('filmography', `actor:${personId}`, movies);
    return movies;
  }

  try {
    const [credits, featureIds] = await Promise.all([
      getPersonMovieCredits(personId),
      discoverFeatureIds(personId, 'cast'),
    ]);
    const movies = selectCreditMovies(credits.cast, featureIds, true);
    actingMoviesCache.set(personId, { at: Date.now(), movies });
    await remember('filmography', `actor:${personId}`, movies);
    return movies;
  } catch (error) {
    const stale = await readTmdbCache('filmography', `actor:${personId}`);
    const movies = stale ? parsePayload<CreditMovie[]>(stale.payload) : null;
    if (movies) return movies;
    throw error;
  }
}

type PersonSearchHit = PersonSummary & {
  popularity?: number;
  known_for_department?: string;
  known_for?: { title?: string; name?: string }[];
};

type PersonSearchResponse = {
  page: number;
  total_pages: number;
  results: PersonSearchHit[];
};

const PEOPLE_SEARCH_PAGES = 4;
const PEOPLE_SEARCH_CACHE_MS = 60_000;
const peopleSearchCache = new Map<string, { at: number; people: PersonSearchResult[] }>();

function nameParts(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[\s-]+/)
    .map((part) => part.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter(Boolean);
}

function personScore(name: string, popularity: number, query: string, index: number): number {
  const needle = query.toLowerCase();
  const parts = nameParts(name);
  const word = parts.some((part) => part.startsWith(needle));
  const closeness = word ? 2 : name.toLowerCase().includes(needle) ? 1 : 0;
  return closeness * 1_000_000 + popularity - index * 0.001;
}

function toPersonResult(person: PersonSearchHit): PersonSearchResult {
  return {
    id: person.id,
    name: person.name,
    profile_path: person.profile_path,
    knownForDepartment: person.known_for_department ?? null,
    knownFor: (person.known_for ?? [])
      .map((item) => item.title || item.name)
      .filter((title): title is string => Boolean(title))
      .slice(0, 3),
  };
}

async function fetchPersonPage(query: string, page: number): Promise<PersonSearchResponse> {
  return tmdbFetch<PersonSearchResponse>('/search/person', {
    query,
    page: String(page),
    include_adult: 'false',
  });
}

async function findPeople(query: string): Promise<PersonSearchResult[]> {
  const first = await fetchPersonPage(query, 1);
  let hits = first.results;
  const popularHit = hits.some(
    (person) => nameParts(person.name).some((part) => part.startsWith(query.toLowerCase())) && (person.popularity ?? 0) >= 5,
  );
  const pages = Math.min(PEOPLE_SEARCH_PAGES, first.total_pages || 1);
  if (!popularHit && pages > 1) {
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, index) => fetchPersonPage(query, index + 2)),
    );
    hits = hits.concat(rest.flatMap((page) => page.results));
  }

  const seen = new Set<number>();
  const unique = hits.filter((person) => {
    if (seen.has(person.id)) return false;
    seen.add(person.id);
    return true;
  });
  return unique
    .map((person, index) => ({ person, score: personScore(person.name, person.popularity ?? 0, query, index) }))
    .sort((a, b) => b.score - a.score)
    .map((item) => toPersonResult(item.person));
}

export async function searchPeople(query: string, limit = 8): Promise<PersonSearchResult[]> {
  const key = query.trim().toLowerCase();
  const cached = peopleSearchCache.get(key);
  const ranked =
    cached && Date.now() - cached.at < PEOPLE_SEARCH_CACHE_MS ? cached.people : await findPeople(query.trim());
  if (!cached || cached.people !== ranked) {
    peopleSearchCache.set(key, { at: Date.now(), people: ranked });
  }
  return ranked.slice(0, limit);
}

type DiscoverOptions = {
  region?: string;
  minVoteCount?: number;
  maxPages?: number;
  /** Wide theatrical US releases (better pool for major-release filtering). */
  wideTheatrical?: boolean;
};

const usTheatricalDateCache = new Map<number, { at: number; dates: { type: number; date: string }[] }>();

async function usTheatricalDates(movieId: number): Promise<{ type: number; date: string }[]> {
  const cached = usTheatricalDateCache.get(movieId);
  if (cached && Date.now() - cached.at < DAY) return cached.dates;
  const stored = await readTmdbCache('release-dates', String(movieId));
  const saved = stored ? parsePayload<{ type: number; date: string }[]>(stored.payload) : null;
  if (saved && stored && ageMs(stored.fetchedAt) < DAY) {
    usTheatricalDateCache.set(movieId, { at: stored.fetchedAt.getTime(), dates: saved });
    return saved;
  }

  try {
    const data = await tmdbFetch<ReleaseDatesResponse>(`/movie/${movieId}/release_dates`);
    const country = data.results.find((entry) => entry.iso_3166_1 === 'US')?.release_dates ?? [];
    const dates = country
      .filter(
        (release) =>
          (release.type === LIMITED_THEATRICAL || release.type === WIDE_THEATRICAL) && release.release_date,
      )
      .map((release) => ({ type: release.type, date: release.release_date.slice(0, 10) }));
    usTheatricalDateCache.set(movieId, { at: Date.now(), dates });
    await remember('release-dates', String(movieId), dates);
    return dates;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

function theatricalDateInRange(
  dates: { type: number; date: string }[],
  startDate: string,
  endDate: string,
): { date: string; type: number } | null {
  const matching = (type: number) =>
    dates
      .filter((item) => item.type === type && item.date >= startDate && item.date <= endDate)
      .map((item) => item.date)
      .sort();
  const wide = matching(WIDE_THEATRICAL)[0];
  if (wide) return { date: wide, type: WIDE_THEATRICAL };
  const limited = matching(LIMITED_THEATRICAL)[0];
  return limited ? { date: limited, type: LIMITED_THEATRICAL } : null;
}

export type TheatricalRelease = MovieSummary & {
  /** TMDB release type used to place this title: 3 wide, 2 limited. */
  theatricalType: number;
};

/** US theatrical openings dated in this range, including films with no reviews yet. */
export async function getUsTheatricalReleases(startDate: string, endDate: string): Promise<TheatricalRelease[]> {
  const key = `${startDate}:${endDate}`;
  const stored = await readTmdbCache('calendar', key);
  const saved = stored ? parsePayload<TheatricalRelease[]>(stored.payload) : null;
  if (saved && stored && ageMs(stored.fetchedAt) < DAY) return saved;

  try {
    const placed = await fetchUsTheatricalReleases(startDate, endDate);
    // The placed date is only for the calendar. Saving it on the movie would show a re-release year on lists.
    await remember('calendar', key, placed);
    return placed;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

async function fetchUsTheatricalReleases(startDate: string, endDate: string): Promise<TheatricalRelease[]> {
  const found: MovieSummary[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= 20) {
    const data = await tmdbFetch<PaginatedMovies>('/discover/movie', {
      region: 'US',
      sort_by: 'popularity.desc',
      include_adult: 'false',
      'release_date.gte': startDate,
      'release_date.lte': endDate,
      with_release_type: `${LIMITED_THEATRICAL}|${WIDE_THEATRICAL}`,
      page: String(page),
    });
    found.push(...data.results);
    totalPages = data.total_pages;
    page += 1;
  }

  const unique = new Map<number, MovieSummary>();
  for (const movie of found) unique.set(movie.id, movie);
  const pending = [...unique.values()];
  const placed: TheatricalRelease[] = [];

  async function placeNext(): Promise<void> {
    const movie = pending.shift();
    if (!movie) return;
    try {
      const placedDate = theatricalDateInRange(await usTheatricalDates(movie.id), startDate, endDate);
      if (placedDate) {
        placed.push({ ...movie, release_date: placedDate.date, theatricalType: placedDate.type });
      }
    } catch {
      if (movie.release_date >= startDate && movie.release_date <= endDate) {
        placed.push({ ...movie, theatricalType: 0 });
      }
    }
    await placeNext();
  }

  await Promise.all(Array.from({ length: Math.min(8, pending.length) }, () => placeNext()));
  return placed;
}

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

/** Popular, feature-length movies from one calendar year. Used by the seen/unseen swipe deck. */
export async function discoverFamiliarMovies(year: number, minVotes: number): Promise<MovieSummary[]> {
  const today = isoDate(new Date());
  const end = `${year}-12-31` < today ? `${year}-12-31` : today;
  const data = await tmdbFetch<PaginatedMovies>('/discover/movie', {
    sort_by: 'popularity.desc',
    include_adult: 'false',
    'vote_count.gte': String(minVotes),
    'with_runtime.gte': '80',
    without_genres: String(TV_MOVIE_GENRE_ID),
    'primary_release_date.gte': `${year}-01-01`,
    'primary_release_date.lte': end,
    page: '1',
  });
  return data.results.filter((movie) => movie.poster_path && movie.release_date);
}
