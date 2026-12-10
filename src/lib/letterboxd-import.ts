import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { letterboxdFilms, userMovieEntries, userMovieStates } from './db/schema';
import { addMovieLog, getMovieLogs } from './diary';
import { filmUri, type LetterboxdExport, type LetterboxdFilm, type LetterboxdReview } from './letterboxd';
import { getMovieStatus, setMovieStatus } from './movie-status';
import { searchMovies } from './tmdb';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '../..');
const BATCH = 12;
const CONCURRENCY = 4;
const LETTERBOXD_SOURCE = 'letterboxd';

export type ImportParts = {
  watched: boolean;
  watchlist: boolean;
  diary: boolean;
  ratings: boolean;
  reviews: boolean;
};

export type ImportProgress = {
  offset: number;
  total: number;
  done: boolean;
  retry: boolean;
  unmatched: { name: string; year: string }[];
};

class LetterboxdBusy extends Error {
  constructor() {
    super('Letterboxd is busy');
    this.name = 'LetterboxdBusy';
  }
}

type SavedLog = {
  watchedOn: string | null;
  rating: number | null;
  body: string;
  rewatch: boolean;
};

export async function removeLetterboxdImport(userId: string): Promise<{ logs: number; marks: number }> {
  await ensureDatabase();
  const logRows = await db
    .select({ id: userMovieEntries.id })
    .from(userMovieEntries)
    .where(and(eq(userMovieEntries.userId, userId), eq(userMovieEntries.importSource, LETTERBOXD_SOURCE)));
  const markRows = await db
    .select({ movieId: userMovieStates.movieId })
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.importSource, LETTERBOXD_SOURCE)));
  if (logRows.length > 0) {
    await db
      .delete(userMovieEntries)
      .where(and(eq(userMovieEntries.userId, userId), eq(userMovieEntries.importSource, LETTERBOXD_SOURCE)));
  }
  if (markRows.length > 0) {
    await db
      .delete(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.importSource, LETTERBOXD_SOURCE)));
  }
  return { logs: logRows.length, marks: markRows.length };
}

export function saveLetterboxdExport(userId: string, parsed: LetterboxdExport): void {
  const path = pendingPath(userId);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(parsed));
}

export function loadLetterboxdExport(userId: string): LetterboxdExport | null {
  try {
    return JSON.parse(readFileSync(pendingPath(userId), 'utf8')) as LetterboxdExport;
  } catch {
    return null;
  }
}

export async function importLetterboxdBatch(
  userId: string,
  parts: ImportParts,
  offset: number,
): Promise<ImportProgress> {
  const parsed = loadLetterboxdExport(userId);
  if (!parsed) throw new Error('Upload the zip again.');
  const selected = parsed.films.filter((film) => filmSelected(film, parts));
  const batch = selected.slice(offset, offset + BATCH);
  const unmatched: { name: string; year: string }[] = [];
  const resolved = await resolveBatch(batch);
  let stopAt = resolved.length;
  for (let index = 0; index < resolved.length; index += 1) {
    if (!resolved[index] || resolved[index].busy) {
      stopAt = index;
      break;
    }
  }

  for (let index = 0; index < stopAt; index += 1) {
    const movieId = resolved[index]?.movieId ?? null;
    const film = batch[index];
    if (!film) continue;
    if (!movieId) {
      unmatched.push({ name: film.name || 'Untitled', year: film.year });
      continue;
    }
    await applyFilm(userId, film, movieId, parts);
  }

  if (stopAt < batch.length) {
    return {
      offset: offset + stopAt,
      total: selected.length,
      done: false,
      retry: true,
      unmatched,
    };
  }

  const next = offset + batch.length;
  return {
    offset: next,
    total: selected.length,
    done: next >= selected.length,
    retry: false,
    unmatched,
  };
}

