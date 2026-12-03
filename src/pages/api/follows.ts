import type { APIRoute } from 'astro';
import { followUser, unfollowUser } from '../../lib/follows';
import { sameOriginPath } from '../../lib/redirect';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  const userId = String(form.get('userId') ?? '');
  const action = String(form.get('action') ?? '');

  if (action === 'unfollow') {
    await unfollowUser(locals.user.id, userId);
  } else {
    await followUser(locals.user.id, userId);
  }

  return redirect(sameOriginPath(request, '/people'));
};
