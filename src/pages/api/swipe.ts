import type { APIRoute } from 'astro';
import { nextSwipeMovie } from '../../lib/swipe';

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const skip = (url.searchParams.get('skip') ?? '')
    .split(',')
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id))
    .slice(0, 80);

  const movie = await nextSwipeMovie(locals.user.id, skip);
  return new Response(JSON.stringify({ movie }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
