import type { APIRoute } from 'astro';
import { followList, unfollowList } from '../../../../lib/lists';
import { sameOriginPath } from '../../../../lib/redirect';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');
  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const form = await request.formData();
  if (String(form.get('action') ?? '') === 'unfollow') await unfollowList(locals.user.id, listId);
  else await followList(locals.user.id, listId);

  return redirect(sameOriginPath(request, `/lists/custom/${listId}`));
};
