import type { APIRoute } from 'astro';
import { consumeEmailToken, markEmailVerified } from '../../../lib/auth';

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const userId = await consumeEmailToken(url.searchParams.get('token') ?? '', 'verify');
  if (!userId) return redirect('/login?error=verify');

  await markEmailVerified(userId);
  return redirect(locals.user ? '/lists' : '/login?verified=1');
};
