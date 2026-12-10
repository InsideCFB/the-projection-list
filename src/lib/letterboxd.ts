import { parseCsv } from './csv';
import { readZip } from './zip';

export type LetterboxdDiaryRow = {
  watchedOn: string | null;
  rating: number | null;
  rewatch: boolean;
};

export type LetterboxdReview = {
  body: string;
  watchedOn: string | null;
  rating: number | null;
  rewatch: boolean;
};

export type LetterboxdFilm = {
  uri: string;
  name: string;
  year: string;
  watched: boolean;
  watchlist: boolean;
  diary: LetterboxdDiaryRow[];
  rating: number | null;
  review: LetterboxdReview | null;
};

export type LetterboxdExport = {
  films: LetterboxdFilm[];
  counts: {
    watched: number;
    watchlist: number;
    diary: number;
    ratings: number;
    reviews: number;
  };
};

const FILE_NAMES = ['watched.csv', 'watchlist.csv', 'diary.csv', 'ratings.csv', 'reviews.csv'] as const;
const SKIP_FOLDERS = new Set(['deleted', 'orphaned', 'likes']);

export function parseLetterboxdZip(buffer: Buffer): LetterboxdExport {
  const files = readZip(buffer);
  const byName = new Map<string, { depth: number; text: string }>();
  for (const [path, bytes] of files) {
    const parts = path.split('/').filter(Boolean);
    const base = parts[parts.length - 1]?.toLowerCase() ?? '';
    if (!FILE_NAMES.includes(base as (typeof FILE_NAMES)[number])) continue;
    if (parts.slice(0, -1).some((part) => SKIP_FOLDERS.has(part.toLowerCase()))) continue;
    if (bytes.length > 8_000_000) continue;
    const current = byName.get(base);
    if (current && current.depth <= parts.length) continue;
    byName.set(base, { depth: parts.length, text: bytes.toString('utf8') });
  }
  if (byName.size === 0) throw new Error('That zip does not look like a Letterboxd export.');

  const films = new Map<string, LetterboxdFilm>();
  const linkRank = new Map<LetterboxdFilm, number>();
  const filmFor = (row: Record<string, string>, fromList: boolean): LetterboxdFilm | null => {
    const raw = row['Letterboxd URI'] ?? '';
    const link = rankedLink(raw, fromList);
    const name = (row.Name ?? '').trim();
    const year = (row.Year ?? '').trim();
    const key = name ? `${name.toLowerCase()}\n${year}` : link?.url;
    if (!key || !link) return null;
    const existing = films.get(key);
    if (existing) {
      if (!existing.name && name) existing.name = name;
      if (!existing.year && year) existing.year = year;
      rememberLink(existing, link, linkRank);
      return existing;
    }
    const created: LetterboxdFilm = {
      uri: link.url,
      name,
      year,
      watched: false,
      watchlist: false,
      diary: [],
      rating: null,
      review: null,
    };
    linkRank.set(created, link.rank);
    films.set(key, created);
    return created;
  };

  let watched = 0;
  let watchlist = 0;
  let diary = 0;
  let ratings = 0;
  let reviews = 0;

  for (const row of parseCsv(byName.get('watched.csv')?.text ?? '')) {
    const film = filmFor(row, true);
    if (!film || film.watched) continue;
    film.watched = true;
    watched += 1;
  }
  for (const row of parseCsv(byName.get('watchlist.csv')?.text ?? '')) {
    const film = filmFor(row, true);
    if (!film || film.watchlist) continue;
    film.watchlist = true;
    watchlist += 1;
  }
  for (const row of parseCsv(byName.get('diary.csv')?.text ?? '')) {
    const film = filmFor(row, false);
    if (!film) continue;
    film.diary.push({
      watchedOn: watchDate(row['Watched Date'] ?? ''),
      rating: letterboxdRating(row.Rating ?? ''),
      rewatch: letterboxdRewatch(row.Rewatch ?? ''),
    });
    diary += 1;
  }
  for (const row of parseCsv(byName.get('ratings.csv')?.text ?? '')) {
    const film = filmFor(row, true);
    const rating = letterboxdRating(row.Rating ?? '');
    if (!film || rating === null) continue;
    film.rating = rating;
    ratings += 1;
  }
  for (const row of parseCsv(byName.get('reviews.csv')?.text ?? '')) {
    const film = filmFor(row, false);
    const body = (row.Review ?? '').trim();
    if (!film || !body) continue;
    film.review = {
      body,
      watchedOn: watchDate(row['Watched Date'] ?? ''),
      rating: letterboxdRating(row.Rating ?? ''),
      rewatch: letterboxdRewatch(row.Rewatch ?? ''),
    };
    reviews += 1;
  }

  return {
    films: [...films.values()],
    counts: { watched, watchlist, diary, ratings, reviews },
  };
}

/** Canonical film page, including links that sit under a member's diary. */
export function filmUri(value: string): string | null {
  const match = value.trim().match(/letterboxd\.com\/(?:[A-Za-z0-9_]+\/)?film\/([^/?#]+)/i);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  if (!slug || slug === 'film') return null;
  return `https://letterboxd.com/film/${slug}/`;
}

type RankedLink = { url: string; rank: number };

function rankedLink(value: string, fromList: boolean): RankedLink | null {
  const canonical = filmUri(value);
  if (canonical) return { url: canonical, rank: 2 };
  const match = value.trim().match(/boxd\.it\/([A-Za-z0-9]+)/i);
  if (!match) return null;
  return { url: `https://boxd.it/${match[1]}`, rank: fromList ? 1 : 0 };
}

function rememberLink(film: LetterboxdFilm, link: RankedLink, ranks: Map<LetterboxdFilm, number>): void {
  const current = ranks.get(film) ?? -1;
  if (link.rank < current) return;
  film.uri = link.url;
  ranks.set(film, link.rank);
}

/** Letterboxd uses half stars from 0.5 to 5. This site stores that as 1 through 10. */
export function letterboxdRating(value: string): number | null {
  const rating = Number(value.trim());
  if (!Number.isFinite(rating) || rating <= 0) return null;
  const scaled = Math.round(rating * 2);
  if (scaled < 1 || scaled > 10) return null;
  return scaled;
}

function letterboxdRewatch(value: string): boolean {
  return value.trim().toLowerCase() === 'yes';
}

function watchDate(value: string): string | null {
  const date = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}
