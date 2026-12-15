import type { APIRoute } from 'astro';
import { pinDirector, unpinDirector } from '../../../lib/lists';

function wantsJson(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes('application/json');
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  if (!locals.user) {
    if (wantsJson(request)) return json({ error: 'Unauthorized' }, 401);
    return redirect('/login');
  }

  const form = await request.formData();
  const personId = Number(form.get('personId'));
  const personName = String(form.get('personName') ?? '').trim();
  if (!Number.isFinite(personId)) {
    if (wantsJson(request)) return json({ error: 'Bad request' }, 400);
    return redirect('/lists/directors?error=1');
  }

  if (form.get('action') === 'unpin') {
    await unpinDirector(locals.user.id, personId);
    return redirect(backTo(request, '/lists/directors'));
  }
  if (!personName) {
    if (wantsJson(request)) return json({ error: 'Bad request' }, 400);
    return redirect('/lists/directors?error=1');
  }

  await pinDirector(locals.user.id, personId, personName);
  if (wantsJson(request)) return json({ ok: true });
  return redirect(backTo(request, '/lists/directors'));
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

  await unpinDirector(locals.user.id, personId);
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
