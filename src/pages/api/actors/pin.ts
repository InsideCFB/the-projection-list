import type { APIRoute } from 'astro';
import { pinActor, unpinActor } from '../../../lib/lists';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const form = await request.formData();
  const personId = Number(form.get('personId'));
  const personName = String(form.get('personName') ?? '').trim();
  if (!Number.isFinite(personId)) return redirect('/lists/actors?error=1');

  if (form.get('action') === 'unpin') {
    await unpinActor(locals.user.id, personId);
    return redirect(backTo(request, '/lists/actors'));
  }
  if (!personName) return redirect('/lists/actors?error=1');

  await pinActor(locals.user.id, personId, personName);
  return redirect(backTo(request, '/lists/actors'));
};

function backTo(request: Request, fallback: string): string {
  const referer = request.headers.get('referer');
  if (!referer) return fallback;
  try {
    const from = new URL(referer);
    const here = new URL(request.url);
    if (from.origin === here.origin) return `${from.pathname}${from.search}`;
  } catch {
    return fallback;
  }
  return fallback;
}

export const DELETE: APIRoute = async ({ locals, request }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const url = new URL(request.url);
  const personId = Number(url.searchParams.get('personId'));
  if (!Number.isFinite(personId)) {
    return new Response(JSON.stringify({ error: 'Bad request' }), { status: 400 });
  }

  await unpinActor(locals.user.id, personId);
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
