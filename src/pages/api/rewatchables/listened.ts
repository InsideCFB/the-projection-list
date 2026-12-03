import type { APIRoute } from 'astro';
import { REWATCHABLES } from '../../../lib/site-lists';
import { setRewatchableListened } from '../../../lib/rewatchable-listens';

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const body = (await request.json()) as { movieId?: unknown; date?: unknown; listened?: unknown };
  const movieId = Number(body.movieId);
  const date = typeof body.date === 'string' ? body.date : '';
  if (typeof body.listened !== 'boolean') {
    return new Response(JSON.stringify({ error: 'Invalid listened value' }), { status: 400 });
  }
  const listened = body.listened;
  const known = REWATCHABLES.some(
    (movie) => movie.movieId === movieId && movie.episodes.some((episode) => episode.date === date),
  );
  if (!known) {
    return new Response(JSON.stringify({ error: 'Unknown episode' }), { status: 400 });
  }

  await setRewatchableListened(locals.user.id, movieId, date, listened);
  return new Response(JSON.stringify({ ok: true, listened }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