async function applyFilm(
  userId: string,
  film: LetterboxdFilm,
  movieId: number,
  parts: ImportParts,
): Promise<void> {
  const logs = logsFor(film, parts);
  const seen = marksSeen(film, parts);
  const want = parts.watchlist && film.watchlist && !seen;
  const existing = await getMovieStatus(userId, movieId);
  if (seen && existing?.status !== 'seen') await setMovieStatus(userId, movieId, 'seen', LETTERBOXD_SOURCE);
  else if (want && !existing) await setMovieStatus(userId, movieId, 'want', LETTERBOXD_SOURCE);

  if (logs.length === 0) return;
  const saved = await getMovieLogs(userId, movieId);
  const used = new Set<number>();
  for (const log of logs) {
    const match = saved.findIndex(
      (entry, index) =>
        !used.has(index) &&
        entry.watchedOn === log.watchedOn &&
        entry.rating === log.rating &&
        entry.body === log.body &&
        entry.rewatch === log.rewatch,
    );
    if (match >= 0) {
      used.add(match);
      continue;
    }
    await addMovieLog(userId, movieId, { ...log, importSource: LETTERBOXD_SOURCE });
  }
}

function logsFor(film: LetterboxdFilm, parts: ImportParts): SavedLog[] {
  const logs: SavedLog[] = [];
  if (parts.diary) {
    for (const entry of film.diary) {
      if (!entry.watchedOn && entry.rating === null) continue;
      logs.push({ watchedOn: entry.watchedOn, rating: entry.rating, body: '', rewatch: entry.rewatch });
    }
  }
  if (parts.reviews && film.review) attachReview(logs, film.review);
  if (parts.ratings && film.rating !== null && !logs.some((log) => log.rating !== null)) {
    const open = logs.find((log) => log.rating === null);
    if (open) open.rating = film.rating;
    else logs.push({ watchedOn: null, rating: film.rating, body: '', rewatch: false });
  }
  return logs.filter((log) => log.watchedOn || log.rating !== null || log.body.trim());
}

function attachReview(logs: SavedLog[], review: LetterboxdReview): void {
  const body = review.body.trim().slice(0, 4000);
  const match =
    logs.find((log) => review.watchedOn && log.watchedOn === review.watchedOn) ??
    (logs.length === 1 ? logs[0] : undefined);
  if (match) {
    match.body = body;
    if (match.rating === null && review.rating !== null) match.rating = review.rating;
    if (review.rewatch) match.rewatch = true;
    return;
  }
  logs.push({
    watchedOn: review.watchedOn,
    rating: review.rating,
    body,
    rewatch: review.rewatch,
  });
}

function marksSeen(film: LetterboxdFilm, parts: ImportParts): boolean {
  return (
    (parts.watched && film.watched) ||
    (parts.diary && film.diary.length > 0) ||
    (parts.ratings && film.rating !== null) ||
    (parts.reviews && Boolean(film.review))
  );
}

function filmSelected(film: LetterboxdFilm, parts: ImportParts): boolean {
  return marksSeen(film, parts) || (parts.watchlist && film.watchlist);
}

type ResolvedFilm = { busy: true; movieId?: undefined } | { busy?: false; movieId: number | null };

async function resolveBatch(batch: LetterboxdFilm[]): Promise<ResolvedFilm[]> {
  const resolved: ResolvedFilm[] = new Array(batch.length);
  let next = 0;
  let busy = false;

  async function worker(): Promise<void> {
    while (!busy) {
      const index = next;
      next += 1;
      const film = batch[index];
      if (index >= batch.length || !film) return;
      try {
        resolved[index] = { movieId: await resolveMovieId(film) };
      } catch (error) {
        if (error instanceof LetterboxdBusy) {
          busy = true;
          resolved[index] = { busy: true };
          return;
        }
        throw error;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batch.length) }, () => worker()));
  return resolved;
}

async function resolveMovieId(film: LetterboxdFilm): Promise<number | null> {
  await ensureDatabase();
  const known = await cachedMovieId(film.uri);
  if (known) return known;

  const found = await filmPageMatch(film.uri);
  const cacheUri = found.page ?? film.uri;
  if (!found.movieId && cacheUri !== film.uri) {
    const cached = await cachedMovieId(cacheUri);
    if (cached) {
      await rememberMovie(film.uri, cached);
      return cached;
    }
  }

  const movieId = found.movieId ?? (await tmdbIdFromTitle(film.name, film.year));
  if (!movieId) return null;
  await rememberMovie(cacheUri, movieId);
  if (film.uri !== cacheUri) await rememberMovie(film.uri, movieId);
  return movieId;
}

