import type { APIRoute } from 'astro';
import { getAccessibleList, updateListImage } from '../../../../lib/lists';
import { deleteListPhoto, listImageType, readListPhoto, saveListPhoto, sniffListImage } from '../../../../lib/list-photo';

export const GET: APIRoute = async ({ params, locals }) => {
  if (!locals.user) return new Response('Unauthorized', { status: 401 });
  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });

  const access = await getAccessibleList(locals.user.id, listId);
  if (!access?.list.image) return new Response('Not found', { status: 404 });

  try {
    const bytes = await readListPhoto(listId, access.list.image);
    return new Response(bytes, {
      headers: {
        'Content-Type': listImageType(access.list.image),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
};

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');
  const listId = params.id;
  if (!listId) return new Response('Bad request', { status: 400 });
  const back = `/lists/custom/${listId}?tab=details&edit=1`;

  const form = await request.formData();
  if (String(form.get('action') ?? '') === 'remove') {
    const cleared = await updateListImage(locals.user.id, listId, null);
    if (cleared) await deleteListPhoto(listId);
    return redirect(back);
  }

  const file = form.get('photo');
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) return redirect(back);
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffListImage(bytes);
  if (!kind) return redirect(back);

  const saved = await updateListImage(locals.user.id, listId, kind);
  if (!saved) return redirect(back);
  await saveListPhoto(listId, bytes, kind);
  return redirect(back);
};
