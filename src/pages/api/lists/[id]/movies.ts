import type { APIRoute } from 'astro';
import { addMovieToList, canEditList, getAccessibleList, removeMovieFromList } from '../../../../lib/lists';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const access = await getAccessibleList(locals.user.id, listId);
  if (!access || !canEditList(access.role)) return new Response('Not found', { status: 404 });

  const form = await request.formData();
  const movieId = Number(form.get('movieId'));
  if (!Number.isFinite(movieId)) return new Response('Bad request', { status: 400 });

  await addMovieToList(listId, movieId);
  const referer = request.headers.get('referer');
  return redirect(referer ?? `/lists/custom/${listId}`);
};

export const DELETE: APIRoute = async ({ params, locals, request }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const access = await getAccessibleList(locals.user.id, listId);
  if (!access || !canEditList(access.role)) return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const movieId = Number(url.searchParams.get('movieId'));
  if (!Number.isFinite(movieId)) return new Response('Bad request', { status: 400 });

  await removeMovieFromList(listId, movieId);
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
