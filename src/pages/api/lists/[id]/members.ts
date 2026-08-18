import type { APIRoute } from 'astro';
import { getAccessibleList, inviteListMember, removeListMember } from '../../../../../lib/lists';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const list = await getAccessibleList(locals.user.id, listId);
  if (!list) return redirect('/lists');

  const form = await request.formData();
  const intent = String(form.get('intent') ?? 'invite');

  if (intent === 'leave' || intent === 'remove') {
    const targetUserId = intent === 'leave' ? locals.user.id : String(form.get('userId') ?? '');
    const ok = await removeListMember(locals.user.id, listId, targetUserId);
    if (intent === 'leave') return redirect(ok ? '/lists' : `/lists/custom/${listId}?error=forbidden`);
    return redirect(ok ? `/lists/custom/${listId}` : `/lists/custom/${listId}?error=forbidden`);
  }

  const email = String(form.get('email') ?? '');
  const result = await inviteListMember(locals.user.id, listId, email);
  if (result === 'ok') return redirect(`/lists/custom/${listId}?invited=1`);
  return redirect(`/lists/custom/${listId}?error=${result}`);
};
