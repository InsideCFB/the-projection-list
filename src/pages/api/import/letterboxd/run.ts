import type { APIRoute } from 'astro';
import { importLetterboxdBatch, readImportParts } from '../../../../lib/letterboxd-import';

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) return Response.json({ error: 'Sign in to import.' }, { status: 401 });

  let body: { offset?: unknown; parts?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Upload the zip again.' }, { status: 400 });
  }

  const offset = Number(body.offset);
  if (!Number.isInteger(offset) || offset < 0) {
    return Response.json({ error: 'Upload the zip again.' }, { status: 400 });
  }

  try {
    const progress = await importLetterboxdBatch(locals.user.id, readImportParts(body.parts), offset);
    return Response.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Import failed.';
    return Response.json({ error: message }, { status: 400 });
  }
};
