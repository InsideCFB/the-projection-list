import type { APIRoute } from 'astro';
import { inviteToList, removeListMember, respondToInvite, setListMemberRole } from '../../../../lib/lists';
import { sameOriginPath } from '../../../../lib/redirect';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  const userId = String(form.get('userId') ?? '');
  const fallback = `/lists/custom/${listId}`;

  if (action === 'invite') {
    await inviteToList(locals.user.id, listId, userId);
  } else if (action === 'role') {
    const role = String(form.get('role') ?? '');
    if (role === 'member' || role === 'co-owner') {
      await setListMemberRole(locals.user.id, listId, userId, role);
    }
  } else if (action === 'accept') {
    await respondToInvite(locals.user.id, listId, true);
  } else if (action === 'decline') {
    await respondToInvite(locals.user.id, listId, false);
  } else if (action === 'remove') {
    await removeListMember(locals.user.id, listId, userId || locals.user.id);
  }

  return redirect(sameOriginPath(request, fallback));
};
