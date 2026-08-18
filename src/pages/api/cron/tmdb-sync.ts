import type { APIRoute } from 'astro';
import { syncChangedMovies } from '../../../lib/tmdb-sync';

export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  const authorized =
    secret != null && secret.length > 0
      ? request.headers.get('authorization') === `Bearer ${secret}`
      : import.meta.env.DEV;

  if (!authorized) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  try {
    const result = await syncChangedMovies(1);
    return new Response(JSON.stringify({ ok: true, ...result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sync failed';
    return new Response(JSON.stringify({ error: message }), { status: 500 });
  }
};
