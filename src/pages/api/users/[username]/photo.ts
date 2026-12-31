import type { APIRoute } from 'astro';
import { updateUserImage } from '../../../../lib/auth';
import { getUserByUsername } from '../../../../lib/follows';
import { listImageType, sniffListImage } from '../../../../lib/list-photo';
import { deleteProfilePhoto, readProfilePhoto, saveProfilePhoto } from '../../../../lib/profile-photo';

export const GET: APIRoute = async ({ params, locals }) => {
  if (!locals.user) return new Response('Unauthorized', { status: 401 });
  const username = params.username?.trim().toLowerCase() ?? '';
  if (!username) return new Response('Bad request', { status: 400 });

  const profile = await getUserByUsername(username);
  if (!profile?.image) return new Response('Not found', { status: 404 });

  try {
    const bytes = await readProfilePhoto(profile.id, profile.image);
    return new Response(bytes, {
      headers: {
        'Content-Type': listImageType(profile.image),
        'Cache-Control': 'private, max-age=0, must-revalidate',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
};

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');
  const username = params.username?.trim().toLowerCase() ?? '';
  if (!username || username !== locals.user.username) return new Response('Forbidden', { status: 403 });
  const back = `/u/${locals.user.username}?edit=1`;

  const form = await request.formData();
  if (String(form.get('action') ?? '') === 'remove') {
    const cleared = await updateUserImage(locals.user.id, null);
    if (cleared) await deleteProfilePhoto(locals.user.id);
    return redirect(back);
  }

  const file = form.get('photo');
  if (!(file instanceof File) || file.size === 0 || file.size > 2_000_000) return redirect(back);
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffListImage(bytes);
  if (!kind) return redirect(back);

  const saved = await updateUserImage(locals.user.id, kind);
  if (!saved) return redirect(back);
  await saveProfilePhoto(locals.user.id, bytes, kind);
  return redirect(back);
};
