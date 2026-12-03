export type SeenFilter = 'all' | 'unseen';
export type StreamFilter = 'all' | 'mine';
export type ListSort = 'newest' | 'oldest' | 'title';
export type ListGroup = 'mixed' | 'unseen';

export type ListView = {
  filter: SeenFilter;
  stream: StreamFilter;
  sort: ListSort;
  group: ListGroup;
};

type ListMovie = {
  id: number;
  title: string;
  year: number | string | null;
};

export function parseListView(params: URLSearchParams): ListView {
  const sort = params.get('sort');
  return {
    filter: params.get('filter') === 'unseen' ? 'unseen' : 'all',
    stream: params.get('stream') === 'mine' ? 'mine' : 'all',
    sort: sort === 'oldest' || sort === 'title' || sort === 'newest' ? sort : 'newest',
    group: params.get('group') === 'unseen' ? 'unseen' : 'mixed',
  };
}

export function listViewSearch(view: ListView, patch: Partial<ListView>, extra?: URLSearchParams): string {
  const next: ListView = { ...view, ...patch };
  if (next.filter === 'unseen') next.group = 'mixed';

  const params = new URLSearchParams(extra);
  if (next.filter === 'unseen') params.set('filter', 'unseen');
  else params.delete('filter');
  if (next.stream === 'mine') params.set('stream', 'mine');
  else params.delete('stream');
  if (next.sort === 'newest') params.delete('sort');
  else params.set('sort', next.sort);
  if (next.group === 'unseen') params.set('group', 'unseen');
  else params.delete('group');

  const query = params.toString();
  return query ? `?${query}` : '';
}

function yearNumber(year: number | string | null, missing: number): number {
  const value = typeof year === 'number' ? year : Number(year);
  return Number.isFinite(value) ? value : missing;
}

function byYear(a: ListMovie, b: ListMovie, direction: 'newest' | 'oldest'): number {
  const missing = direction === 'newest' ? -1 : 9999;
  const aYear = yearNumber(a.year, missing);
  const bYear = yearNumber(b.year, missing);
  const yearOrder = direction === 'newest' ? bYear - aYear : aYear - bYear;
  return yearOrder || a.title.localeCompare(b.title);
}

function compareMovies(a: ListMovie, b: ListMovie, sort: ListSort): number {
  if (sort === 'title') return a.title.localeCompare(b.title) || byYear(a, b, 'newest');
  return byYear(a, b, sort);
}

export function arrangeListMovies<T extends ListMovie>(
  movies: T[],
  seenIds: Set<number>,
  view: ListView,
  onServices: Set<number> | null,
): T[] {
  let rows = movies;
  if (view.filter === 'unseen') rows = rows.filter((movie) => !seenIds.has(movie.id));
  if (view.stream === 'mine') rows = onServices ? rows.filter((movie) => onServices.has(movie.id)) : [];

  const compare = (a: T, b: T) => compareMovies(a, b, view.sort);
  if (view.filter === 'all' && view.group === 'unseen') {
    const unseen = rows.filter((movie) => !seenIds.has(movie.id)).sort(compare);
    const seen = rows.filter((movie) => seenIds.has(movie.id)).sort(compare);
    return [...unseen, ...seen];
  }
  return [...rows].sort(compare);
}

export function listEmptyMessage(view: ListView, noServices: boolean): string {
  if (view.stream === 'mine' && noServices) return 'Pick the streaming services you have, then this can show what is on them.';
  if (view.stream === 'mine' && view.filter === 'unseen') return 'Nothing you have not seen is on your services.';
  if (view.stream === 'mine') return 'Nothing here is on your services.';
  if (view.filter === 'unseen') return 'You have seen everything here.';
  return 'No films found.';
}
