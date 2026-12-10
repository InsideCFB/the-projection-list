import type { APIRoute } from 'astro';
import { getMovieStatus, setMovieStatus } from '../../lib/movie-status';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  const movieId = Number(form.get('movieId'));
  if (!Number.isFinite(movieId)) return new Response('Bad request', { status: 400 });

  const current = await getMovieStatus(locals.user.id, movieId);
  if (current?.status !== 'seen') {
    await setMovieStatus(locals.user.id, movieId, 'want');
  }

  const watchPath = '/lists/watchlist';
  if (String(form.get('returnTo') ?? '') === watchPath) return redirect(watchPath);
  const referer = request.headers.get('referer');
  return redirect(referer ?? watchPath);
};
