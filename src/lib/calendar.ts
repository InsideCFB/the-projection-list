import type { MovieSummary } from './tmdb';

export type CalendarDay = {
  iso: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
};

export type CalendarView = 'calendar' | 'list';
export type ReleaseScope = 'all' | 'major';

const WIDE_THEATRICAL = 3;

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function getWeekdayLabels(): string[] {
  return WEEKDAY_LABELS;
}

export function parseMonthParam(value: string | null): { year: number; month: number } {
  const now = new Date();
  const fallback = { year: now.getFullYear(), month: now.getMonth() + 1 };

  if (!value || !/^\d{4}-\d{2}$/.test(value)) {
    return fallback;
  }

  const [yearPart, monthPart] = value.split('-');
  const year = Number(yearPart);
  const month = Number(monthPart);

  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return fallback;
  }

  return { year, month };
}

export function parseViewParam(value: string | null): CalendarView {
  return value === 'list' ? 'list' : 'calendar';
}

export function parseScopeParam(value: string | null): ReleaseScope {
  return value === 'all' ? 'all' : 'major';
}

export function isMajorRelease(movie: MovieSummary & { theatricalType?: number }): boolean {
  return movie.theatricalType === WIDE_THEATRICAL;
}

export function formatMonthParam(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const date = new Date(year, month - 1 + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatMonthLabel(year: number, month: number): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  );
}

export function formatCompactMonthLabel(year: number, month: number): string {
  return `${SHORT_MONTHS[month - 1]} ${year}`;
}

export function getMonthRange(year: number, month: number): { start: string; end: string } {
  const lastDay = new Date(year, month, 0).getDate();
  const monthString = String(month).padStart(2, '0');
  return {
    start: `${year}-${monthString}-01`,
    end: `${year}-${monthString}-${String(lastDay).padStart(2, '0')}`,
  };
}

function toIsoLocal(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildCalendarGrid(year: number, month: number): CalendarDay[] {
  const firstOfMonth = new Date(year, month - 1, 1);
  const startOffset = firstOfMonth.getDay();
  const gridStart = new Date(year, month - 1, 1 - startOffset);

  const todayIso = toIsoLocal(new Date());
  const days: CalendarDay[] = [];

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    const iso = toIsoLocal(date);
    days.push({
      iso,
      day: date.getDate(),
      inMonth: date.getMonth() === month - 1,
      isToday: iso === todayIso,
    });
  }

  return days;
}

export function groupMoviesByDate(movies: MovieSummary[]): Map<string, MovieSummary[]> {
  const grouped = new Map<string, MovieSummary[]>();

  for (const movie of movies) {
    const bucket = grouped.get(movie.release_date) ?? [];
    bucket.push(movie);
    grouped.set(movie.release_date, bucket);
  }

  for (const [date, bucket] of grouped) {
    bucket.sort((a, b) => a.title.localeCompare(b.title));
    grouped.set(date, bucket);
  }

  return grouped;
}

export function sortedReleaseDates(grouped: Map<string, MovieSummary[]>): string[] {
  return [...grouped.keys()].sort();
}

export function formatReleaseHeading(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatShortDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function calendarPageUrl(
  year: number,
  month: number,
  view: CalendarView = 'calendar',
  scope: ReleaseScope = 'major',
): string {
  const params = new URLSearchParams({
    month: formatMonthParam(year, month),
    view,
    scope,
  });
  return `/calendar?${params.toString()}`;
}
