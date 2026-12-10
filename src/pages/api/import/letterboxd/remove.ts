import type { APIRoute } from 'astro';
import { removeLetterboxdImport } from '../../../../lib/letterboxd-import';

export const POST: APIRoute = async ({ locals }) => {
  if (!locals.user) return Response.json({ error: 'Sign in to import.' }, { status: 401 });
  const removed = await removeLetterboxdImport(locals.user.id);
  return Response.json(removed);
};
