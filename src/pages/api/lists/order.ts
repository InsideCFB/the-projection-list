import type { APIRoute } from 'astro';
import { LIST_SECTION_KEYS, moveListSection, type ListSectionKey } from '../../../lib/lists';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  const key = String(form.get('key') ?? '');
  const direction = String(form.get('direction') ?? '');
  if (
    (LIST_SECTION_KEYS as readonly string[]).includes(key) &&
    (direction === 'up' || direction === 'down')
  ) {
    await moveListSection(locals.user.id, key as ListSectionKey, direction);
  }

  return redirect('/lists?arrange=1');
};
