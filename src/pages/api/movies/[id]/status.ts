import type { APIRoute } from 'astro';
import { getMovieStatus, setMovieStatus } from '../../../../lib/movie-status';
import type { MovieStatus } from '../../../../lib/db/schema';

export const GET: APIRoute = async ({ params, locals }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const movieId = Number(params.id);
  if (!Number.isFinite(movieId)) {
    return new Response(JSON.stringify({ error: 'Invalid movie id' }), { status: 400 });
  }

  const status = await getMovieStatus(locals.user.id, movieId);
  return new Response(JSON.stringify({ status: status?.status ?? null }), {
    headers: { 'Content-Type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ params, locals, request }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const movieId = Number(params.id);
  if (!Number.isFinite(movieId)) {
    return new Response(JSON.stringify({ error: 'Invalid movie id' }), { status: 400 });
  }

  const body = (await request.json()) as { status?: MovieStatus | null };
  const status = body.status ?? null;
  if (status !== null && status !== 'seen' && status !== 'want') {
    return new Response(JSON.stringify({ error: 'Invalid status' }), { status: 400 });
  }

  await setMovieStatus(locals.user.id, movieId, status);
  return new Response(JSON.stringify({ ok: true, status }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
