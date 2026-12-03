import type { APIRoute } from 'astro';
import { streamingServiceById } from '../../lib/streaming-services';
import { setUserStreamingService } from '../../lib/user-streaming';

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const body = (await request.json()) as { providerId?: unknown; selected?: unknown };
  const providerId = Number(body.providerId);
  if (!streamingServiceById(providerId) || typeof body.selected !== 'boolean') {
    return new Response(JSON.stringify({ error: 'Unknown service' }), { status: 400 });
  }

  await setUserStreamingService(locals.user.id, providerId, body.selected);
  return new Response(JSON.stringify({ ok: true, providerId, selected: body.selected }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
