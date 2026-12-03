import type { APIRoute } from 'astro';
import { AuthError, updateProfile } from '../../../lib/auth';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  try {
    const user = await updateProfile(locals.user.id, {
      firstName: String(form.get('firstName') ?? ''),
      lastName: String(form.get('lastName') ?? ''),
      username: String(form.get('username') ?? ''),
    });
    return redirect(`/u/${user.username}`);
  } catch (error) {
    const code =
      error instanceof AuthError && (error.code === 'username' || error.code === 'name')
        ? error.code
        : 'invalid';
    return redirect(`/u/${locals.user.username}?edit=1&error=${code}`);
  }
};
