import type { APIRoute } from 'astro';
import { updateListDetails } from '../../../../lib/lists';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const form = await request.formData();
  await updateListDetails(
    locals.user.id,
    listId,
    String(form.get('name') ?? ''),
    String(form.get('description') ?? ''),
  );
  return redirect(`/lists/custom/${listId}?tab=details`);
};
