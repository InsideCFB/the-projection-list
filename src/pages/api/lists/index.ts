import type { APIRoute } from 'astro';
import { createUserList } from '../../../lib/lists';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  const name = String(form.get('name') ?? '').trim();
  if (!name) return redirect('/lists?error=name');

  const list = await createUserList(locals.user.id, name);
  return redirect(`/lists/custom/${list.id}`);
};
