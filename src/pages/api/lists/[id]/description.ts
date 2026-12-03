import type { APIRoute } from 'astro';
import { updateListDescription } from '../../../../lib/lists';
import { sameOriginPath } from '../../../../lib/redirect';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const form = await request.formData();
  await updateListDescription(locals.user.id, listId, String(form.get('description') ?? ''));
  return redirect(sameOriginPath(request, `/lists/custom/${listId}?tab=details`));
};
