import type { APIRoute } from 'astro';
import { parseLetterboxdZip } from '../../../../lib/letterboxd';
import { saveLetterboxdExport } from '../../../../lib/letterboxd-import';

const MAX_ZIP_BYTES = 25_000_000;

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) return Response.json({ error: 'Sign in to import.' }, { status: 401 });

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return Response.json({ error: 'Choose the Letterboxd zip.' }, { status: 400 });
  if (file.size > MAX_ZIP_BYTES) {
    return Response.json({ error: 'That zip is too large.' }, { status: 400 });
  }

  try {
    const parsed = parseLetterboxdZip(Buffer.from(await file.arrayBuffer()));
    saveLetterboxdExport(locals.user.id, parsed);
    return Response.json({ counts: parsed.counts, films: parsed.films.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not read that zip.';
    return Response.json({ error: message }, { status: 400 });
  }
};
