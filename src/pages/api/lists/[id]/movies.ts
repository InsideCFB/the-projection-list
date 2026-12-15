import type { APIRoute } from 'astro';
import { addMovieToList, canEditList, canManageList, getAccessibleList, removeMovieFromList } from '../../../../lib/lists';

function wantsJson(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes('application/json');
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) {
    if (wantsJson(request)) return json({ error: 'Unauthorized' }, 401);
    return redirect('/login');
  }

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const access = await getAccessibleList(locals.user.id, listId);
  if (!access) return new Response('Not found', { status: 404 });

  const form = await request.formData();
  const movieId = Number(form.get('movieId'));
  if (!Number.isFinite(movieId)) return new Response('Bad request', { status: 400 });

  if (String(form.get('action') ?? '') === 'remove') {
    if (!canManageList(access.role)) return new Response('Not found', { status: 404 });
    await removeMovieFromList(listId, movieId);
    return redirect(`/lists/custom/${listId}`);
  }

  if (!canEditList(access.role)) return new Response('Not found', { status: 404 });
  await addMovieToList(listId, movieId, locals.user.id);
  if (wantsJson(request)) return json({ ok: true });
  const listPath = `/lists/custom/${listId}`;
  if (String(form.get('returnTo') ?? '') === listPath) return redirect(listPath);
  const referer = request.headers.get('referer');
  return redirect(referer ?? listPath);
};

export const DELETE: APIRoute = async ({ params, locals, request }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const access = await getAccessibleList(locals.user.id, listId);
  if (!access || !canManageList(access.role)) return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const movieId = Number(url.searchParams.get('movieId'));
  if (!Number.isFinite(movieId)) return new Response('Bad request', { status: 400 });

  await removeMovieFromList(listId, movieId);
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
