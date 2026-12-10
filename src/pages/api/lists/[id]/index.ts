import type { APIRoute } from 'astro';
import { deleteUserList, leaveSharedList } from '../../../../lib/lists';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  const back = `/lists/custom/${listId}?tab=details&edit=1`;

  if (action === 'delete') {
    const removed = await deleteUserList(locals.user.id, listId);
    return redirect(removed ? '/lists' : back);
  }

  if (action === 'leave') {
    const left = await leaveSharedList(locals.user.id, listId);
    return redirect(left ? '/lists' : back);
  }

  return new Response('Bad request', { status: 400 });
};
