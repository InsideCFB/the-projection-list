import type { APIRoute } from 'astro';
import { sameOriginPath } from '../../lib/redirect';
import { followSiteList, isSiteListSlug, unfollowSiteList } from '../../lib/site-lists';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  const slug = String(form.get('slug') ?? '');
  const action = String(form.get('action') ?? '');
  if (!isSiteListSlug(slug)) return redirect('/lists/site/find');

  if (action === 'unfollow') await unfollowSiteList(locals.user.id, slug);
  else await followSiteList(locals.user.id, slug);

  return redirect(sameOriginPath(request, '/lists/site/find'));
};
