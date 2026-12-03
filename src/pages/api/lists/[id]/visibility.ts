import type { APIRoute } from 'astro';
import { setListVisibility } from '../../../../lib/lists';
import { sameOriginPath } from '../../../../lib/redirect';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const form = await request.formData();
  const visibility = String(form.get('visibility') ?? '');
  if (visibility === 'private' || visibility === 'public') {
    await setListVisibility(locals.user.id, listId, visibility);
  }

  return redirect(sameOriginPath(request, `/lists/custom/${listId}`));
};
