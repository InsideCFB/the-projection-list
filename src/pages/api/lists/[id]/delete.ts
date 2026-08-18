import type { APIRoute } from 'astro';
import { deleteUserList, getAccessibleList } from '../../../../../lib/lists';

export const POST: APIRoute = async ({ params, locals, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const list = await getAccessibleList(locals.user.id, listId);
  if (!list) return redirect('/lists');

  const deleted = await deleteUserList(locals.user.id, listId);
  if (!deleted) return redirect(`/lists/custom/${listId}?error=forbidden`);
  return redirect('/lists');
};