async function cachedMovieId(uri: string): Promise<number | null> {
  const cached = await db
    .select({ movieId: letterboxdFilms.movieId })
    .from(letterboxdFilms)
    .where(eq(letterboxdFilms.uri, uri))
    .limit(1);
  return cached[0]?.movieId ?? null;
}

async function rememberMovie(uri: string, movieId: number): Promise<void> {
  await db
    .insert(letterboxdFilms)
    .values({ uri, movieId, resolvedAt: new Date() })
    .onConflictDoUpdate({
      target: letterboxdFilms.uri,
      set: { movieId, resolvedAt: new Date() },
    });
}

const LETTERBOXD_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TMDB_ID = /themoviedb\.org(?:\\\/|\/)movie(?:\\\/|\/)(\d+)/;

type PageMatch = { page: string | null; movieId: number | null };

/** Follow a short link. The film page itself includes the movie id, so one fetch is enough. */
async function filmPageMatch(uri: string): Promise<PageMatch> {
  const direct = filmUri(uri);
  if (direct) return { page: direct, movieId: await tmdbIdFromLetterboxd(direct) };
  if (!/boxd\.it\/[A-Za-z0-9]+/i.test(uri)) return { page: null, movieId: null };

  const response = await letterboxdFetch(uri);
  if (!response) return { page: null, movieId: null };
  const html = await response.text();
  const page = filmUri(response.url);
  const movieId = tmdbIdIn(html);
  if (movieId) return { page: page ?? response.url, movieId };
  if (!page) return { page: null, movieId: null };
  return { page, movieId: await tmdbIdFromLetterboxd(page) };
}

async function tmdbIdFromLetterboxd(uri: string): Promise<number | null> {
  const response = await letterboxdFetch(uri);
  if (!response?.ok) return null;
  return tmdbIdIn(await response.text());
}

async function letterboxdFetch(uri: string): Promise<Response | null> {
  await takeSlot();
  try {
    const response = await fetch(uri, {
      headers: { 'User-Agent': LETTERBOXD_UA, Accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 429) throw new LetterboxdBusy();
    return response;
  } catch (error) {
    if (error instanceof LetterboxdBusy) throw error;
    return null;
  }
}

function tmdbIdIn(html: string): number | null {
  const match = html.match(TMDB_ID);
  return match ? Number(match[1]) : null;
}

let slotChain: Promise<void> = Promise.resolve();

function takeSlot(): Promise<void> {
  const slot = slotChain.then(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
  slotChain = slot.then(
    () => undefined,
    () => undefined,
  );
  return slot;
}

async function tmdbIdFromTitle(name: string, year: string): Promise<number | null> {
  const title = name.trim();
  if (!title) return null;
  try {
    const data = await searchMovies(title, '1', /^\d{4}$/.test(year) ? year : undefined);
    const wanted = normalizeTitle(title);
    const titled = data.results.filter((movie) => {
      const candidate = normalizeTitle(movie.title);
      return candidate === wanted || candidate.replace(/^the /, '') === wanted.replace(/^the /, '');
    });
    const pool = year
      ? titled.filter((movie) => (movie.release_date ?? '').slice(0, 4) === year)
      : titled.length === 1
        ? titled
        : [];
    return pool.length === 1 ? pool[0].id : null;
  } catch {
    return null;
  }
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pendingPath(userId: string): string {
  const safe = userId.replace(/[^A-Za-z0-9_-]/g, '');
  return join(rootDir, 'data', 'imports', `${safe}.json`);
}

export function readImportParts(value: unknown): ImportParts {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    watched: record.watched === true,
    watchlist: record.watchlist === true,
    diary: record.diary === true,
    ratings: record.ratings === true,
    reviews: record.reviews === true,
  };
}
