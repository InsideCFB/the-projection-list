import type { APIRoute } from 'astro';
import { createSession, loginUser, setSessionCookie } from '../../../lib/auth';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const login = String(form.get('login') ?? '');
  const password = String(form.get('password') ?? '');

  const user = await loginUser(login, password);
  if (!user) {
    return redirect('/login?error=1');
  }

  const token = await createSession(user.id);
  setSessionCookie(cookies, token);
  return redirect('/lists');
};
